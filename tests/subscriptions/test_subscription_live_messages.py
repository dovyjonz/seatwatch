"""Alerts rewritten once their seats are gone, and the pinned My watches list."""

from datetime import UTC, datetime, timedelta
from itertools import count
from types import SimpleNamespace
from typing import Any, cast

import pytest
from telegram.error import BadRequest, NetworkError

from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.subscriptions.catalog import SubscriptionCatalog
from seatwatch.subscriptions.dispatcher import SubscriptionDispatcher
from seatwatch.subscriptions.formatting import BotLinks
from seatwatch.subscriptions.live_list import LiveLists
from seatwatch.subscriptions.models import SubscriptionTarget
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

TERM = "Fall 2026"
LINKS = BotLinks("https://seatwatch.example")
START = datetime(2026, 8, 24, 12, tzinfo=UTC)


class Chat:
    """A Telegram chat: sends add a message, edits change it."""

    def __init__(self):
        self.messages, self.pinned, self.sounds = {}, [], 0
        self.fail = None
        self.during = None  # runs once while a request is in flight
        self._ids = count(1)

    async def do_api_request(self, method, params, return_type=None):
        del return_type
        if self.during:
            during, self.during = self.during, None
            await during()
        if self.fail:
            error, self.fail = self.fail, None
            raise error
        content = (params["rich_message"]["html"], params["reply_markup"])
        if method == "sendRichMessage":
            message_id = next(self._ids)
            self.sounds += not params["disable_notification"]
        else:
            message_id = params["message_id"]
            if message_id not in self.messages:
                raise BadRequest("Message to edit not found")
            if self.messages[message_id] == content:
                raise BadRequest("Message is not modified")
        self.messages[message_id] = content
        return SimpleNamespace(message_id=message_id)

    async def pin_chat_message(self, chat_id, message_id, **_kwargs):
        self.pinned.append(message_id)

    async def unpin_chat_message(self, chat_id, message_id):
        self.pinned.remove(message_id)

    def labels(self, message_id):
        rows = self.messages[message_id][1].inline_keyboard
        return [button.text for row in rows for button in row]


class World:
    """One student watching CSCI 151, and the seats SeatWatch sees minute by minute."""

    def __init__(self, tmp_path, seats):
        self.now, self.chat = START, Chat()
        self.store = SubscriptionStore(tmp_path / "bot.db", clock=lambda: self.now)
        self.store.touch_user(telegram_user_id=41, private_chat_id=91)
        self.store.subscribe(41, SubscriptionTarget(TERM, "CSCI 151"))
        self.snapshots = [self._snapshot(seats)]

        async def no_wait(_seconds):
            return None

        async def catalog():
            return SubscriptionCatalog(self.snapshots[-1])

        bot = cast(Any, self.chat)
        self.dispatcher = SubscriptionDispatcher(
            self.store,
            cast(
                Any,
                SimpleNamespace(get_snapshot_data=lambda index: self.snapshots[index]),
            ),
            bot,
            links=LINKS,
            sleep=no_wait,
        )
        self.lists = LiveLists(self.store, bot, catalog, LINKS, self.dispatcher)

    def _snapshot(self, seats):
        sections = {
            code: Section(code, "L", taken, 30, taken / 30)
            for code, taken in seats.items()
        }
        return EnrollmentSnapshot(
            timestamp=self.now.isoformat(),
            semester=TERM,
            overall_fill=0,
            courses={"CSCI 151": Course("CSCI 151", "CSCI", sections, 0)},
        )

    async def after(self, minutes, **seats):
        """Move time on, see these seats and send whatever is due."""
        self.now += timedelta(minutes=minutes)
        self.snapshots.append(
            self._snapshot({f"{name[1:]}L": taken for name, taken in seats.items()})
        )
        last = len(self.snapshots) - 1
        batch = self.store.stage_batch(TERM, last - 1, last)
        self.store.mark_channel_succeeded(batch.batch_id)
        self.store.activate_batch(batch.batch_id)
        await self.dispatcher.dispatch_one()


