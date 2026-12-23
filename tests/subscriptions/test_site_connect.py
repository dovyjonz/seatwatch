"""Connecting a browser on the site to Telegram: login, choice, session, disconnect."""

import base64
import time
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from seatwatch.subscriptions.catalog import SubscriptionCatalog
from seatwatch.subscriptions.miniapp import SESSION_COOKIE, MiniAppApi
from seatwatch.subscriptions.models import BotProfile, SubscriptionTarget
from seatwatch.subscriptions.runtime import WebhookConfig, create_web_app
from seatwatch.subscriptions.site_connect import (
    LOGIN_COOKIE,
    LOGIN_SECONDS,
    SiteConnect,
    TelegramLogin,
)
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

SITE = "https://example.test"
HOME = "/semesters/spring-2024/"
BOT = "https://bot.example.test"
FROM_SITE = {"Origin": SITE}
USER_ID = 41
TERM = "Spring 2024"
CS = SubscriptionTarget(TERM, "CS 101")
CS_SECTION = SubscriptionTarget(TERM, "CS 101", "10L")
OLD = SubscriptionTarget("Fall 2023", "OLD 1")

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def encode(number: int) -> str:
    raw = number.to_bytes((number.bit_length() + 7) // 8)
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def watch(target: SubscriptionTarget) -> dict[str, str]:
    return {
        "semester": target.semester,
        "course": target.course_code,
        "section": target.section_code,
    }


class FakeTelegram:
    """Telegram's token endpoint and key file."""

    def __init__(self) -> None:
        self.user_id = USER_ID
        self.key = KEY
        self.claims: dict[str, Any] = {}
        self.requests: list[dict[str, list[str]]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/.well-known/jwks.json":
            numbers = KEY.public_key().public_numbers()
            public = {"kty": "RSA", "n": encode(numbers.n), "e": encode(numbers.e)}
            return httpx.Response(
                200, json={"keys": [{**public, "kid": "k1", "alg": "RS256"}]}
            )
        self.requests.append(parse_qs(request.content.decode()))
        now = int(time.time())
        claims = {
            "iss": "https://oauth.telegram.org",
            "aud": "123456",
            "sub": "999",
            "iat": now,
            "exp": now + 3600,
            "id": self.user_id,
            **self.claims,
        }
        token = jwt.encode(claims, self.key, algorithm="RS256", headers={"kid": "k1"})
        return httpx.Response(200, json={"id_token": token})


class Setup:
    def __init__(self, store, forecasts) -> None:
        self.store = store
        self.telegram = FakeTelegram()
        self.now = time.time()
        self.reachable: bool | Exception | None = True
        self.confirmed: list[tuple[int, SubscriptionTarget]] = []
        api = MiniAppApi(
            store,
            forecasts,
            "123456:test-bot-token",
            SITE,
            confirm_watch=lambda *watch: self.confirmed.append(watch),
        )

        async def can_message(_user_id: int) -> bool | None:
            if isinstance(self.reachable, Exception):
                raise self.reachable
            return self.reachable

        connect = SiteConnect(
            api,
            TelegramLogin(
                "123456",
                "login-secret",
                f"{BOT}/connect/callback",
                httpx.MockTransport(self.telegram),
            ),
            can_message,
            HOME,
            clock=lambda: self.now,
        )
        self.app = create_web_app(
            cast(Any, SimpleNamespace(bot=None, update_queue=None)),
            WebhookConfig(f"{BOT}/telegram", "secret"),
            miniapp=api,
            connect=connect,
            site_origin=SITE,
        )

    def browser(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url=BOT
        )

    async def log_in(self, browser: httpx.AsyncClient, path: str = "/") -> str:
        """Run the login; return where the browser lands."""
        started = await browser.get("/connect/start", params={"return": path})
        query = parse_qs(urlsplit(started.headers["location"]).query)
        landed = await browser.get(
            "/connect/callback", params={"code": "code", "state": query["state"][0]}
        )
        return landed.headers["location"]

    async def connect(self, browser: httpx.AsyncClient, *watches, **body):
        await self.log_in(browser)
        return await self.finish(browser, *watches, **body)

    async def finish(self, browser: httpx.AsyncClient, *watches, **body):
        return await browser.post(
            "/connect",
            json={"watches": [watch(target) for target in watches], **body},
            headers=FROM_SITE,
        )


@pytest.fixture
def setup(tmp_path, current_snapshot, make_subscription_forecasts):
    catalog = SubscriptionCatalog(current_snapshot)

    async def provide_catalog(_semester):
        return catalog

    store = SubscriptionStore(tmp_path / "bot.db")
    return Setup(store, make_subscription_forecasts(provide_catalog))


def add(store: SubscriptionStore, *targets: SubscriptionTarget) -> None:
    store.touch_user(telegram_user_id=USER_ID, private_chat_id=USER_ID)
    for target in targets:
        store.subscribe(USER_ID, target)


@pytest.mark.asyncio
async def test_connected_browser_shares_the_bots_list(setup):
    async with setup.browser() as browser:
        landed = await setup.log_in(browser, "/semesters/spring-2024/?a=1")
        assert landed == f"{SITE}/semesters/spring-2024/?a=1#telegram=verified"
        connected = await setup.finish(browser, CS)
        assert connected.json()["missing"] == []
        assert connected.json()["alerts"] is True
        assert setup.store.list_subscriptions(USER_ID) == [CS]

        cookies = [
            value
            for value in connected.headers.get_list("set-cookie")
            if value.startswith(f"{SESSION_COOKIE}=")
        ]
        assert "HttpOnly" in cookies[0]
        assert "Secure" in cookies[0]
        assert "SameSite=lax" in cookies[0]
        assert connected.headers["access-control-allow-credentials"] == "true"

        added = await browser.post(
            "/miniapp/watches", json=watch(CS_SECTION), headers=FROM_SITE
        )
        assert added.json()["added"] is False  # the course watch covers it
        assert setup.confirmed == []
        setup.store.unsubscribe(USER_ID, CS)
        await browser.post("/miniapp/watches", json=watch(CS), headers=FROM_SITE)
        assert setup.confirmed == [(USER_ID, CS)]
        setup.store.unsubscribe(USER_ID, CS)
        listed = await browser.get("/miniapp/watches", headers=FROM_SITE)
        assert listed.json()["watches"] == []

    sent = setup.telegram.requests[0]
    assert sent["redirect_uri"] == [f"{BOT}/connect/callback"]
    assert sent["code_verifier"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("claims", "key"),
    [
        ({"exp": int(time.time()) - 3600}, KEY),
        ({"aud": "another-bot"}, KEY),
        ({"iss": "https://evil.example.test"}, KEY),
        ({"id": None}, KEY),
        ({}, OTHER_KEY),
    ],
    ids=["expired", "another-bot", "issuer", "no-user", "forged"],
)
async def test_untrusted_logins_are_refused(setup, claims, key):
    setup.telegram.claims, setup.telegram.key = claims, key
    async with setup.browser() as browser:
        assert (await setup.log_in(browser)).endswith("#telegram=failed")
        assert (await setup.finish(browser, CS)).status_code == 401
    assert setup.store.get_user(USER_ID) is None


@pytest.mark.asyncio
async def test_login_only_works_in_the_browser_that_started_it(setup):
    async with setup.browser() as mine, setup.browser() as other:
        started = await mine.get("/connect/start")
        state = parse_qs(urlsplit(started.headers["location"]).query)["state"][0]
        callback = {"code": "code", "state": state}
        no_login = await other.get("/connect/callback", params=callback)
        await other.get("/connect/start")
        wrong_state = await other.get("/connect/callback", params=callback)

    for response in (no_login, wrong_state):
        assert response.headers["location"] == f"{SITE}{HOME}#telegram=failed"
    assert setup.telegram.requests == []


@pytest.mark.asyncio
async def test_login_expires_at_both_steps(setup):
    async with setup.browser() as browser:
        started = await browser.get("/connect/start")
        state = parse_qs(urlsplit(started.headers["location"]).query)["state"][0]
        login = browser.cookies[LOGIN_COOKIE]
        setup.now += LOGIN_SECONDS + 1
        late = await browser.get(
            "/connect/callback", params={"code": "code", "state": state}
        )
        assert late.headers["location"].endswith("#telegram=failed")
        # A started login is not a verified one.
        browser.cookies.set(LOGIN_COOKIE, login)
        assert (await setup.finish(browser, CS)).status_code == 401

        await setup.log_in(browser)
        setup.now += LOGIN_SECONDS + 1
        assert (await setup.finish(browser, CS)).status_code == 401


@pytest.mark.asyncio
async def test_cancelling_or_leaving_changes_nothing(setup):
    add(setup.store, CS_SECTION)
    async with setup.browser() as browser:
        started = await browser.get("/connect/start", params={"return": "/courses/"})
        state = parse_qs(urlsplit(started.headers["location"]).query)["state"][0]
        cancelled = await browser.get(
            "/connect/callback", params={"error": "access_denied", "state": state}
        )
        assert cancelled.headers["location"] == f"{SITE}/courses/#telegram=cancelled"

        broken = await browser.get("/connect/start")
        state = parse_qs(urlsplit(broken.headers["location"]).query)["state"][0]
        failed = await browser.get(
            "/connect/callback", params={"error": "server_error", "state": state}
        )
        assert failed.headers["location"].endswith("#telegram=failed")

        choose = await setup.connect(browser, CS, profile={"year": 2})
        assert choose.json() == {
            "choose": {"browser": ["CS 101"], "telegram": ["CS 101 / 10L"]}
        }
        assert SESSION_COOKIE not in browser.cookies
        listed = await browser.get("/miniapp/watches", headers=FROM_SITE)
        assert listed.status_code == 401
        # Cancelling the choice also drops the login.
        await browser.delete("/connect", headers=FROM_SITE)
        assert (await setup.finish(browser, CS, choice="both")).status_code == 401
    assert setup.store.list_subscriptions(USER_ID) == [CS_SECTION]
    assert setup.store.get_profile(USER_ID) is None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("choice", "expected"),
    [("both", [CS]), ("telegram", [CS_SECTION]), ("browser", [CS])],
)
async def test_the_choice_settles_the_list(setup, choice, expected):
    add(setup.store, OLD, CS_SECTION)
    async with setup.browser() as browser:
        connected = await setup.connect(browser, CS, choice=choice)
        assert connected.status_code == 200
    assert setup.store.list_subscriptions(USER_ID) == [OLD, *expected]


@pytest.mark.asyncio
async def test_nothing_is_asked_when_the_lists_match_or_one_is_empty(setup):
    async with setup.browser() as first, setup.browser() as second:
        assert "watches" in (await setup.connect(first, CS, CS_SECTION)).json()
        assert "watches" in (await setup.connect(first, CS)).json()
        assert "watches" in (await setup.connect(second)).json()
    assert setup.store.list_subscriptions(USER_ID) == [CS]


@pytest.mark.asyncio
async def test_missing_watches_are_named_and_other_terms_ignored(setup):
    gone = SubscriptionTarget(TERM, "CS 101", "99L")
    async with setup.browser() as browser:
        connected = await setup.connect(
            browser, gone, SubscriptionTarget(TERM, "NOPE 1"), OLD, CS_SECTION
        )
    assert connected.json()["missing"] == ["CS 101 / 99L", "NOPE 1"]
    assert setup.store.list_subscriptions(USER_ID) == [CS_SECTION]


@pytest.mark.asyncio
async def test_keeping_telegrams_list_names_nothing_as_skipped(setup):
    add(setup.store, CS_SECTION)
    gone = SubscriptionTarget(TERM, "NOPE 1")
    async with setup.browser() as browser:
        kept = await setup.connect(browser, CS, gone, choice="telegram")
    assert kept.json()["missing"] == []


@pytest.mark.asyncio
async def test_an_error_while_connecting_saves_nothing(setup):
    async with setup.browser() as browser:
        await setup.log_in(browser)
        setup.reachable = RuntimeError("stopped")
        with pytest.raises(RuntimeError):
            await setup.finish(browser, CS)
    assert setup.store.get_user(USER_ID) is None


@pytest.mark.asyncio
async def test_telegrams_profile_wins(setup, publish_subscription_forecast):
    publish_subscription_forecast()
    mine = {"year": 3, "school": "SCAI", "major": "Computer Science"}
    async with setup.browser() as browser:
        first = await setup.connect(browser, profile=mine)
        assert first.json()["profile"] == {**mine, "undeclared": False}
        setup.store.set_profile(USER_ID, BotProfile(1))
        second = await setup.connect(browser, profile=mine)
        assert second.json()["profile"]["year"] == 1


@pytest.mark.asyncio
async def test_an_unknown_major_does_not_block_connecting(setup):
    async with setup.browser() as browser:
        connected = await setup.connect(
            browser, profile={"year": 3, "school": "Gone", "major": "Gone"}
        )
    assert connected.status_code == 200
    assert connected.json()["profile"] is None


@pytest.mark.asyncio
async def test_requests_from_another_site_are_refused(setup):
    evil = {"Origin": "https://evil.example.test"}
    async with setup.browser() as browser:
        await setup.log_in(browser)
        for headers in (evil, {}):
            refused = await browser.post(
                "/connect", json={"watches": []}, headers=headers
            )
            assert refused.status_code == 403
        await setup.finish(browser, CS)
        for headers in (evil, {}):
            for method, path in (
                ("GET", "/miniapp/watches"),
                ("POST", "/miniapp/watches"),
                ("PUT", "/miniapp/profile"),
                ("DELETE", "/connect"),
            ):
                refused = await browser.request(
                    method, path, json=watch(CS_SECTION), headers=headers
                )
                assert refused.status_code == 403
        still = await browser.get("/miniapp/watches", headers=FROM_SITE)
        assert still.status_code == 200


@pytest.mark.asyncio
async def test_browsers_disconnect_one_by_one(setup):
    async with setup.browser() as first, setup.browser() as second:
        await setup.connect(first, CS)
        await setup.connect(second)
        session = first.cookies[SESSION_COOKIE]
        assert (await first.delete("/connect", headers=FROM_SITE)).status_code == 204
        assert SESSION_COOKIE not in first.cookies
        first.cookies.set(SESSION_COOKIE, session)
        refused = await first.get("/miniapp/watches", headers=FROM_SITE)
        assert refused.status_code == 401
        other = await second.get("/miniapp/watches", headers=FROM_SITE)
        assert [entry["course"] for entry in other.json()["watches"]] == ["CS 101"]


@pytest.mark.asyncio
async def test_delete_my_data_ends_every_session(setup):
    async with setup.browser() as first, setup.browser() as second:
        await setup.connect(first, CS)
        await setup.connect(second)
        setup.store.delete_user(USER_ID)
        for browser in (first, second):
            refused = await browser.get("/miniapp/watches", headers=FROM_SITE)
            assert refused.status_code == 401
    assert setup.store.get_user(USER_ID) is None


@pytest.mark.asyncio
async def test_visiting_the_site_does_not_turn_alerts_back_on(setup):
    async with setup.browser() as browser:
        await setup.connect(browser, CS)
        setup.store.deactivate_user(USER_ID)
        visit = await browser.get("/miniapp/watches", headers=FROM_SITE)
        assert visit.status_code == 200
        assert setup.store.get_user(USER_ID).active is False
        setup.reachable = False
        blocked = await setup.connect(browser)
        assert blocked.json()["alerts"] is False
        assert setup.store.get_user(USER_ID).active is False
        setup.reachable = True
        await setup.connect(browser)
        assert setup.store.get_user(USER_ID).active is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path", ["https://evil.example.test/", "//evil", "/\\evil", "evil", "/#a", "/", ""]
)
async def test_login_only_returns_to_the_site(setup, path):
    async with setup.browser() as browser:
        landed = urlsplit(await setup.log_in(browser, path))
    assert f"{landed.scheme}://{landed.netloc}{landed.path}" == f"{SITE}{HOME}"
    assert landed.fragment == "telegram=verified"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    [None, {}, {"watches": [{"course": 1}]}, {"watches": [], "choice": "all"}],
)
async def test_unreadable_lists_are_refused(setup, body):
    async with setup.browser() as browser:
        await setup.log_in(browser)
        refused = await browser.post("/connect", json=body, headers=FROM_SITE)
    assert refused.status_code == 400


def test_kept_watches_keep_their_waiting_alerts(tmp_path):
    store = SubscriptionStore(tmp_path / "bot.db")
    math = SubscriptionTarget(TERM, "MATH 202")
    add(store, CS, math)
    batch = store.stage_batch(TERM, 1, 2)

    store.connect_site(
        USER_ID, "hash", semester=TERM, watches=[CS], choice="browser", profile=None
    )

    assert store.list_subscriptions(USER_ID) == [CS]
    assert store.effective_batch_subscriptions(batch.batch_id, USER_ID) == [CS]


def test_sessions_end_after_180_days_without_a_visit(tmp_path):
    now = datetime(2027, 2, 1, tzinfo=UTC)
    store = SubscriptionStore(tmp_path / "bot.db", clock=lambda: now)
    store.connect_site(
        USER_ID, "hash", semester=TERM, watches=[], choice="both", profile=None
    )
    for _ in range(3):
        now += timedelta(days=170)
        assert store.use_site_session("hash") == USER_ID
    now += timedelta(days=181)
    assert store.use_site_session("hash") is None
