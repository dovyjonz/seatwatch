"""Connect a browser on the site to a Telegram account.

1. ``GET /connect/start`` sends the browser to Telegram's login (OpenID Connect,
   https://core.telegram.org/bots/telegram-login).
2. ``GET /connect/callback`` checks the login and sends the browser back to its page.
   Nothing is stored yet, so giving up here changes nothing.
3. ``POST /connect`` settles the two watchlists and connects the browser.

``DELETE /connect`` disconnects it. Between steps the login lives in a signed cookie,
so it only works in the browser that started it. The routes in ``miniapp`` then
accept the session cookie.
"""

import asyncio
import base64
import hashlib
import hmac
import logging
import secrets
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.routing import Route

from .formatting import target_label
from .miniapp import (
    MAX_CODE_LENGTH,
    SESSION_COOKIE,
    MiniAppApi,
    error_response,
    hash_token,
    set_session_cookie,
)
from .models import SubscriptionTarget
from .store import ListChoice

logger = logging.getLogger(__name__)

ISSUER = "https://oauth.telegram.org"
# "profile" adds the numeric user id; "telegram:bot_access" lets the bot send alerts.
SCOPE = "openid profile telegram:bot_access"
LOGIN_COOKIE = "__Host-seatwatch-login"
LOGIN_SECONDS = 1800
TIMEOUT_SECONDS = 10.0
MAX_WATCHES = 500
MAX_PATH_LENGTH = 1000

STARTED = "started"
VERIFIED = "verified"
CHOICES: dict[str, ListChoice] = {
    "both": "both",
    "telegram": "telegram",
    "browser": "browser",
}
READ_ERROR = "Couldn't read your watches. Reload the page and try again."


class LoginFailed(Exception):
    """Telegram did not confirm this login."""


@dataclass(frozen=True)
class TelegramLogin:
    """Telegram's side of the login: where to send people, and who came back."""

    client_id: str
    client_secret: str
    redirect_uri: str
    transport: httpx.AsyncBaseTransport | None = None

    def url(self, state: str, verifier: str) -> str:
        digest = hashlib.sha256(verifier.encode()).digest()
        query = {
            "client_id": self.client_id,
            "redirect_uri": self.redirect_uri,
            "response_type": "code",
            "scope": SCOPE,
            "state": state,
            "code_challenge": base64.urlsafe_b64encode(digest).decode().rstrip("="),
            "code_challenge_method": "S256",
        }
        return f"{ISSUER}/auth?{urlencode(query)}"

    async def user_id(self, code: str, verifier: str) -> int:
        """Exchange a login code for the Telegram user id it belongs to."""
        try:
            async with httpx.AsyncClient(
                transport=self.transport, timeout=TIMEOUT_SECONDS
            ) as client:
                answer = await client.post(
                    f"{ISSUER}/token",
                    data={
                        "grant_type": "authorization_code",
                        "code": code,
                        "redirect_uri": self.redirect_uri,
                        "client_id": self.client_id,
                        "code_verifier": verifier,
                    },
                    auth=(self.client_id, self.client_secret),
                )
                answer.raise_for_status()
                token = answer.json()["id_token"]
                # Not PyJWKClient: Telegram always compresses this file and it can't
                # read that.
                keys = await client.get(f"{ISSUER}/.well-known/jwks.json")
                keys.raise_for_status()
            key = jwt.PyJWKSet.from_dict(keys.json())[
                jwt.get_unverified_header(token)["kid"]
            ]
            claims = jwt.decode(
                token,
                key,
                algorithms=["RS256", "ES256"],
                audience=self.client_id,
                issuer=ISSUER,
                leeway=60,
                options={"require": ["exp", "iat", "iss", "aud"]},
            )
            user_id = int(claims["id"])
        except (httpx.HTTPError, jwt.PyJWTError, KeyError, TypeError, ValueError) as e:
            # The type only: messages can hold the code or the person's name.
            raise LoginFailed(type(e).__name__) from None
        if user_id <= 0:
            raise LoginFailed("bad user id")
        return user_id