@pytest.mark.asyncio
async def test_a_refilled_seat_edits_its_alert_silently(tmp_path):
    world = World(tmp_path, {"1L": 30})
    await world.after(2, s1=28)
    assert "Register" in world.chat.labels(1)

    await world.after(5, s1=30)
    [html, _] = world.chat.messages[1]
    assert "CSCI 151 1L is full again" in html
    assert "It was open for about 5 minutes." in html
    assert "I&#x27;m registered</tg-button>" in html
    assert world.chat.labels(1) == ["My watches", "Open course"]

    # Reopening is news, and its own time open counts from there.
    await world.after(20, s1=29)
    await world.after(3, s1=30)
    assert list(world.chat.messages) == [1, 2]
    assert "about 5 minutes" in world.chat.messages[1][0]
    assert "about 3 minutes" in world.chat.messages[2][0]
    assert world.chat.sounds == 2


@pytest.mark.asyncio
async def test_an_alert_with_a_seat_left_keeps_register(tmp_path):
    world = World(tmp_path, {"1L": 30, "2L": 30})
    await world.after(2, s1=28, s2=28)
    await world.after(5, s1=30, s2=28)

    assert list(world.chat.messages) == [1]
    assert "1 of 2 sections are full now" in world.chat.messages[1][0]
    assert "Register" in world.chat.labels(1)

    await world.after(5, s1=30, s2=30)
    assert list(world.chat.messages) == [1]
    assert "These sections are full now" in world.chat.messages[1][0]
    assert "Register" not in world.chat.labels(1)


@pytest.mark.asyncio
@pytest.mark.parametrize("why", ["old", "deleted"])
async def test_a_fill_is_a_new_silent_message_when_no_alert_can_tell_it(tmp_path, why):
    world = World(tmp_path, {"1L": 30})
    await world.after(2, s1=28)
    if why == "deleted":
        del world.chat.messages[1]
    await world.after(5 if why == "deleted" else 61, s1=30)

    assert "CSCI 151 1L is full" in world.chat.messages[2][0]
    assert world.chat.sounds == 1


@pytest.mark.asyncio
async def test_other_news_with_a_fill_is_still_sent(tmp_path):
    world = World(tmp_path, {"1L": 30, "2L": 30})
    await world.after(2, s1=28, s2=30)
    await world.after(5, s1=30, s2=28)

    assert "full again" in world.chat.messages[1][0]
    assert "open again" in world.chat.messages[2][0]


@pytest.mark.asyncio
async def test_a_failed_edit_is_retried(tmp_path):
    world = World(tmp_path, {"1L": 30})
    await world.after(2, s1=28)
    world.chat.fail = NetworkError("down")
    await world.after(5, s1=30)
    assert "full again" not in world.chat.messages[1][0]

    world.now += timedelta(minutes=1)
    assert await world.dispatcher.dispatch_one()
    assert "full again" in world.chat.messages[1][0]
    assert list(world.chat.messages) == [1]


@pytest.mark.asyncio
async def test_the_pinned_list_follows_seats_and_watches(tmp_path):
    world = World(tmp_path, {"1L": 10})
    await world.after(1, s1=11)
    assert not await world.lists.refresh_one()  # No alert yet, so no list either.

    await world.after(1, s1=30)
    assert await world.lists.refresh_one()
    assert world.chat.pinned == [2]
    assert "30 of 30" in world.chat.messages[2][0]
    assert world.chat.sounds == 0

    # Seat changes too small for an alert still reach the list.
    await world.after(90, s1=20)
    await world.lists.refresh_one()
    await world.after(1, s1=21)
    await world.lists.refresh_one()
    assert "21 of 30" in world.chat.messages[2][0]

    # Nothing changed, so the message is left alone.
    before = world.chat.messages[2]
    await world.after(5, s1=21)
    await world.lists.refresh_one()
    assert world.chat.messages[2] is before

    world.store.clear_subscriptions(41)
    assert await world.lists.refresh_one()
    assert "You don't watch any courses yet" in world.chat.messages[2][0]
    assert world.chat.pinned == []


