"""Tell a student in the bot which courses they just started watching on the site."""

import asyncio
import logging

from telegram import Bot, InlineKeyboardMarkup
from telegram.error import Forbidden, TelegramError

from .formatting import BotLinks, added_text, my_watches_button, watching_markup
from .models import SubscriptionTarget
from .store import SubscriptionStore

logger = logging.getLogger(__name__)

# Stars selected one after another go out as one message.
QUIET_SECONDS = 3.0


class WatchConfirmations:
    """Send one message per run of stars, naming only the watches that are still there."""

    def __init__(
        self,
        store: SubscriptionStore,
        bot: Bot,
        links: BotLinks,
        *,
        quiet_seconds: float = QUIET_SECONDS,
    ) -> None:
        self.store = store
        self.bot = bot
        self.links = links
        self.quiet_seconds = quiet_seconds
        self._waiting: dict[
            int, tuple[asyncio.TimerHandle, list[SubscriptionTarget]]
        ] = {}
        self._sending: set[asyncio.Task[None]] = set()

    def add(self, user_id: int, target: SubscriptionTarget) -> None:
        targets: list[SubscriptionTarget] = []
        if user_id in self._waiting:
            timer, targets = self._waiting[user_id]
            timer.cancel()
        timer = asyncio.get_running_loop().call_later(
            self.quiet_seconds, self._start_sending, user_id
        )
        self._waiting[user_id] = (timer, [*targets, target])

    def _start_sending(self, user_id: int) -> None:
        _, added = self._waiting.pop(user_id)
        task = asyncio.create_task(self._send_safely(user_id, added))
        self._sending.add(task)  # asyncio itself keeps only a weak reference
        task.add_done_callback(self._sending.discard)

    async def _send_safely(self, user_id: int, added: list[SubscriptionTarget]) -> None:
        try:
            await self._send(user_id, added)
        except Forbidden:
            await asyncio.to_thread(self.store.deactivate_user, user_id)
        except TelegramError as error:
            logger.warning(
                "A watch confirmation was not sent: %s", type(error).__name__
            )

    async def _send(self, user_id: int, added: list[SubscriptionTarget]) -> None:
        user = await asyncio.to_thread(self.store.get_user, user_id)
        if user is None or not user.active:
            return
        watched = set(await asyncio.to_thread(self.store.list_subscriptions, user_id))
        targets = [target for target in dict.fromkeys(added) if target in watched]
        if not targets:
            return
        await self.bot.send_message(
            user.private_chat_id,
            added_text(targets),
            reply_markup=(
                watching_markup(targets[0], self.links)
                if len(targets) == 1
                else InlineKeyboardMarkup([[my_watches_button()]])
            ),
        )
