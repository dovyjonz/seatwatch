"""Gmail intake against a fake Google API (httpx.MockTransport)."""

import asyncio
import base64
import datetime as dt
from unittest.mock import AsyncMock
from zoneinfo import ZoneInfo

import httpx
import pytest

from seatwatch.control.gmail import REJECTED_MESSAGE, GmailPoller, message_text
from seatwatch.control.store import ControlStore

pytestmark = pytest.mark.unit

ALMATY = ZoneInfo("Asia/Almaty")
RECEIVED = dt.datetime(2026, 8, 26, 7, 0, 2, tzinfo=dt.UTC)


def encoded(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


class FakeGoogle:
    """Answers the token, list and get calls; records every request."""

    def __init__(self, subject: str, body: str, *, grant_error: str | None = None):
        self.subject, self.body, self.grant_error = subject, body, grant_error
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.url.host == "oauth2.googleapis.com":
            if self.grant_error:
                return httpx.Response(400, json={"error": self.grant_error})
            return httpx.Response(200, json={"access_token": "a", "expires_in": 3600})
        assert request.headers["Authorization"] == "Bearer a"
        if request.url.path.endswith("/messages"):
            return httpx.Response(200, json={"messages": [{"id": "m1"}]})
        return httpx.Response(
            200,
            json={
                "id": "m1",
                "internalDate": str(int(RECEIVED.timestamp() * 1000)),
                "payload": {
                    "mimeType": "multipart/alternative",
                    "headers": [{"name": "Subject", "value": self.subject}],
                    "parts": [
                        {
                            "mimeType": "text/html",
                            "body": {"data": encoded("<p>x</p>")},
                        },
                        {
                            "mimeType": "text/plain",
                            "body": {"data": encoded(self.body)},
                        },
                    ],
                },
            },
        )

    def paths(self) -> list[str]:
        return [request.url.path for request in self.requests]


@pytest.fixture
def control(tmp_path):
    return ControlStore(tmp_path / "control.db")


def poller(control, google, clock):
    return GmailPoller(
        control,
        client_id="id",
        client_secret="secret",  # noqa: S106 (fake)
        refresh_token="refresh",  # noqa: S106 (fake)
        sender="schedule-registrar@nu.edu.kz",
        poll_seconds=120,
        tz=ALMATY,
        send_alert=AsyncMock(),
        transport=httpx.MockTransport(google),
        clock=clock,
    )


@pytest.mark.asyncio
async def test_listed_messages_feed_intake_once(control, registrar_email):
    subject, body, _ = registrar_email("1a03cdefd9ff8ea1")
    google = FakeGoogle(subject, body)
    gmail = poller(control, google, lambda: RECEIVED + dt.timedelta(minutes=1))

    assert await gmail.step() == 120
    assert await gmail.step() == 120

    assert google.paths().count("/gmail/v1/users/me/messages/m1") == 1
    listed = next(r for r in google.requests if r.url.path.endswith("/messages"))
    assert listed.url.params["q"] == "from:schedule-registrar@nu.edu.kz newer_than:2d"
    (announcement,) = control.announcements()
    assert (announcement.message_id, announcement.kind) == ("m1", "capacity")
    assert len(control.milestones()) == 1
    # The bot sends the stored note.
    [(_, note, cancellable)] = control.unsent_notes()
    assert note.startswith("Capacity change from 16:00")
    assert cancellable


@pytest.mark.asyncio
async def test_a_rejected_token_alerts_once_a_day_and_backs_off(control):
    google = FakeGoogle("", "", grant_error="invalid_grant")
    now = [RECEIVED]
    gmail = poller(control, google, lambda: now[0])

    delays = [await gmail.step(), await gmail.step()]
    now[0] += dt.timedelta(days=1)
    await gmail.step()

    assert delays == [240, 480]
    assert gmail.send_alert.await_args_list == [
        ((REJECTED_MESSAGE,),),
        ((REJECTED_MESSAGE,),),
    ]
    assert gmail.status_text().startswith("Email intake failed at")
    assert control.announcements() == []


@pytest.mark.asyncio
async def test_other_errors_back_off_to_30_minutes(control):
    def broken(request):
        return httpx.Response(503)

    gmail = poller(control, broken, lambda: RECEIVED)
    delays = [await gmail.step() for _ in range(6)]

    assert delays == [240, 480, 960, 1800, 1800, 1800]
    gmail.send_alert.assert_not_awaited()


def test_no_credentials_means_no_poller_and_status_says_off(make_settings, control):
    settings = make_settings()
    assert settings.gmail_refresh_token is None

    assert GmailPoller.from_settings(settings, control, send_alert=None) is None


def test_html_only_messages_are_reduced_to_text():
    payload = {
        "mimeType": "text/html",
        "body": {"data": encoded("<p>One</p><p>Two</p>")},
    }

    assert message_text(payload).split() == ["One", "Two"]


@pytest.mark.asyncio
async def test_a_failing_alert_does_not_stop_the_poller(control, monkeypatch):
    google = FakeGoogle("", "", grant_error="invalid_grant")
    gmail = poller(control, google, lambda: RECEIVED)
    gmail.send_alert.side_effect = RuntimeError("Telegram is down")
    slept = []

    async def sleep(delay):
        slept.append(delay)
        if len(slept) == 2:
            raise asyncio.CancelledError

    monkeypatch.setattr("seatwatch.control.gmail.asyncio.sleep", sleep)
    with pytest.raises(asyncio.CancelledError):
        await gmail.run()

    assert slept == [240, 480]


@pytest.mark.asyncio
async def test_an_alert_that_failed_is_sent_again(control):
    google = FakeGoogle("", "", grant_error="invalid_grant")
    gmail = poller(control, google, lambda: RECEIVED)
    gmail.send_alert.side_effect = [RuntimeError("Telegram is down"), None]

    with pytest.raises(RuntimeError):
        await gmail.step()
    await gmail.step()
    await gmail.step()

    assert gmail.send_alert.await_count == 2