@pytest.mark.asyncio
async def test_a_list_the_student_deleted_stays_gone(tmp_path):
    world = World(tmp_path, {"1L": 10})
    await world.after(1, s1=30)
    await world.lists.refresh_one()
    del world.chat.messages[2]

    await world.after(90, s1=20)
    await world.lists.refresh_one()
    await world.after(90, s1=30)
    assert not await world.lists.refresh_one()
    assert len(world.chat.pinned) == 1


@pytest.mark.asyncio
async def test_a_retry_after_one_of_two_edits_sends_nothing_new(tmp_path):
    world = World(tmp_path, {"1L": 30, "2L": 30})
    await world.after(1, s1=28, s2=30)
    await world.after(1, s1=28, s2=28)

    async def fail_the_next():
        world.chat.during = fail_now

    async def fail_now():
        world.chat.fail = NetworkError("down")

    world.chat.during = fail_the_next
    await world.after(5, s1=30, s2=30)
    world.now += timedelta(minutes=1)
    assert await world.dispatcher.dispatch_one()
    assert list(world.chat.messages) == [1, 2]
    assert all("full again" in html for html, _ in world.chat.messages.values())


@pytest.mark.asyncio
async def test_a_fill_never_edits_an_alert_that_did_not_offer_it(tmp_path):
    world = World(tmp_path, {"1L": 30, "2L": 20})
    await world.after(1, s1=28, s2=30)
    await world.after(1, s1=28, s2=28)
    del world.chat.messages[2]
    await world.after(1, s1=28, s2=30)

    assert "CSCI 151 2L is full" in world.chat.messages[3][0]


@pytest.mark.asyncio
async def test_deleting_data_while_a_message_is_sent_is_harmless(tmp_path):
    world = World(tmp_path, {"1L": 30})

    async def delete():
        world.store.delete_user(41)

    world.chat.during = delete
    await world.after(1, s1=28)

    world = World(tmp_path / "list", {"1L": 30})
    await world.after(1, s1=28)
    world.chat.during = delete
    assert await world.lists.refresh_one()


@pytest.mark.asyncio
async def test_a_deleted_list_stays_gone_when_watches_change_during_the_edit(tmp_path):
    world = World(tmp_path, {"1L": 10})
    await world.after(1, s1=30)
    await world.lists.refresh_one()
    del world.chat.messages[2]

    async def watch_another():
        world.store.subscribe(41, SubscriptionTarget(TERM, "MATH 161"))

    world.chat.during = watch_another
    await world.after(90, s1=20)
    await world.lists.refresh_one()
    assert not await world.lists.refresh_one()
    assert world.chat.pinned == [2]


@pytest.mark.asyncio
async def test_a_first_list_interrupted_by_a_crash_is_sent_later(tmp_path):
    world = World(tmp_path, {"1L": 10})
    await world.after(1, s1=30)
    assert world.store.claim_live_list()
    assert not await world.lists.refresh_one()
    world.now += timedelta(minutes=6)
    assert await world.lists.refresh_one()
    assert world.chat.pinned == [2]


@pytest.mark.asyncio
async def test_new_sections_offer_seats_and_ones_opened_full_do_not(tmp_path):
    world = World(tmp_path, {"1L": 10})
    await world.after(1, s1=10, s2=5)
    assert "Register" in world.chat.labels(1)

    world.snapshots[-1].courses["CSCI 151"].sections["2L"].capacity = 0
    await world.after(1, s1=10, s2=30)
    assert "Register" not in world.chat.labels(2)
    assert world.chat.sounds == 1
