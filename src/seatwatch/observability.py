"""Optional Sentry error reporting, enabled only when ``SENTRY_DSN`` is set."""

import logging
import os
import re
from typing import Any

logger = logging.getLogger(__name__)

_initialized = False

# Telegram puts the bot token in the path of every API URL, so it reaches
# breadcrumbs and error messages.
_BOT_TOKEN = re.compile(r"\d{6,}:[A-Za-z0-9_-]{30,}")


def _redact(value: Any) -> Any:
    if isinstance(value, str):
        heartbeat_url = os.environ.get("HEARTBEAT_URL", "").strip()
        if heartbeat_url:
            value = value.replace(heartbeat_url, "[heartbeat url]")
        return _BOT_TOKEN.sub("[bot token]", value)
    if isinstance(value, dict):
        return {_redact(key): _redact(item) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [_redact(item) for item in value]
    return value


def _before_send(event: Any, hint: Any) -> Any:
    """Strip secrets from a finished event; an error here drops the event."""
    return _redact(event)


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