@dataclass(frozen=True)
class SiteConnect:
    api: MiniAppApi
    login: TelegramLogin
    can_message: Callable[[int], Awaitable[bool | None]]
    # The site root redirects and would drop the outcome after "#".
    home_path: str
    clock: Callable[[], float] = time.time

    def routes(self) -> list[Route]:
        return [
            Route("/connect/start", self.start, methods=["GET"]),
            Route("/connect/callback", self.callback, methods=["GET"]),
            Route("/connect", self.connect, methods=["POST"]),
            Route("/connect", self.disconnect, methods=["DELETE"]),
        ]

    @property
    def _key(self) -> bytes:
        return hmac.digest(self.api.bot_token.encode(), b"site login", "sha256")

    def _set_login(self, response: Response, step: str, **claims: Any) -> None:
        value = jwt.encode(
            {"aud": step, "exp": int(self.clock()) + LOGIN_SECONDS, **claims},
            self._key,
            algorithm="HS256",
        )
        # Lax, not strict: the callback is a navigation from Telegram's site.
        response.set_cookie(
            LOGIN_COOKIE,
            value,
            max_age=LOGIN_SECONDS,
            secure=True,
            httponly=True,
            samesite="lax",
        )

    def _read_login(self, request: Request, step: str) -> dict[str, Any] | None:
        try:
            claims = jwt.decode(
                request.cookies.get(LOGIN_COOKIE, ""),
                self._key,
                algorithms=["HS256"],
                audience=step,
                options={"require": ["exp"], "verify_exp": False},
            )
        except jwt.PyJWTError:
            return None
        return claims if claims["exp"] > self.clock() else None

    @staticmethod
    def _drop(response: Response, cookie: str) -> None:
        response.delete_cookie(cookie, secure=True, httponly=True, samesite="lax")

    async def start(self, request: Request) -> Response:
        path = request.query_params.get("return", "")
        if (
            not path.startswith("/")
            or path == "/"
            or path.startswith("//")
            or "\\" in path
            or "#" in path
            or len(path) > MAX_PATH_LENGTH
        ):
            path = self.home_path
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        response = RedirectResponse(self.login.url(state, verifier), 303)
        self._set_login(response, STARTED, state=state, verifier=verifier, path=path)
        response.headers["Cache-Control"] = "no-store"
        return response

    async def callback(self, request: Request) -> Response:
        login = self._read_login(request, STARTED)
        path = login["path"] if login else self.home_path
        outcome, user_id = "failed", None
        code = request.query_params.get("code", "")
        state = request.query_params.get("state", "")
        if login and hmac.compare_digest(login["state"].encode(), state.encode()):
            if code:
                try:
                    user_id = await self.login.user_id(code, login["verifier"])
                    outcome = "verified"
                except LoginFailed as error:
                    logger.warning("Telegram login failed: %s", error)
            elif request.query_params.get("error") == "access_denied":
                outcome = "cancelled"
            else:
                error = request.query_params.get("error", "no code")
                logger.warning("Telegram login returned an error: %.40r", error)
        response = RedirectResponse(
            f"{self.api.site_origin}{path}#telegram={outcome}", 303
        )
        if user_id is None:
            self._drop(response, LOGIN_COOKIE)
        else:
            self._set_login(response, VERIFIED, user=user_id)
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    async def connect(self, request: Request) -> Response:
        """Connect the browser, or answer with both lists if the student must choose."""
        if request.headers.get("origin") != self.api.site_origin:
            return error_response(403, "Open SeatWatch to connect Telegram.")
        login = self._read_login(request, VERIFIED)
        if login is None:
            return error_response(401, "That login expired. Connect Telegram again.")
        user_id = login["user"]
        catalog = await self.api.forecasts.catalog(None)
        if catalog is None:
            return error_response(
                503, "Seat data isn't ready yet. Try again in a moment."
            )
        semester = catalog.snapshot.semester
        try:
            body = await request.json()
            choice = body.get("choice")
            wanted = self._targets(body["watches"], semester)
            submitted = body.get("profile")
        except (ValueError, KeyError, TypeError, AttributeError):
            return error_response(400, READ_ERROR)
        if choice is not None and choice not in CHOICES:
            return error_response(400, READ_ERROR)

        missing = [target_label(t) for t in wanted if not catalog.resolve(t)]
        whole = {t.course_code for t in wanted if t.is_course and catalog.resolve(t)}
        browser = [
            target
            for target in wanted
            if catalog.resolve(target)
            and (target.is_course or target.course_code not in whole)
        ]
        store = self.api.store
        if choice is None:
            telegram = await asyncio.to_thread(
                store.effective_subscriptions, user_id, semester
            )
            # An empty list on either side leaves nothing to choose: combining is right.
            if browser and telegram and set(browser) != set(telegram):
                return JSONResponse(
                    {
                        "choose": {
                            "browser": [target_label(t) for t in sorted(browser)],
                            "telegram": [target_label(t) for t in sorted(telegram)],
                        }
                    },
                    headers={"Cache-Control": "no-store"},
                )
        profile = None
        if submitted is not None:
            parsed = await self.api.read_profile(submitted)
            # A major that is gone from the list must not block the connection.
            profile = None if isinstance(parsed, JSONResponse) else parsed

        # Asked before saving, so giving up while Telegram is slow changes nothing.
        alerts = await self.can_message(user_id)
        token = secrets.token_urlsafe(32)
        previous = request.cookies.get(SESSION_COOKIE)
        await asyncio.to_thread(
            store.connect_site,
            user_id,
            hash_token(token),
            semester=semester,
            watches=browser,
            choice=CHOICES[choice or "both"],
            profile=profile,
            alerts=alerts,
            previous_hash=hash_token(previous) if previous else None,
        )
        saved = await asyncio.to_thread(store.get_profile, user_id)
        response = await self.api.watches_response(
            user_id,
            missing=[] if choice == "telegram" else missing,
            alerts=alerts is not False,
            profile=self.api.profile_value(saved),
        )
        set_session_cookie(response, token)
        self._drop(response, LOGIN_COOKIE)
        return response

    @staticmethod
    def _targets(entries: list, semester: str) -> list[SubscriptionTarget]:
        """The browser's watches for this term; other terms stay in the browser."""
        if not isinstance(entries, list) or len(entries) > MAX_WATCHES:
            raise ValueError("unreadable watches")
        targets = []
        for entry in entries:
            course, section = entry["course"], entry.get("section") or ""
            if not all(
                isinstance(part, str) and len(part) <= MAX_CODE_LENGTH
                for part in (course, section)
            ):
                raise ValueError("unreadable watch")
            # Old saved stars have no term.
            if course and (entry.get("semester") or semester) == semester:
                targets.append(SubscriptionTarget(semester, course, section))
        return list(dict.fromkeys(targets))

    async def disconnect(self, request: Request) -> Response:
        if request.headers.get("origin") != self.api.site_origin:
            return error_response(403, "Open SeatWatch to disconnect Telegram.")
        token = request.cookies.get(SESSION_COOKIE)
        if token:
            await asyncio.to_thread(self.api.store.end_site_session, hash_token(token))
        response = Response(status_code=204)
        self._drop(response, SESSION_COOKIE)
        self._drop(response, LOGIN_COOKIE)
        return response
