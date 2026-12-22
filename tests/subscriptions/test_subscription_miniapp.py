"""Telegram Mini App API: initData authentication and watch routes."""

import hashlib
import hmac
import json
import time
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, cast
from urllib.parse import urlencode

import httpx
import pytest

from seatwatch.subscriptions.catalog import SubscriptionCatalog
from seatwatch.subscriptions.miniapp import (
    InvalidInitData,
    MiniAppApi,
    validate_init_data,
)
from seatwatch.subscriptions.models import SubscriptionTarget
from seatwatch.subscriptions.runtime import WebhookConfig, create_web_app
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

BOT_TOKEN = "123456:test-bot-token"
ORIGIN = "https://site.example.test"
USER_ID = 41


def sign_init_data(
    *, user_id=USER_ID, auth_date=None, signer=BOT_TOKEN, tamper=False
) -> str:
    fields = {
        "auth_date": str(int(time.time()) if auth_date is None else auth_date),
        "query_id": "AAH",
        "user": json.dumps({"id": user_id, "first_name": "Ada"}),
    }
    check = "\n".join(f"{key}={fields[key]}" for key in sorted(fields))
    secret = hmac.new(b"WebAppData", signer.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if tamper:
        fields["user"] = json.dumps({"id": user_id + 1, "first_name": "Ada"})
    return urlencode(fields)


def test_init_data_returns_the_signed_user_id():
    assert validate_init_data(sign_init_data(user_id=7), BOT_TOKEN) == 7


@pytest.mark.parametrize(
    "init_data",
    [
        sign_init_data(tamper=True),
        sign_init_data(signer="999:another-bot"),
        sign_init_data(auth_date=int(time.time()) - 25 * 3600),
        sign_init_data(auth_date=int(time.time()) + 3600),
        "",
        "user=%7B%7D&auth_date=1",
    ],
    ids=["tampered", "wrong-bot", "expired", "future", "empty", "unsigned"],
)
def test_init_data_rejects_forged_or_stale_values(init_data):
    with pytest.raises(InvalidInitData):
        validate_init_data(init_data, BOT_TOKEN)


@pytest.fixture
def store(tmp_path):
    return SubscriptionStore(tmp_path / "bot.db")


@pytest.fixture
def client(store, current_snapshot, make_subscription_forecasts):
    catalog = SubscriptionCatalog(current_snapshot)

    async def provide_catalog(_semester):
        return catalog

    api = MiniAppApi(
        store, make_subscription_forecasts(provide_catalog), BOT_TOKEN, ORIGIN
    )
    return miniapp_client(api)


def miniapp_client(api):
    application = SimpleNamespace(bot=None, update_queue=None)
    app = create_web_app(
        cast(Any, application),
        WebhookConfig("https://bot.example.test/telegram", "secret"),
        miniapp=api,
        site_origin=ORIGIN,
    )
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="https://bot.example.test"
    )


def auth(**kwargs) -> dict[str, str]:
    return {"Authorization": f"tma {sign_init_data(**kwargs)}", "Origin": ORIGIN}


COURSE = {"semester": "Spring 2024", "course": "CS 101"}
PROFILE = {"year": 3, "school": "SCAI", "major": "Computer Science"}


