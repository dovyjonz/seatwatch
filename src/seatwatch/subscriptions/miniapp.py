"""Profile and watch routes for the Mini App and connected browsers.

The Mini App is the dashboard opened inside Telegram. It calls these routes on the
bot process, which owns the bot token and the bot store, so no Worker sits between
the page and the data. The user is always derived from the signed ``initData`` or
from the session cookie set by ``site_connect``, never from anything the client
states about itself.
"""

import asyncio
import hashlib
import hmac
import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import timedelta
from urllib.parse import parse_qsl

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .forecasts import SubscriptionForecasts
from .models import BotProfile, SubscriptionTarget
from .payloads import decode_target, encode_target
from .store import SITE_SESSION_MAX_AGE, SubscriptionStore

logger = logging.getLogger(__name__)

INIT_DATA_MAX_AGE = timedelta(hours=24)
CLOCK_SKEW_SECONDS = 60
AUTH_SCHEME = "tma "
# The __Host- prefix keeps other subdomains from planting a cookie.
SESSION_COOKIE = "__Host-seatwatch"
MAX_CODE_LENGTH = 80

TOUCH_INTERVAL_SECONDS = 300.0
NO_STORE = {"Cache-Control": "no-store"}
PROFILE_ERROR = "Couldn't read your profile. Choose your year and save again."
PROGRAM_ERROR = "Choose a school and major from the list."


class InvalidInitData(ValueError):
    """The ``initData`` is malformed, forged, or too old."""


def validate_init_data(
    init_data: str,
    bot_token: str,
    *,
    max_age: timedelta = INIT_DATA_MAX_AGE,
    now: float | None = None,
) -> int:
    """Verify Telegram's ``initData`` signature and return the Telegram user id.

    Implements https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app:
    the secret key is ``HMAC_SHA256("WebAppData", bot_token)`` and the signature is
    ``HMAC_SHA256(secret_key, data_check_string)`` over every field except ``hash``.
    """
    fields = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = fields.pop("hash", "")
    if not received_hash:
        raise InvalidInitData("initData has no hash")
    data_check_string = "\n".join(f"{key}={fields[key]}" for key in sorted(fields))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    expected = hmac.new(
        secret_key, data_check_string.encode(), hashlib.sha256
    ).hexdigest()
    if not received_hash.isascii() or not hmac.compare_digest(
        expected, received_hash.lower()
    ):
        raise InvalidInitData("initData signature does not match")
    try:
        auth_date = int(fields["auth_date"])
        user_id = int(json.loads(fields["user"])["id"])
    except (KeyError, ValueError, TypeError) as error:
        raise InvalidInitData("initData has no valid user or auth_date") from error
    current = time.time() if now is None else now
    if auth_date > current + CLOCK_SKEW_SECONDS:
        raise InvalidInitData("initData auth_date is in the future")
    if current - auth_date > max_age.total_seconds():
        raise InvalidInitData("initData is expired")
    return user_id


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=int(SITE_SESSION_MAX_AGE.total_seconds()),
        secure=True,
        httponly=True,
        samesite="lax",
    )


def error_response(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status)


