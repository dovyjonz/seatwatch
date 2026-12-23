"""The pinned My watches message, edited in place when a reader's seats change."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from contextlib import suppress

from telegram import Bot
from telegram.error import BadRequest, Forbidden, RetryAfter, TelegramError

from ..reporting.telegram_rich import edit_rich, send_rich
from .catalog import SubscriptionCatalog
from .dispatcher import SubscriptionDispatcher, not_modified
from .formatting import BotLinks, RichMessage, render_watches
from .models import LiveList
from .store import SubscriptionStore

logger = logging.getLogger(__name__)

RETRY_SECONDS = 60
_sending = asyncio.Lock()


def _without_time(message: RichMessage) -> str:
    """The time alone isn't news: a list is edited only when a row changed."""
    return message.html.rpartition("<footer>")[0] or message.html


async def send_live_list(
    store: SubscriptionStore, bot: Bot, user_id: int, chat_id: int, message: RichMessage
) -> bool:
    """Send a list silently, remember it and pin it; False if the user has one."""
    async with _sending:  # /watches and the delivery loop may both want one.
        if await asyncio.to_thread(store.live_list_id, user_id) is not None:
            return False
        sent = await send_rich(
            bot, chat_id, message.html, message.markup, disable_notification=True
        )
        await asyncio.to_thread(
            store.record_live_list, user_id, sent.message_id, _without_time(message)
        )
    try:
        await bot.pin_chat_message(chat_id, sent.message_id, disable_notification=True)
    except TelegramError as error:
        # The list still works from its place in the chat.
        logger.warning("A list was not pinned: %s", type(error).__name__)
    return True


async def edit_live_list(
    bot: Bot, chat_id: int, message_id: int, message: RichMessage
) -> bool:
    """Edit a list; False if the user deleted it."""
    try:
        await edit_rich(bot, chat_id, message_id, message.html, message.markup)
    except BadRequest as error:
        return not_modified(error)
    return True


async def retire_live_list(
    bot: Bot, chat_id: int, message_id: int, plain: RichMessage
) -> None:
    """Delete a list that a new one replaces, or stop it saying that it updates."""
    try:
        await bot.delete_message(chat_id, message_id)
    except BadRequest:  # Telegram deletes only messages under 48 hours old.
        with suppress(TelegramError):
            await bot.unpin_chat_message(chat_id, message_id)
        with suppress(TelegramError):
            await edit_rich(bot, chat_id, message_id, plain.html, plain.markup)


class LiveLists:
    """Send, pin and edit one list per user, after any alerts are out."""

    def __init__(
        self,
        store: SubscriptionStore,
        bot: Bot,
        catalog: Callable[[], Awaitable[SubscriptionCatalog | None]],
        links: BotLinks,
        dispatcher: SubscriptionDispatcher,
    ) -> None:
        self.store = store
        self.bot = bot
        self.catalog = catalog
        self.links = links
        self.dispatcher = dispatcher

    async def refresh_one(self) -> bool:
        """Bring at most one list up to date; return whether one was due."""
        live = await asyncio.to_thread(self.store.claim_live_list)
        if live is None:
            return False
        user_id = live.telegram_user_id
        try:
            await self._refresh(live)
            await asyncio.to_thread(self.store.finish_live_list, live)
        except Forbidden:
            await asyncio.to_thread(self.store.deactivate_user, user_id)
        except TelegramError as error:
            logger.warning("A pinned list was not updated: %s", type(error).__name__)
            delay = (
                self.dispatcher.retry_after_seconds(error)
                if isinstance(error, RetryAfter)
                else RETRY_SECONDS
            )
            await asyncio.to_thread(
                self.store.retry_live_list, user_id, delay_seconds=delay
            )
        return True

    async def _refresh(self, live: LiveList) -> None:
        user_id, chat_id = live.telegram_user_id, live.private_chat_id
        targets = await asyncio.to_thread(self.store.list_subscriptions, user_id)
        catalog = await self.catalog()
        if targets and catalog is None:
            await asyncio.to_thread(
                self.store.retry_live_list, user_id, delay_seconds=RETRY_SECONDS
            )
            return
        message = render_watches(
            targets, catalog.snapshot if catalog else None, self.links, live=True
        )
        shown = _without_time(message)
        if live.message_id is None:
            if targets:
                await self.dispatcher.paced(
                    chat_id,
                    lambda: send_live_list(
                        self.store, self.bot, user_id, chat_id, message
                    ),
                )
            else:
                await asyncio.to_thread(self.store.end_live_list, user_id)
            return
        if shown != live.shown:
            message_id = live.message_id
            if not await self.dispatcher.paced(
                chat_id,
                lambda: edit_live_list(self.bot, chat_id, message_id, message),
            ):
                await asyncio.to_thread(
                    self.store.record_live_list, user_id, None, None, was=message_id
                )
                return
            await asyncio.to_thread(
                self.store.record_live_list, user_id, message_id, shown, was=message_id
            )
        if not targets:
            await self._unpin(chat_id, live.message_id)
            await asyncio.to_thread(self.store.end_live_list, user_id)

    async def _unpin(self, chat_id: int, message_id: int) -> None:
        try:
            await self.bot.unpin_chat_message(chat_id, message_id)
        except TelegramError as error:
            logger.warning("A list was not unpinned: %s", type(error).__name__)