@pytest.mark.asyncio
async def test_profile_round_trip_authentication_and_cors(
    client, publish_subscription_forecast
):
    publish_subscription_forecast()
    async with client:
        path = "/miniapp/profile"
        for method in ("GET", "PUT"):
            denied = await client.request(
                method, path, json=PROFILE, headers=auth(tamper=True)
            )
            assert denied.status_code == 401
        assert (await client.get(path, headers=auth())).json() == {"profile": None}
        preflight = await client.options(
            path,
            headers={
                "Origin": ORIGIN,
                "Access-Control-Request-Method": "PUT",
                "Access-Control-Request-Headers": "authorization, content-type",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers["access-control-allow-origin"] == ORIGIN

        saved = await client.put(path, json={**PROFILE, "user_id": 99}, headers=auth())
        assert saved.json() == {"profile": {**PROFILE, "undeclared": False}}
        assert (await client.get(path, headers=auth())).json() == saved.json()
        assert (await client.get(path, headers=auth(user_id=99))).json() == {
            "profile": None
        }

        invalid = await client.put(
            path, json={**PROFILE, "entryYear": True}, headers=auth()
        )
        assert invalid.status_code == 400
        override = await client.put(
            path, json={**PROFILE, "entryYear": 2023}, headers=auth()
        )
        assert override.json() == {
            "profile": {**PROFILE, "undeclared": False, "entryYear": 2023}
        }
        assert (await client.get(path, headers=auth())).json() == override.json()
        reset = await client.put(
            path, json={**PROFILE, "entryYear": None}, headers=auth()
        )
        assert reset.json() == saved.json()

        for fields in ({"undeclared": True}, {"major": "Undeclared"}):
            saved = await client.put(
                path, json={"year": 6, "school": "SCAI", **fields}, headers=auth()
            )
            assert saved.json() == {
                "profile": {
                    "year": 6,
                    "school": "SCAI",
                    "major": "Undeclared",
                    "undeclared": True,
                }
            }
        skipped = await client.put(
            path, json={"year": 1, "school": None, "major": None}, headers=auth()
        )
        assert skipped.json() == {
            "profile": {"year": 1, "school": None, "major": None, "undeclared": False}
        }
        cleared = await client.request("PUT", path, content="null", headers=auth())
        assert cleared.json() == {"profile": None}
        assert (await client.get(path, headers=auth())).json() == cleared.json()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "invalid",
    [
        {"year": 0},
        {"year": 7},
        {"year": True},
        {"year": "3"},
        {"school": []},
        {"school": "SOE"},
        {"school": None},
        {"major": "Robotics"},
        {"major": []},
        {"undeclared": "true"},
        {"undeclared": True},
    ],
)
async def test_profile_validates_program_against_live_priorities(
    client, publish_subscription_forecast, invalid
):
    publish_subscription_forecast()
    async with client:
        saved = await client.put(
            "/miniapp/profile", json={**PROFILE, **invalid}, headers=auth()
        )
        assert saved.status_code == 400
        assert (await client.get("/miniapp/profile", headers=auth())).json() == {
            "profile": None
        }


@pytest.mark.asyncio
@pytest.mark.parametrize("semester", ["Spring 2024", "Fall 2023"])
async def test_profile_programs_fall_back_to_latest_available_forecast(
    store,
    current_snapshot,
    make_subscription_forecasts,
    publish_subscription_forecast,
    semester,
):
    publish_subscription_forecast(semester, with_priority=False)

    async def provide_catalog(_semester):
        return SubscriptionCatalog(current_snapshot)

    forecasts = make_subscription_forecasts(
        provide_catalog, ("Spring 2024", "Fall 2023")
    )
    async with miniapp_client(
        MiniAppApi(store, forecasts, BOT_TOKEN, ORIGIN)
    ) as client:
        profile = {"year": 1, "school": "SOE", "major": "Robotics"}
        saved = await client.put("/miniapp/profile", json=profile, headers=auth())
        assert saved.json() == {"profile": {**profile, "undeclared": False}}


@pytest.mark.asyncio
async def test_watch_verdict_reasons_track_current_priorities_forecast_and_live_seats(
    store,
    current_snapshot,
    make_subscription_forecasts,
    publish_subscription_forecast,
    publish_live_subscription_forecast,
):
    priorities = publish_subscription_forecast()
    live_section = current_snapshot.courses["CS 101"].sections["10L"]
    live_section.capacity = 40

    async def provide_catalog(_semester):
        return SubscriptionCatalog(current_snapshot)

    forecasts = make_subscription_forecasts(provide_catalog)
    async with miniapp_client(
        MiniAppApi(store, forecasts, BOT_TOKEN, ORIGIN)
    ) as client:
        await client.put("/miniapp/profile", json=PROFILE, headers=auth())
        await client.post(
            "/miniapp/watches", json={**COURSE, "section": "10L"}, headers=auth()
        )

        async def watch():
            return (await client.get("/miniapp/watches", headers=auth())).json()[
                "watches"
            ][0]

        prediction = await watch()
        assert (prediction["verdict"], prediction["slot"], prediction["fillsBy"]) == (
            "likely full",
            "P2 Y3",
            "P1 Y2",
        )
        assert prediction["reasons"] == [
            "In Spring 2023, at least half of the sections taught by Rybakova were full by P1 Y2.",
            "This section has 40 seats. Similar sections averaged 50 last Spring.",
            "About 420 students can register before you.",
        ]

        assert prediction["forecastTimestamp"] == "Forecast from 16 Jan"
        await client.put(
            "/miniapp/profile", json={**PROFILE, "year": 2}, headers=auth()
        )
        no_priority = await watch()
        assert (
            no_priority["verdict"],
            no_priority["slot"],
            no_priority["fillsBy"],
        ) == (
            "not open to you",
            None,
            None,
        )
        await client.put("/miniapp/profile", json=PROFILE, headers=auth())

        live_path = publish_live_subscription_forecast()
        live = await watch()
        assert live["verdict"] == "likely open"
        assert live["forecastTimestamp"] == "Updated 16 Jan 16:30"
        live_path.unlink()

        document = json.loads(priorities.read_text())
        document["courses"]["CS 101"]["tiers"][0].append(
            {"year": 1, "school": "SCAI", "major": None, "undeclared": True}
        )
        priorities.write_text(json.dumps(document))
        changed = await watch()
        assert changed["verdict"] == "likely full"
        assert changed["reasons"] == prediction["reasons"][:2]

        path = priorities.parent.parent.parent / "forecasts/spring-2024.json"
        document = json.loads(path.read_text())
        document["courses"]["CS 101"]["sections"]["10L"]["p"] = [0.1] * 8
        path.write_text(json.dumps(document))
        assert (await watch())["verdict"] == "likely open"

        live_section.enrollment = live_section.capacity
        full = await watch()
        assert (full["verdict"], full["fillsBy"], full["reasons"]) == (None, None, [])

        live_section.enrollment = 25
        forecasts.clock = lambda: datetime(2024, 1, 23, 6, tzinfo=UTC)
        opened = await watch()
        assert (opened["verdict"], opened["fillsBy"], opened["reasons"]) == (
            None,
            None,
            [],
        )


@pytest.mark.asyncio
async def test_add_list_and_remove_watches_use_the_real_store(client, store):
    async with client:
        added = await client.post("/miniapp/watches", json=COURSE, headers=auth())
        section = await client.post(
            "/miniapp/watches", json={**COURSE, "section": "10L"}, headers=auth()
        )
        listed = await client.get("/miniapp/watches", headers=auth())

        assert added.status_code == 200
        assert added.json()["added"] is True
        # Same dedupe as the bot: a section under a whole-course watch is covered.
        assert section.json()["added"] is False
        body = listed.json()
        assert body["semester"] == "Spring 2024"
        assert [(w["course"], w["section"]) for w in body["watches"]] == [
            ("CS 101", "")
        ]
        assert store.list_subscriptions(USER_ID) == [
            SubscriptionTarget("Spring 2024", "CS 101")
        ]

        removed = await client.delete(
            f"/miniapp/watches/{body['watches'][0]['id']}", headers=auth()
        )
        assert removed.json()["removed"] is True
        assert removed.json()["watches"] == []
        assert store.list_subscriptions(USER_ID) == []


@pytest.mark.asyncio
async def test_watches_belong_to_the_signed_user_only(client, store):
    async with client:
        await client.post("/miniapp/watches", json=COURSE, headers=auth())
        other = await client.get("/miniapp/watches", headers=auth(user_id=99))

    assert other.json()["watches"] == []
    assert store.list_subscriptions(USER_ID) != []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    [
        {"semester": "Spring 2024", "course": "NOPE 999"},
        {"semester": "Spring 2024", "course": "CS 101", "section": "99X"},
        {"semester": "Fall 2020", "course": "CS 101"},
    ],
)
async def test_unknown_targets_are_not_watchable(client, store, body):
    async with client:
        response = await client.post("/miniapp/watches", json=body, headers=auth())

    assert response.status_code == 404
    assert store.list_subscriptions(USER_ID) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("body", [{}, [], {"semester": 1, "course": "CS 101"}])
