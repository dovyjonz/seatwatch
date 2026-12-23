"""The bot message that follows starring courses on the site."""

import asyncio
from typing import Any, cast

import pytest
from telegram import InlineKeyboardMarkup
from telegram.error import Forbidden, TimedOut

from seatwatch.subscriptions.confirmations import WatchConfirmations
from seatwatch.subscriptions.formatting import RichMessage, my_watches_button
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

    async def do_api_request(self, method, params, return_type=None) -> None:
        del return_type
        assert (method, params["chat_id"]) == ("sendRichMessage", USER_ID)
        text, reply_markup = params["rich_message"]["html"], params["reply_markup"]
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

    async def course_message(user_id, target, *, notice):
        assert user_id == USER_ID
        return RichMessage(
            f"{target.course_code}: {notice}",
            InlineKeyboardMarkup([[my_watches_button()]]),
        )

    confirmations = WatchConfirmations(
        store, cast(Any, bot), course_message, quiet_seconds=0.01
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
async def test_one_star_shows_the_course(store):
    bot = FakeBot()
    await star(store, bot, CS)
    assert bot.sent == [("CS 101: You now watch this course.", ["My watches"])]


@pytest.mark.asyncio
async def test_quick_stars_share_one_message(store):
    bot = FakeBot()
    await star(store, bot, CS, MATH, CS)
    assert bot.sent == [
        (
            "<h4>Added 2 watches</h4><ul><li>CS 101</li><li>MATH 161 / 1L</li></ul>",
            ["My watches"],
        )
    ]


@pytest.mark.asyncio
async def test_a_star_taken_back_is_not_announced(store):
    bot = FakeBot()
    await star(store, bot, CS, MATH, stop=[CS])
    await star(store, bot, CS, stop=[CS])
    assert [text for text, _ in bot.sent] == ["MATH 161: You now watch 1L."]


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