@dataclass(frozen=True)
class MiniAppApi:
    """Profile and watch routes backed by the bot's own store."""

    store: SubscriptionStore
    forecasts: SubscriptionForecasts
    bot_token: str
    site_origin: str
    # Called for each watch added on the site, where the chat isn't in view.
    confirm_watch: Callable[[int, SubscriptionTarget], None] | None = None
    touch_interval: float = TOUCH_INTERVAL_SECONDS
    clock: Callable[[], float] = time.monotonic
    _touched: dict[int, float] = field(default_factory=dict, init=False, repr=False)

    def routes(self) -> list[Route]:
        return [
            Route("/miniapp/profile", self.get_profile, methods=["GET"]),
            Route("/miniapp/profile", self.put_profile, methods=["PUT"]),
            Route("/miniapp/watches", self.list_watches, methods=["GET"]),
            Route("/miniapp/watches", self.add_watch, methods=["POST"]),
            Route("/miniapp/watches/{watch_id}", self.remove_watch, methods=["DELETE"]),
        ]

    async def _authenticate(self, request: Request) -> int | JSONResponse:
        """Return the verified Telegram user id, or the error response to send."""
        origin = request.headers.get("origin")
        if origin is not None and origin != self.site_origin:
            return error_response(
                403, "Open SeatWatch from the Telegram bot to change your watches."
            )
        header = request.headers.get("authorization", "")
        if not header:
            token = request.cookies.get(SESSION_COOKIE)
            # Browsers send the cookie by themselves, so the request must say it is ours.
            if token and origin is None:
                return error_response(403, "Open SeatWatch to change your watches.")
            user_id = None
            if token:
                user_id = await asyncio.to_thread(
                    self.store.use_site_session, hash_token(token)
                )
            if user_id is None:
                return error_response(
                    401, "Your Telegram connection ended. Connect it again."
                )
            await self._touch(user_id)
            return user_id
        if not header.startswith(AUTH_SCHEME):
            return error_response(
                401, "Open SeatWatch from the Telegram bot to change your watches."
            )
        try:
            user_id = validate_init_data(header[len(AUTH_SCHEME) :], self.bot_token)
        except InvalidInitData as error:
            logger.info("Rejected Mini App request: %s", error)
            return error_response(
                401,
                "Your Telegram session ended. Close SeatWatch and open it again from the bot.",
            )
        await self._touch(user_id)
        return user_id

    async def _touch(self, user_id: int) -> None:
        # A private chat shares its id with the user, as in the bot's own handlers.
        now = self.clock()
        last = self._touched.get(user_id)
        if last is None or now - last >= self.touch_interval:
            await asyncio.to_thread(
                self.store.touch_user,
                telegram_user_id=user_id,
                private_chat_id=user_id,
                in_chat=False,
            )
            self._touched[user_id] = now

    @staticmethod
    def profile_value(profile: BotProfile | None) -> dict[str, object] | None:
        if profile is None:
            return None
        value: dict[str, object] = {
            "year": profile.year,
            "school": profile.school,
            "major": profile.major,
            "undeclared": profile.undeclared,
        }
        if profile.entry_year is not None:
            value["entryYear"] = profile.entry_year
        return value

    def _profile_response(self, profile: BotProfile | None) -> JSONResponse:
        return JSONResponse({"profile": self.profile_value(profile)}, headers=NO_STORE)

    async def get_profile(self, request: Request) -> JSONResponse:
        user_id = await self._authenticate(request)
        if isinstance(user_id, JSONResponse):
            return user_id
        profile = await asyncio.to_thread(self.store.get_profile, user_id)
        return self._profile_response(profile)

    async def put_profile(self, request: Request) -> JSONResponse:
        user_id = await self._authenticate(request)
        if isinstance(user_id, JSONResponse):
            return user_id
        try:
            body = await request.json()
        except ValueError:
            return error_response(400, PROFILE_ERROR)
        if body is None:
            await asyncio.to_thread(self.store.clear_profile, user_id)
            return self._profile_response(None)
        profile = await self.read_profile(body)
        if isinstance(profile, JSONResponse):
            return profile
        await asyncio.to_thread(self.store.set_profile, user_id, profile)
        return self._profile_response(profile)

    async def read_profile(self, body: object) -> BotProfile | JSONResponse:
        """Validate a submitted profile, or return the error response to send."""
        if not isinstance(body, dict):
            return error_response(400, PROFILE_ERROR)
        year, school, major = (body.get(key) for key in ("year", "school", "major"))
        undeclared = body.get("undeclared", False)
        entry_year = body.get("entryYear")
        if entry_year is not None and (
            type(entry_year) is not int or not 1900 <= entry_year <= 9999
        ):
            return error_response(
                400, "Enter the year you started as 4 digits, such as 2024."
            )
        if type(year) is not int or not 1 <= year <= 6:
            return error_response(400, "Choose a year from 1 to 6.")
        if (
            (school is not None and not isinstance(school, str))
            or (major is not None and not isinstance(major, str))
            or type(undeclared) is not bool
            or (undeclared and major not in (None, "Undeclared"))
        ):
            return error_response(400, PROGRAM_ERROR)
        if undeclared:
            major = "Undeclared"
        catalog = await self.forecasts.catalog(None)
        semester = catalog.snapshot.semester if catalog else None
        programs = await asyncio.to_thread(self.forecasts.programs, semester)
        if (school is not None and school not in programs) or (
            major is not None and (school is None or major not in programs[school])
        ):
            return error_response(400, PROGRAM_ERROR)
        return BotProfile(year, school, major, entry_year)

    async def watches_response(self, user_id: int, **extra) -> JSONResponse:
        targets = await asyncio.to_thread(self.store.list_subscriptions, user_id)
        catalog = await self.forecasts.catalog(None)
        profile = await asyncio.to_thread(self.store.get_profile, user_id)
        forecasts = await self.forecasts.for_watches(targets, profile, catalog)
        return JSONResponse(
            {
                "semester": catalog.snapshot.semester if catalog else None,
                "watches": [
                    {
                        "id": encode_target(target),
                        "semester": target.semester,
                        "course": target.course_code,
                        "section": target.section_code,
                        "verdict": forecast.verdict if forecast else None,
                        "slot": forecast.slot if forecast else None,
                        "fillsBy": forecast.fills_by if forecast else None,
                        "reasons": forecast.reasons if forecast else (),
                        "forecastTimestamp": (
                            forecast.timestamp_text
                            if forecast and forecast.verdict
                            else None
                        ),
                    }
                    for target in targets
                    for forecast in (forecasts.get(target),)
                ],
                **extra,
            },
            headers=NO_STORE,
        )

    async def list_watches(self, request: Request) -> JSONResponse:
        user_id = await self._authenticate(request)
        if isinstance(user_id, JSONResponse):
            return user_id
        response = await self.watches_response(user_id)
        token = request.cookies.get(SESSION_COOKIE)
        if token and "authorization" not in request.headers:
            set_session_cookie(response, token)  # each visit extends the session
        return response

    async def add_watch(self, request: Request) -> JSONResponse:
        user_id = await self._authenticate(request)
        if isinstance(user_id, JSONResponse):
            return user_id
        target = await self._target_from_body(request)
        if target is None:
            return error_response(
                400, "Couldn't read that course. Reload the page and try again."
            )
        catalog = await self.forecasts.catalog(None)
        if catalog is None:
            return error_response(
                503, "Seat data isn't ready yet. Try again in a moment."
            )
        if not catalog.resolve(target):
            return error_response(
                404,
                "That course or section isn't in this term's timetable. Check the code and try again.",
            )
        added = await asyncio.to_thread(self.store.add_watch, user_id, target)
        if added and self.confirm_watch and "authorization" not in request.headers:
            self.confirm_watch(user_id, target)
        return await self.watches_response(user_id, added=added)

    @staticmethod
    async def _target_from_body(request: Request) -> SubscriptionTarget | None:
        try:
            body = await request.json()
            parts = [body["semester"], body["course"], body.get("section") or ""]
        except (ValueError, KeyError, TypeError, AttributeError):
            return None
        if not all(
            isinstance(part, str) and len(part) <= MAX_CODE_LENGTH for part in parts
        ):
            return None
        return SubscriptionTarget(*parts)

    async def remove_watch(self, request: Request) -> JSONResponse:
        user_id = await self._authenticate(request)
        if isinstance(user_id, JSONResponse):
            return user_id
        try:
            target = decode_target(request.path_params["watch_id"])
        except ValueError:
            return error_response(
                400, "That watch isn't saved. Reload the page to see your watches."
            )
        removed = await asyncio.to_thread(self.store.unsubscribe, user_id, target)
        return await self.watches_response(user_id, removed=removed)