async def test_malformed_bodies_are_rejected(client, body):
    async with client:
        response = await client.post("/miniapp/watches", json=body, headers=auth())

    assert response.status_code == 400


@pytest.mark.asyncio
async def test_requests_without_valid_init_data_are_unauthorized(client, store):
    async with client:
        missing = await client.get("/miniapp/watches", headers={"Origin": ORIGIN})
        forged = await client.post(
            "/miniapp/watches", json=COURSE, headers=auth(tamper=True)
        )
        expired = await client.get(
            "/miniapp/watches", headers=auth(auth_date=int(time.time()) - 90_000)
        )

    assert [r.status_code for r in (missing, forged, expired)] == [401, 401, 401]
    assert store.list_subscriptions(USER_ID) == []


@pytest.mark.asyncio
async def test_only_the_site_origin_may_call_the_api(client, store):
    async with client:
        foreign = await client.post(
            "/miniapp/watches",
            json=COURSE,
            headers={**auth(), "Origin": "https://evil.example.test"},
        )
        preflight = await client.options(
            "/miniapp/watches",
            headers={
                "Origin": ORIGIN,
                "Access-Control-Request-Method": "DELETE",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        rejected_preflight = await client.options(
            "/miniapp/watches",
            headers={
                "Origin": "https://evil.example.test",
                "Access-Control-Request-Method": "POST",
            },
        )
        allowed = await client.get("/miniapp/watches", headers=auth())

    assert foreign.status_code == 403
    assert store.list_subscriptions(USER_ID) == []
    assert preflight.status_code == 200
    assert preflight.headers["access-control-allow-origin"] == ORIGIN
    assert rejected_preflight.status_code == 400
    assert allowed.headers["access-control-allow-origin"] == ORIGIN


@pytest.mark.asyncio
async def test_user_touch_is_throttled(
    store, current_snapshot, make_subscription_forecasts
):
    touches = []
    real_touch = store.touch_user
    store.touch_user = lambda **kw: (touches.append(kw), real_touch(**kw))[1]
    now = 0.0

    async def provide_catalog(_semester):
        return SubscriptionCatalog(current_snapshot)

    api = MiniAppApi(
        store,
        make_subscription_forecasts(provide_catalog),
        BOT_TOKEN,
        ORIGIN,
        clock=lambda: now,
    )
    request = SimpleNamespace(
        headers={
            "origin": ORIGIN,
            "authorization": f"tma {sign_init_data()}",
        }
    )
    await api._authenticate(cast(Any, request))
    now += 10
    await api._authenticate(cast(Any, request))
    assert len(touches) == 1
    now += api.touch_interval
    await api._authenticate(cast(Any, request))
    assert len(touches) == 2
