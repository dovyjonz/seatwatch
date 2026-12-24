"""Read registrar emails from Gmail and feed them to announcement intake.

Three REST calls with ``httpx``: a refresh-token grant, ``messages.list`` and
``messages.get``. Scope ``gmail.readonly``. Off unless all three ``GMAIL_*``
secrets are set.
"""

import asyncio
import base64
import datetime as dt
import logging
from collections.abc import Awaitable, Callable
from html.parser import HTMLParser
from typing import Any
from zoneinfo import ZoneInfo

import httpx

from ..config import Settings, get_timezone
from .intake import Enrolled, intake, short_time
from .store import ControlStore

logger = logging.getLogger(__name__)

TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105 (a URL, not a secret)
API = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
MAX_BACKOFF_SECONDS = 30 * 60
REJECTED_MESSAGE = (
    "Email intake stopped: Google rejected the token. Renew GMAIL_REFRESH_TOKEN."
)


class TokenRejected(Exception):
    """Google answered the refresh-token grant with ``invalid_grant``."""


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self.parts.append(data)

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in {"br", "p", "div", "tr", "li"}:
            self.parts.append("\n")


def _decode(data: str) -> str:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode(
        "utf-8", errors="replace"
    )


def _find(part: dict[str, Any], mime: str) -> str | None:
    if part.get("mimeType") == mime and (data := part.get("body", {}).get("data")):
        return _decode(data)
    for child in part.get("parts", ()):
        if (found := _find(child, mime)) is not None:
            return found
    return None


def message_text(payload: dict[str, Any]) -> str:
    """The ``text/plain`` body, else ``text/html`` reduced to its text."""
    if (plain := _find(payload, "text/plain")) is not None:
        return plain
    if (html := _find(payload, "text/html")) is not None:
        parser = _Text()
        parser.feed(html)
        return "".join(parser.parts)
    return ""


class GmailPoller:
    def __init__(
        self,
        control: ControlStore,
        *,
        client_id: str,
        client_secret: str,
        refresh_token: str,
        sender: str,
        poll_seconds: float,
        tz: ZoneInfo,
        send_alert: Callable[[str], Awaitable[None]],
        enrolled: Enrolled = dict,
        transport: httpx.AsyncBaseTransport | None = None,
        clock: Callable[[], dt.datetime] = lambda: dt.datetime.now(dt.UTC),
    ) -> None:
        self.control = control
        self._credentials = {
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        }
        self.sender = sender
        self.poll_seconds = poll_seconds
        self.tz = tz
        self.send_alert = send_alert
        self.enrolled = enrolled
        self.transport = transport
        self.clock = clock
        self._token: tuple[str, dt.datetime] | None = None
        self._alerted_on: dt.date | None = None
        self._delay = poll_seconds
        self.last_ok: dt.datetime | None = None
        self.last_error: dt.datetime | None = None

    @classmethod
    def from_settings(cls, settings: Settings, control: ControlStore, **kwargs):
        """A poller, or None when any ``GMAIL_*`` secret is missing."""
        secrets = (
            settings.gmail_client_id,
            settings.gmail_client_secret,
            settings.gmail_refresh_token,
        )
        if any(secret is None for secret in secrets):
            return None
        client_id, client_secret, refresh_token = (
            secret.get_secret_value() for secret in secrets if secret is not None
        )
        return cls(
            control,
            client_id=client_id,
            client_secret=client_secret,
            refresh_token=refresh_token,
            sender=settings.announcements.sender,
            poll_seconds=settings.announcements.poll_seconds,
            tz=get_timezone(settings),
            **kwargs,
        )

    def status_text(self) -> str:
        if self.last_error is not None and (
            self.last_ok is None or self.last_error > self.last_ok
        ):
            when = short_time(self.last_error.astimezone(self.tz))
            return f"Email intake failed at {when}. See Logs."
        if self.last_ok is None:
            return "Email intake is on, no check yet."
        return f"Email intake is on, last check {short_time(self.last_ok.astimezone(self.tz))}."

    async def run(self) -> None:
        """Poll forever; no failure here may stop the bot's other tasks."""
        while True:
            try:
                delay = await self.step()
            except Exception:
                self.last_error = self.clock()
                logger.warning("Email intake failed", exc_info=True)
                delay = self._back_off()
            await asyncio.sleep(delay)

    async def step(self) -> float:
        """Poll once and return the wait before the next poll."""
        try:
            async with httpx.AsyncClient(
                transport=self.transport, timeout=30
            ) as client:
                await self.poll(client)
        except TokenRejected:
            self.last_error = self.clock()
            self._token = None
            today = self.clock().astimezone(self.tz).date()
            if self._alerted_on != today:
                logger.warning("Gmail rejected the refresh token")
                await self.send_alert(REJECTED_MESSAGE)
                self._alerted_on = today  # only once the alert went out
            return self._back_off()
        except (httpx.HTTPError, ValueError, KeyError) as error:
            self.last_error = self.clock()
            self._token = None
            logger.warning("Email intake failed: %s", type(error).__name__)
            return self._back_off()
        self.last_ok = self.clock()
        self._delay = self.poll_seconds
        return self._delay

    def _back_off(self) -> float:
        self._delay = min(self._delay * 2, MAX_BACKOFF_SECONDS)
        return self._delay

    async def poll(self, client: httpx.AsyncClient) -> int:
        """Feed unseen messages to intake; returns how many were new."""
        headers = {"Authorization": f"Bearer {await self._access_token(client)}"}
        listed = await client.get(
            API,
            params={"q": f"from:{self.sender} newer_than:2d", "maxResults": 50},
            headers=headers,
        )
        listed.raise_for_status()
        ids = [item["id"] for item in listed.json().get("messages", ())]
        new = 0
        # Oldest first, so notes arrive in the order the registrar sent them.
        for message_id in reversed(ids):
            if await asyncio.to_thread(self.control.has_announcement, message_id):
                continue
            response = await client.get(
                f"{API}/{message_id}", params={"format": "full"}, headers=headers
            )
            response.raise_for_status()
            message = response.json()
            payload = message.get("payload", {})
            subject = next(
                (
                    header["value"]
                    for header in payload.get("headers", ())
                    if header.get("name", "").lower() == "subject"
                ),
                "",
            )
            received = dt.datetime.fromtimestamp(
                int(message["internalDate"]) / 1000, dt.UTC
            )
            await asyncio.to_thread(  # the bot sends the note
                intake,
                self.control,
                message_id=message_id,
                subject=subject,
                body=message_text(payload),
                received_at=received,
                now=self.clock(),
                tz=self.tz,
                source="email",
                enrolled=self.enrolled,
            )
            new += 1
        return new

    async def _access_token(self, client: httpx.AsyncClient) -> str:
        now = self.clock()
        if self._token is not None and self._token[1] > now:
            return self._token[0]
        response = await client.post(TOKEN_URL, data=self._credentials)
        if response.status_code == 400 and _error(response) == "invalid_grant":
            raise TokenRejected
        response.raise_for_status()
        body = response.json()
        expires = now + dt.timedelta(seconds=int(body.get("expires_in", 3600)) - 60)
        self._token = (body["access_token"], expires)
        return self._token[0]


def _error(response: httpx.Response) -> str | None:
    try:
        return response.json().get("error")
    except ValueError:
        return None
