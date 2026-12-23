"""Optional Sentry error reporting, enabled only when ``SENTRY_DSN`` is set."""

import logging
import os
import re
from collections.abc import Iterator
from typing import Any

logger = logging.getLogger(__name__)

_initialized = False

# Telegram puts the bot token in the path of every API URL, so it reaches
# breadcrumbs and error messages.
_BOT_TOKEN = re.compile(r"\d{6,}:[A-Za-z0-9_-]{30,}")


def _secrets() -> Iterator[tuple[str, str]]:
    if url := os.environ.get("HEARTBEAT_URL", "").strip():
        yield url, "[heartbeat url]"
        # The SDK records a request's URL and query separately.
        yield url.partition("?")[0], "[heartbeat url]"
    if secret := os.environ.get("TELEGRAM_WEBHOOK_SECRET", "").strip():
        yield secret, "[webhook secret]"
    for name in ("TELEGRAM_LOGIN_SECRET", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"):
        if secret := os.environ.get(name, "").strip():
            yield secret, f"[{name.lower()}]"


def redact(value: Any) -> Any:
    if isinstance(value, str):
        for secret, label in _secrets():
            value = value.replace(secret, label)
        return _BOT_TOKEN.sub("[bot token]", value)
    if isinstance(value, dict):
        return {redact(key): redact(item) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [redact(item) for item in value]
    return value


def _before_send(event: Any, hint: Any) -> Any:
    """Strip secrets from a finished event; an error here drops the event."""
    # Incoming webhook and Mini App requests: user messages, ids and auth headers.
    event.pop("request", None)
    for crumb in (event.get("breadcrumbs") or {}).get("values") or []:
        (crumb.get("data") or {}).pop("http.query", None)
    return redact(event)


def init_sentry() -> bool:
    """Initialize Sentry once per process. Returns True when it is active."""
    global _initialized
    if _initialized:
        return True
    dsn = os.environ.get("SENTRY_DSN", "").strip()
    if not dsn:
        return False
    import sentry_sdk

    sentry_sdk.init(
        dsn=dsn,
        environment=os.environ.get("SENTRY_ENVIRONMENT", "production"),
        send_default_pii=False,
        # Locals hold Telegram users' ids and names.
        include_local_variables=False,
        before_send=_before_send,
        traces_sample_rate=0.0,
    )
    _initialized = True
    logger.info("Sentry error reporting enabled")
    return True
