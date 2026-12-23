"""The bot message that follows starring courses on the site."""

import asyncio
from typing import Any, cast

import pytest
from telegram.error import Forbidden, TimedOut

from seatwatch.subscriptions.confirmations import WatchConfirmations
from seatwatch.subscriptions.formatting import BotLinks
from seatwatch.subscriptions.models import SubscriptionTarget
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

USER_ID = 41
CS = SubscriptionTarget("Spring 2024", "CS 101")
MATH = SubscriptionTarget("Spring 2024", "MATH 161", "1L")


class FakeBot:
    def __init__(self) -> None:
        self.sent: list[tuple[str, list[str]]] = []
        self.error: Exception | None = None

    async def send_message(self, chat_id, text, reply_markup) -> None:
        assert chat_id == USER_ID
        if self.error:
            raise self.error
        buttons = [
            button.text for row in reply_markup.inline_keyboard for button in row
        ]
        self.sent.append((text, buttons))


@pytest.fixture
def store(tmp_path):
    store = SubscriptionStore(tmp_path / "bot.db")
    store.touch_user(telegram_user_id=USER_ID, private_chat_id=USER_ID)
    return store


async def star(store, bot, *targets, stop=()):
    """Star targets in quick succession, then wait for the message."""
    confirmations = WatchConfirmations(
        store, cast(Any, bot), BotLinks("https://example.test"), quiet_seconds=0.01
    )
    for target in targets:
        store.add_watch(USER_ID, target)
        confirmations.add(USER_ID, target)
    for target in stop:
        store.unsubscribe(USER_ID, target)
    async with asyncio.timeout(5):
        while confirmations._waiting or confirmations._sending:
            await asyncio.sleep(0.005)


@pytest.mark.asyncio
async def test_one_star_gets_the_same_message_as_in_the_chat(store):
    bot = FakeBot()
    await star(store, bot, CS)
    assert bot.sent == [
        ("Watching CS 101.", ["Stop watching", "Open course", "My watches"])
    ]


@pytest.mark.asyncio
async def test_quick_stars_share_one_message(store):
    bot = FakeBot()
    await star(store, bot, CS, MATH, CS)
    assert bot.sent == [("Added 2 watches:\nCS 101\nMATH 161 / 1L", ["My watches"])]


@pytest.mark.asyncio
async def test_a_star_taken_back_is_not_announced(store):
    bot = FakeBot()
    await star(store, bot, CS, MATH, stop=[CS])
    await star(store, bot, CS, stop=[CS])
    assert [text for text, _ in bot.sent] == ["Watching MATH 161 / 1L."]


@pytest.mark.asyncio
async def test_a_blocked_bot_stops_messaging_the_student(store):
    bot = FakeBot()
    bot.error = TimedOut()
    await star(store, bot, CS)
    assert store.get_user(USER_ID).active is True
    bot.error = Forbidden("blocked")
    await star(store, bot, CS)
    assert store.get_user(USER_ID).active is False
    bot.error = None
    await star(store, bot, CS)
    assert bot.sent == []
