"""Personal notification matching and durable delivery."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from telegram.error import BadRequest, Forbidden, RetryAfter

from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.subscriptions.dispatcher import SubscriptionDispatcher
from seatwatch.subscriptions.formatting import BotLinks
from seatwatch.subscriptions.models import SubscriptionTarget
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

LINKS = BotLinks("https://seatwatch.example")


def dispatcher_for(store, enrollment_db, messenger, **kwargs):
    return SubscriptionDispatcher(
        store, enrollment_db, messenger, links=LINKS, **kwargs
    )


def sent(messenger, index=-1):
    """The method and rich HTML of one sendRichMessage call."""
    call = messenger.do_api_request.await_args_list[index]
    method, params = call.args
    return method, params


def prepare_delivery(tmp_path, target):
    store = SubscriptionStore(
        tmp_path / "subscriptions.db",
        clock=lambda: datetime(2026, 8, 24, 12, tzinfo=UTC),
    )
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, target)
    batch = store.stage_batch(target.semester, 10, 11)
    store.mark_channel_succeeded(batch.batch_id)
    store.activate_batch(batch.batch_id)
    return store, batch


@pytest.mark.asyncio
async def test_dispatches_only_watched_section(
    tmp_path, current_snapshot, previous_snapshot
):
    store, batch = prepare_delivery(
        tmp_path, SubscriptionTarget("Spring 2024", "CS 101", "10L")
    )
    current_snapshot.courses["CS 101"].sections["10L"].enrollment = 28
    enrollment_db = MagicMock()
    enrollment_db.get_snapshot_data.side_effect = [current_snapshot, previous_snapshot]
    messenger = AsyncMock()
    messenger.do_api_request.return_value = SimpleNamespace(message_id=1)
    dispatcher = dispatcher_for(
        store,
        enrollment_db,
        messenger,
        slot_note=lambda _semester, _profile: lambda codes: f"<p>Slot {codes}</p>",
    )

    assert await dispatcher.dispatch_one() is True

    method, params = sent(messenger)
    assert "<p>Slot ['CS 101']</p><footer>" in params["rich_message"]["html"]
    assert "I&#x27;m registered</tg-button>" in params["rich_message"]["html"]
    text = params["rich_message"]["html"]
    reply_markup = params["reply_markup"]
    assert method == "sendRichMessage"
    assert params["chat_id"] == 91
    assert params["rich_message"]["skip_entity_detection"] is True
    assert "10L" in text
    assert "11L" not in text
    assert "Spring 2024" in text
    assert params["disable_notification"] is False
    [[register], buttons] = reply_markup.inline_keyboard
    assert register.text == "Register"
    assert buttons[0].callback_data == "watches"
    assert buttons[1].text == "Open course"
    assert store.list_deliveries(batch.batch_id)[0].status == "sent"


@pytest.mark.asyncio
async def test_retry_after_is_persisted(tmp_path, current_snapshot, previous_snapshot):
    store, batch = prepare_delivery(
        tmp_path, SubscriptionTarget("Spring 2024", "CS 101")
    )
    enrollment_db = MagicMock()
    enrollment_db.get_snapshot_data.side_effect = [current_snapshot, previous_snapshot]
    messenger = AsyncMock()
    messenger.do_api_request.side_effect = RetryAfter(timedelta(seconds=7))

    assert await dispatcher_for(store, enrollment_db, messenger).dispatch_one() is True

    delivery = store.list_deliveries(batch.batch_id)[0]
    assert delivery.status == "retry"
    assert delivery.attempt_count == 1
    assert delivery.error_category == "rate_limit"


@pytest.mark.asyncio
async def test_rejected_rich_message_fails_only_its_delivery(
    tmp_path, current_snapshot, previous_snapshot
):
    store, batch = prepare_delivery(
        tmp_path, SubscriptionTarget("Spring 2024", "CS 101")
    )
    enrollment_db = MagicMock()
    enrollment_db.get_snapshot_data.side_effect = [current_snapshot, previous_snapshot]
    messenger = AsyncMock()
    messenger.do_api_request.side_effect = BadRequest("Can't parse rich message")

    assert await dispatcher_for(store, enrollment_db, messenger).dispatch_one()

    delivery = store.list_deliveries(batch.batch_id)[0]
    assert store.get_user(41).active is True
    assert delivery.status == "permanent_failed"
    assert delivery.error_category == "bad_request"


@pytest.mark.asyncio
async def test_forbidden_deactivates_user(
    tmp_path, current_snapshot, previous_snapshot
):
    store, batch = prepare_delivery(
        tmp_path, SubscriptionTarget("Spring 2024", "CS 101")
    )
    enrollment_db = MagicMock()
    enrollment_db.get_snapshot_data.side_effect = [current_snapshot, previous_snapshot]
    messenger = AsyncMock()
    messenger.do_api_request.side_effect = Forbidden("blocked")

    assert await dispatcher_for(store, enrollment_db, messenger).dispatch_one() is True

    assert store.get_user(41).active is False
    assert store.list_deliveries(batch.batch_id)[0].status == "permanent_failed"


@pytest.mark.asyncio
async def test_unsubscribed_delivery_is_skipped(
    tmp_path, current_snapshot, previous_snapshot
):
    target = SubscriptionTarget("Spring 2024", "CS 101")
    store, batch = prepare_delivery(tmp_path, target)
    store.unsubscribe(41, target)
    enrollment_db = MagicMock()
    messenger = AsyncMock()

    assert await dispatcher_for(store, enrollment_db, messenger).dispatch_one() is True

    messenger.do_api_request.assert_not_awaited()
    enrollment_db.get_snapshot_data.assert_not_called()
    assert store.list_deliveries(batch.batch_id)[0].status == "skipped"


@pytest.mark.asyncio
async def test_oversized_course_digest_fails_only_its_delivery(tmp_path):
    store, batch = prepare_delivery(
        tmp_path, SubscriptionTarget("Spring 2024", "CS 101")
    )
    previous_sections = {
        f"{index:03}L": Section(f"{index:03}L", "L", 0, 30, 0) for index in range(600)
    }
    current_sections = {
        code: Section(code, "L", 30, 30, 1) for code in previous_sections
    }
    previous = EnrollmentSnapshot(
        "2024-01-15 09:00:00",
        "Spring 2024",
        0,
        {"CS 101": Course("CS 101", "CS", previous_sections, 0)},
    )
    current = EnrollmentSnapshot(
        "2024-01-15 10:30:00",
        "Spring 2024",
        1 / 30,
        {"CS 101": Course("CS 101", "CS", current_sections, 1 / 30)},
    )
    enrollment_db = MagicMock()
    enrollment_db.get_snapshot_data.side_effect = [current, previous]
    messenger = AsyncMock()

    assert await dispatcher_for(store, enrollment_db, messenger).dispatch_one() is True

    messenger.do_api_request.assert_not_awaited()
    delivery = store.list_deliveries(batch.batch_id)[0]
    assert delivery.status == "permanent_failed"
    assert delivery.error_category == "rendering"


@pytest.mark.asyncio
async def test_batch_snapshots_and_comparison_are_computed_once(
    tmp_path, current_snapshot, previous_snapshot, caplog
):
    target = SubscriptionTarget("Spring 2024", "CS 101")
    store = SubscriptionStore(
        tmp_path / "subscriptions.db",
        clock=lambda: datetime(2026, 8, 24, 12, tzinfo=UTC),
    )
    for user_id in (41, 42):
        store.touch_user(telegram_user_id=user_id, private_chat_id=user_id + 50)
        store.subscribe(user_id, target)
    batch = store.stage_batch(target.semester, 10, 11)
    store.mark_channel_succeeded(batch.batch_id)
    store.activate_batch(batch.batch_id)
    enrollment_db = MagicMock()
    enrollment_db.get_snapshot_data.side_effect = lambda snapshot_id: (
        current_snapshot if snapshot_id == 11 else previous_snapshot
    )
    messenger = AsyncMock()
    dispatcher = dispatcher_for(
        store, enrollment_db, messenger, per_chat_interval=0, global_interval=0
    )

    with caplog.at_level("INFO", logger="seatwatch.subscriptions.dispatcher"):
        while await dispatcher.dispatch_one():
            pass

    assert enrollment_db.get_snapshot_data.call_count == 2
    assert messenger.do_api_request.await_count == 2
    lines = [r.getMessage() for r in caplog.records if "Digest batch" in r.getMessage()]
    assert len(lines) == 1
    assert "deliveries=2" in lines[0]
    assert "peak_rss_mb=" in lines[0]
