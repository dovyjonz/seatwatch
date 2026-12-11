import json
import logging

import httpx
import pytest

from seatwatch import heartbeat, observability
from seatwatch.core.logging_config import JsonFormatter


def _mock_client(monkeypatch, handler):
    transport = httpx.MockTransport(handler)
    real = httpx.AsyncClient
    monkeypatch.setattr(
        heartbeat.httpx,
        "AsyncClient",
        lambda **kw: real(transport=transport, **kw),
    )


@pytest.mark.asyncio
async def test_heartbeat_noop_without_url(monkeypatch):
    monkeypatch.delenv("HEARTBEAT_URL", raising=False)
    assert await heartbeat.send_heartbeat() is False


@pytest.mark.asyncio
async def test_heartbeat_pings_url(monkeypatch):
    seen = []

    def handler(request):
        seen.append(str(request.url))
        return httpx.Response(200)

    _mock_client(monkeypatch, handler)
    monkeypatch.setenv("HEARTBEAT_URL", "https://hc.example/ping/abc")
    assert await heartbeat.send_heartbeat() is True
    assert seen == ["https://hc.example/ping/abc"]


@pytest.mark.asyncio
async def test_heartbeat_failure_is_logged_not_raised(monkeypatch, caplog):
    def handler(request):
        raise httpx.ConnectError("boom")

    _mock_client(monkeypatch, handler)
    monkeypatch.setenv("HEARTBEAT_URL", "https://hc.example/ping/secret")
    with caplog.at_level(logging.WARNING):
        assert await heartbeat.send_heartbeat() is False
    assert "secret" not in caplog.text


def test_sentry_disabled_without_dsn(monkeypatch):
    monkeypatch.delenv("SENTRY_DSN", raising=False)
    monkeypatch.setattr(observability, "_initialized", False)
    assert observability.init_sentry() is False


def test_sentry_events_carry_no_secrets_or_user_data(monkeypatch):
    import sentry_sdk
    from sentry_sdk.transport import Transport

    token = "1234567890:" + "A" * 35
    heartbeat_url = "https://hc.test/secret-check"
    sent = []

    class Capture(Transport):
        def capture_envelope(self, envelope):
            sent.append(envelope.serialize().decode())

    real_init = sentry_sdk.init
    monkeypatch.setattr(
        sentry_sdk, "init", lambda **kw: real_init(transport=Capture, **kw)
    )
    monkeypatch.setenv("SENTRY_DSN", "https://key@sentry.test/1")
    monkeypatch.setenv("HEARTBEAT_URL", heartbeat_url)
    monkeypatch.setattr(observability, "_initialized", False)

    with sentry_sdk.isolation_scope():
        try:
            assert observability.init_sentry() is True
            for url in (f"https://api.telegram.org/bot{token}/getMe", heartbeat_url):
                sentry_sdk.add_breadcrumb(category="httplib", data={"url": url})
            try:
                raise RuntimeError(f"POST /bot{token}/sendMessage failed")
            except RuntimeError:
                logging.getLogger("bot").exception("failed for a user")
        finally:
            real_init()  # no DSN: reporting is off for the other tests

    event = "".join(sent)
    assert "api.telegram.org/bot[bot token]/getMe" in event
    assert "/bot[bot token]/sendMessage failed" in event
    assert token not in event
    assert heartbeat_url not in event
    assert '"vars"' not in event


def test_json_formatter_emits_json_line():
    record = logging.LogRecord("x", logging.INFO, "", 0, "hi %s", ("there",), None)
    data = json.loads(JsonFormatter().format(record))
    assert data["message"] == "hi there"
    assert data["level"] == "INFO"
