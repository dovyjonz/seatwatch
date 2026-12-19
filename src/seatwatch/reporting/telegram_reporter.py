"""Send channel posts through Telegram."""

import logging

from telegram import Bot

from ..config import get_settings
from ..models import EnrollmentSnapshot
from ..subscriptions.models import SubscriptionTarget
from ..subscriptions.payloads import watch_deep_link
from .channel_post import ChannelPost, CourseLink
from .telegram_rich import send_rich

logger = logging.getLogger(__name__)


class TelegramReporter:
    """Telegram reporting with configuration-managed credentials."""

    def __init__(self):
        settings = get_settings()
        token, chat = settings.telegram_bot_token, settings.telegram_chat_id
        if token is None or chat is None:
            raise ValueError(
                "Telegram credentials are missing. Set TELEGRAM_BOT_TOKEN and "
                "TELEGRAM_CHAT_ID in the environment or a local .env file."
            )
        self.chat_id = chat.get_secret_value()
        self.dry_run = settings.notifications.dry_run
        self.bot = Bot(token=token.get_secret_value())
        self._bot_username: str | None = None

    async def course_link(self, snapshot: EnrollmentSnapshot) -> CourseLink:
        """Map courses listed in ``snapshot`` to a one-tap watch in the bot."""
        if self._bot_username is None:
            self._bot_username = (await self.bot.get_me()).username
        username = self._bot_username

        def link(course_code: str) -> str | None:
            if not username or course_code not in snapshot.courses:
                return None
            try:
                return watch_deep_link(
                    username, SubscriptionTarget(snapshot.semester, course_code)
                )
            except ValueError:
                return None  # unrepresentable or overlong: leave the code plain

        return link

    async def send_post(self, post: ChannelPost) -> None:
        """Send one channel post, silently unless it carries an important change."""
        if self.dry_run:
            logger.info(
                "Dry run: would send channel post chars=%d silent=%s left_out=%d",
                len(post.html),
                post.silent,
                post.left_out,
            )
            return
        await send_rich(
            self.bot, self.chat_id, post.html, disable_notification=post.silent
        )
        logger.info(
            "Sent channel post chars=%d silent=%s left_out=%d",
            len(post.html),
            post.silent,
            post.left_out,
        )
