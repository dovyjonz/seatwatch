"""Private-chat commands and inline interactions for course subscriptions."""

import asyncio
import re
from collections.abc import Awaitable, Callable, MutableMapping
from copy import deepcopy
from html import escape
from secrets import token_hex

from telegram import (
    Bot,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
    Update,
)
from telegram.constants import ChatType, ParseMode
from telegram.error import BadRequest, TelegramError
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

from ..data.snapshot_comparator import SnapshotComparator
from ..reporting.telegram_rich import edit_rich, send_rich
from ..utils import get_section_sort_key
from .catalog import SubscriptionCatalog
from .forecasts import SubscriptionForecasts
from .formatting import (
    DETAIL,
    MY_WATCHES,
    STOP,
    WATCH,
    BotLinks,
    RichMessage,
    my_watches_button,
    render_course_facts,
    render_personal_digest,
    render_watch_forecast,
    render_watches,
    styled_button,
    target_callback,
    target_label,
)
from .models import BotDiagnostics, BotProfile, SubscriptionTarget
from .payloads import (
    decode_target,
    decode_watch_import,
    decode_watch_payload,
    encode_target,
)
from .rich_test import (
    EDIT_BUTTONS,
    PLAIN_PROBE,
    previous_observation,
    private_test_channel,
    render_samples,
    send_probe,
)
from .store import SubscriptionStore

DiagnosticsProvider = Callable[[], Awaitable[BotDiagnostics]]
Show = Callable[..., Awaitable[object]]
PAGE_SIZE = 6
WATCH_PROMPT = "Send a course code, such as CSCI 151 or CSCI 151 / 1L."
NOT_READY = "Seat data isn't ready yet. Try again in a moment."
EXPIRED = "That button expired."


class _Expired(Exception):
    """A button whose data no longer matches anything the bot offers."""


def _plural(count: int, singular: str, plural: str) -> str:
    return f"{count} {singular if count == 1 else plural}"


def _typed(value: str) -> str:
    text = " ".join(value.split())
    return text if len(text) <= 40 else text[:39] + "…"


class SubscriptionInteractions:
    """Translate Telegram updates into validated subscription operations."""

    def __init__(
        self,
        store: SubscriptionStore,
        forecasts: SubscriptionForecasts,
        *,
        test_user_id: int | None = None,
        diagnostics: DiagnosticsProvider | None = None,
        app_url: str | None = None,
        site_url: str = "",
        reporting_channel: str | None = None,
    ) -> None:
        self.store = store
        self.forecasts = forecasts
        self.test_user_id = test_user_id
        self._diagnostics_provider = diagnostics
        # app_url is set when the Mini App is enabled: the site inside Telegram.
        self._app_url = app_url
        self._site_url = site_url.rstrip("/")
        self.links = BotLinks(self._site_url, app_url)
        self._reporting_channel = reporting_channel

    def register(self, application: Application) -> None:
        application.add_handler(CommandHandler("start", self.start))
        application.add_handler(CommandHandler("watch", self.watch))
        application.add_handler(CommandHandler("import", self.import_watches))
        application.add_handler(CommandHandler("watches", self.watches))
        application.add_handler(CommandHandler("profile", self.profile))
        application.add_handler(CommandHandler("help", self.help))
        if self.test_user_id is not None:
            application.add_handler(CommandHandler("test", self.developer_diagnostics))
        application.add_handler(
            CallbackQueryHandler(self._rich_test_callback, pattern=r"^test:rich:")
        )
        application.add_handler(CallbackQueryHandler(self.callback))
        application.add_handler(
            MessageHandler(filters.TEXT & ~filters.COMMAND, self.watch_text)
        )

    @staticmethod
    def _sender(update: Update, context: ContextTypes.DEFAULT_TYPE) -> Show:
        """Reply in the chat: a rich message, or a normal one."""
        message = update.effective_message
        chat = update.effective_chat
        if message is None or chat is None:
            raise ValueError("The update has no chat to reply in")

        async def send(text: str, *, rich: bool = False, reply_markup=None, **kwargs):
            if rich:
                return await send_rich(context.bot, chat.id, text, reply_markup)
            return await message.reply_text(text, reply_markup=reply_markup, **kwargs)

        return send

    @staticmethod
    def _editor(update: Update, context: ContextTypes.DEFAULT_TYPE) -> Show:
        """Replace the message whose button was pressed."""
        query = update.callback_query
        chat = update.effective_chat
        if query is None or query.message is None or chat is None:
            raise ValueError("The update has no message to edit")
        message_id = query.message.message_id

        async def edit(text: str, *, rich: bool = False, reply_markup=None, **kwargs):
            if rich:
                return await edit_rich(
                    context.bot, chat.id, message_id, text, reply_markup
                )
            return await query.edit_message_text(
                text, reply_markup=reply_markup, **kwargs
            )

        return edit

    @staticmethod
    async def _show(show: Show, message: RichMessage) -> None:
        await show(message.html, rich=True, reply_markup=message.markup)

    def _find_courses_markup(self) -> InlineKeyboardMarkup | None:
        button = self.links.find_courses()
        return InlineKeyboardMarkup([[button]]) if button else None

    def _home_keyboard(self) -> InlineKeyboardMarkup:
        rows = [[my_watches_button()]]
        if button := self.links.find_courses():
            rows.insert(0, [button])
        return InlineKeyboardMarkup(rows)

    async def start(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not await self._prepare_private(update):
            return
        user = update.effective_user
        if update.effective_message is None or user is None:
            return
        send = self._sender(update, context)
        args = context.args or []
        if not args:
            await send(
                "Get a message when seats change in courses you watch.",
                reply_markup=self._home_keyboard(),
            )
            return
        try:
            link = decode_watch_payload(args[0])
        except ValueError:
            await send(
                f"That link doesn't work. {WATCH_PROMPT}",
                reply_markup=self._find_courses_markup(),
            )
            return
        catalog = await self.forecasts.catalog(None)
        if catalog is None:
            await send(NOT_READY)
            return
        target = catalog.resolve_link(link)
        if target is None:
            await send(
                f"That course isn't in {catalog.snapshot.semester}. Check the link "
                "or find the course in the app.",
                reply_markup=self._find_courses_markup(),
            )
            return
        await self._show_target(send, user.id, target, catalog)

    async def watch(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not await self._prepare_private(update):
            return
        user = update.effective_user
        if update.effective_message is None or user is None:
            return
        send = self._sender(update, context)
        query = " ".join(context.args or []).strip()
        if not query:
            await send(WATCH_PROMPT, reply_markup=self._find_courses_markup())
            return
        await self._add_exact_watches(send, query, user.id)

    async def watch_text(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        if not await self._prepare_private(update):
            return
        message = update.effective_message
        user = update.effective_user
        if message is None or message.text is None or user is None:
            return
        await self._add_exact_watches(
            self._sender(update, context), message.text, user.id
        )

    async def import_watches(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        if not await self._prepare_private(update):
            return
        message = update.effective_message
        if message is None or message.text is None:
            return
        await self._show_import_receipt(
            self._sender(update, context), message.text, context.user_data
        )

    async def watches(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not await self._prepare_private(update):
            return
        user = update.effective_user
        if update.effective_message is None or user is None:
            return
        await self._show_subscriptions(self._sender(update, context), user.id)

    async def profile(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not await self._prepare_private(update):
            return
        user = update.effective_user
        if update.effective_message is not None and user is not None:
            await self._show_profile(
                self._sender(update, context), user.id, context.user_data
            )

    async def _show_profile(self, send, user_id: int, user_data) -> None:
        saved = await asyncio.to_thread(self.store.get_profile, user_id)
        if saved is None:
            await self._start_profile(send, user_data)
            return
        parts = [f"Y{saved.year}", saved.school, saved.major]
        summary = ", ".join(part for part in parts if part)
        catalog = await self.forecasts.catalog(None)
        active = catalog.snapshot.semester if catalog else None
        forecast = (
            await asyncio.to_thread(self.forecasts.forecast, active) if active else None
        )
        note = "" if forecast else "\n\nVerdicts appear when a forecast is published."
        await send(
            f"Your registration profile\n{summary}{note}",
            reply_markup=InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton("Change", callback_data="profile:change"),
                        InlineKeyboardButton("Clear", callback_data="profile:clear"),
                    ]
                ]
            ),
        )

    async def _start_profile(self, send, user_data) -> None:
        catalog = await self.forecasts.catalog(None)
        active = catalog.snapshot.semester if catalog else None
        programs = await asyncio.to_thread(self.forecasts.programs, active)
        key = token_hex(4)
        user_data["profile_picker"] = (key, tuple(programs.items()))
        await send(
            "What year are you in?",
            reply_markup=InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton(
                            label, callback_data=f"profile:{key}:{year}:school:0"
                        )
                        for year, label in enumerate(("Y1", "Y2", "Y3", "Y4+"), start=1)
                    ]
                ]
            ),
        )

    async def _profile_callback(self, edit, user_id: int, data: str, user_data) -> None:
        if data == "profile:change":
            await self._start_profile(edit, user_data)
            return
        if data == "profile:show":
            await self._show_profile(edit, user_id, user_data)
            return
        if data == "profile:clear":
            await edit(
                "Clear your registration profile?",
                reply_markup=InlineKeyboardMarkup(
                    [
                        [
                            styled_button(
                                "Clear profile", "profile:clear:yes", "danger"
                            ),
                            InlineKeyboardButton("Back", callback_data="profile:show"),
                        ]
                    ]
                ),
            )
            return
        if data == "profile:clear:yes":
            user_data.pop("profile_picker", None)
            await asyncio.to_thread(self.store.clear_profile, user_id)
            await edit("Registration profile cleared.")
            return

        picker = user_data.get("profile_picker")
        match = re.fullmatch(
            r"profile:([a-f0-9]{8}):([1-4]):(school|major|save):(-?\d{1,6})(?::(-?\d{1,6}))?",
            data,
            re.ASCII,
        )
        if picker is not None and match is not None and match[1] == picker[0]:
            key, schools = picker
            year, first = int(match[2]), int(match[4])
            second = int(match[5]) if match[5] is not None else None
            prefix = f"profile:{key}:{year}"
            if match[3] == "school" and second is None and first >= 0:
                if not schools:
                    await self._save_profile(edit, user_id, BotProfile(year), user_data)
                    return
                await self._profile_choices(
                    edit,
                    "Choose your school",
                    [school for school, _ in schools],
                    first,
                    f"{prefix}:school",
                    f"{prefix}:major",
                    f"{prefix}:save:-1:-1",
                )
                return
            if match[3] == "save" and first == second == -1:
                await self._save_profile(edit, user_id, BotProfile(year), user_data)
                return
            if 0 <= first < len(schools) and second is not None:
                school, majors = schools[first]
                if match[3] == "major" and second >= 0:
                    await self._profile_choices(
                        edit,
                        "Choose your major",
                        majors,
                        second,
                        f"{prefix}:major:{first}",
                        f"{prefix}:save:{first}",
                        f"{prefix}:save:{first}:-1",
                        value_suffix="",
                    )
                    return
                if match[3] == "save" and -1 <= second < len(majors):
                    major = majors[second] if second >= 0 else None
                    await self._save_profile(
                        edit, user_id, BotProfile(year, school, major), user_data
                    )
                    return
        raise _Expired

    @staticmethod
    async def _profile_choices(
        send,
        prompt,
        labels,
        page,
        page_prefix,
        value_prefix,
        skip,
        *,
        value_suffix=":0",
    ) -> None:
        start = page * PAGE_SIZE
        if start >= len(labels):
            raise _Expired
        rows = [
            [
                InlineKeyboardButton(
                    label, callback_data=f"{value_prefix}:{index}{value_suffix}"
                )
            ]
            for index, label in enumerate(labels[start : start + PAGE_SIZE], start)
        ]
        navigation = []
        if page:
            navigation.append(
                InlineKeyboardButton(
                    "Previous", callback_data=f"{page_prefix}:{page - 1}"
                )
            )
        if start + PAGE_SIZE < len(labels):
            navigation.append(
                InlineKeyboardButton("Next", callback_data=f"{page_prefix}:{page + 1}")
            )
        if navigation:
            rows.append(navigation)
        rows.append([InlineKeyboardButton("Skip", callback_data=skip)])
        await send(prompt, reply_markup=InlineKeyboardMarkup(rows))

    async def _save_profile(
        self, send, user_id: int, profile: BotProfile, user_data
    ) -> None:
        await asyncio.to_thread(self.store.set_profile, user_id, profile)
        user_data.pop("profile_picker", None)
        await self._show_profile(send, user_id, user_data)

    async def help(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if not await self._prepare_private(update):
            return
        message = update.effective_message
        if message is None:
            return
        await message.reply_text(
            "<b>Watch a course</b>\n"
            "Send a course code, such as <code>CSCI 151</code> or "
            "<code>CSCI 151 / 1L</code>. To add several, put each on its own line.\n\n"
            "<b>Commands</b>\n"
            "/watches shows your watches and their seats.\n"
            "/import adds watches copied from the site.\n"
            "/profile sets your year and program for slot forecasts.",
            parse_mode=ParseMode.HTML,
            reply_markup=self._find_courses_markup(),
        )

    async def developer_diagnostics(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        """Show private operational diagnostics to the configured operator."""
        message = update.effective_message
        user = update.effective_user
        if (
            message is None
            or user is None
            or self.test_user_id != user.id
            or not await self._prepare_private(update, reply=False)
        ):
            return
        args = context.args or []
        if args and args[0] == "rich":
            await self._rich_test(message, context.bot, args[1:])
            return
        catalog = await self.forecasts.catalog(None)
        if catalog is None:
            snapshot = "No enrollment snapshot is available."
        else:
            snapshot = (
                f"Semester: {catalog.snapshot.semester}\n"
                f"Latest snapshot: {catalog.snapshot.timestamp}"
            )
        count = len(await asyncio.to_thread(self.store.list_subscriptions, user.id))
        diagnostics = (
            await self._diagnostics_provider()
            if self._diagnostics_provider is not None
            else None
        )
        if diagnostics is None:
            runtime_status = "Bot: running (runtime statistics unavailable)"
            recent = "• Recent logs unavailable."
        else:
            runtime_status = (
                f"Bot: running (uptime {escape(diagnostics.uptime)})\n"
                f"Users: {diagnostics.users} total, {diagnostics.active_users} active\n"
                f"Pending deliveries: {diagnostics.pending_deliveries}"
            )
            event_lines = "\n".join(
                f"• <code>{escape(event)}</code>" for event in diagnostics.recent_logs
            )
            recent = event_lines or "• No recent log records."
        await message.reply_text(
            "<b>Developer diagnostics</b>\n\n"
            f"{snapshot}\n"
            f"{runtime_status}\n"
            f"Watches: {count}\n\n"
            f"<b>Recent logs</b>\n{recent}\n\n"
            "Previewing a simulated change does not modify enrollment or send a "
            "real notification.",
            parse_mode=ParseMode.HTML,
            reply_markup=InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton(
                            "Simulate watched change",
                            callback_data="test:simulate",
                        )
                    ]
                ]
            ),
        )

    async def _rich_test(self, message: Message, bot: Bot, args: list[str]) -> None:
        if len(args) > 1:
            await message.reply_text("Use /test rich with one private test channel ID.")
            return
        mode = args[0] if args else None
        try:
            if mode == "edits":
                await send_probe(bot, message, mode, "")
                return
            catalog = await self.forecasts.catalog(None)
            if catalog is None:
                await message.reply_text(
                    "Seat data is unavailable. Try again when seats appear on the dashboard."
                )
                return
            current = catalog.snapshot
            if mode in {"time-format", "time-no-format"}:
                await send_probe(bot, message, mode, current.timestamp)
                return
            channel_id = None
            if mode is not None:
                channel_id = await private_test_channel(
                    bot, mode, self._reporting_channel
                )
                if channel_id is None:
                    await message.reply_text(
                        "Could not verify the test channel. Use a private channel ID and add the bot as an administrator."
                    )
                    return
            previous = await asyncio.to_thread(
                previous_observation, current, str(self.forecasts.root)
            )
            samples = render_samples(
                current,
                previous,
                bot.username,
                self._site_url,
                mini_app_enabled=self._app_url is not None,
            )
            if not samples:
                await message.reply_text(
                    "No sections are available. Try again when sections appear on the dashboard."
                )
                return
            for html, markup in samples:
                await send_rich(bot, message.chat_id, html, markup)
            if channel_id is not None:
                html, markup = samples[-1]
                await send_rich(bot, channel_id, html, markup)
        except TelegramError:
            await message.reply_text(
                "Telegram could not send a test message. Check the channel permissions if posting to a channel, then try again."
            )

    async def _rich_test_callback(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        query = update.callback_query
        if query is None:
            return
        notice = None
        try:
            notice = await self._route_rich_test(update, context)
        finally:
            await self._answer(query, notice)

    async def _route_rich_test(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> str | None:
        query = update.callback_query
        user = update.effective_user
        chat = update.effective_chat
        message = update.effective_message
        if (
            query is None
            or user is None
            or self.test_user_id != user.id
            or chat is None
            or chat.type != ChatType.PRIVATE
            or message is None
        ):
            return None
        if query.data == "test:rich:row":
            return "Watch selected"
        try:
            if query.data == "test:rich:edit-rich":
                await edit_rich(
                    context.bot,
                    chat.id,
                    message.message_id,
                    "<h4>Rich message edited</h4>",
                    EDIT_BUTTONS,
                )
            elif query.data == "test:rich:edit-plain":
                await query.edit_message_text(PLAIN_PROBE, reply_markup=EDIT_BUTTONS)
            elif query.data == "test:rich:watches":
                await self._show_subscriptions(self._sender(update, context), user.id)
        except BadRequest as error:
            if "message is not modified" not in error.message.lower():
                await message.reply_text(
                    "Telegram rejected the edit. Run /test rich edits to try with fresh messages."
                )
        return None

    @staticmethod
    async def _answer(query, notice: str | None) -> None:
        """Answer a button press once; a press Telegram already dropped is fine."""
        try:
            await (query.answer(notice) if notice else query.answer())
        except BadRequest as error:
            text = error.message.lower()
            if "query is too old" not in text and "query id is invalid" not in text:
                raise

    async def callback(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        """Run a button's action, then answer the press once, even if it failed."""
        query = update.callback_query
        if query is None:
            return
        notice = None
        try:
            notice = await self._route_callback(update, context)
        except BadRequest as error:
            # A second tap on the same button: the message already shows the result.
            if "message is not modified" not in error.message.lower():
                raise
        finally:
            await self._answer(query, notice)

    async def _route_callback(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> str | None:
        query = update.callback_query
        user = update.effective_user
        if (
            query is None
            or user is None
            or not await self._prepare_private(update, reply=False)
            or query.message is None
        ):
            return None
        edit = self._editor(update, context)
        data = query.data or ""
        user_id = user.id
        action, _, payload = data.partition(":")
        try:
            if action in {DETAIL, WATCH, STOP} and payload:
                target = self._decode(payload)
                if action == DETAIL:
                    return await self._show_target(edit, user_id, target)
                if action == WATCH:
                    return await self._watch_target(edit, user_id, target)
                return await self._stop_target(edit, user_id, target)
            if data == MY_WATCHES:
                await self._show_subscriptions(edit, user_id)
                return None
            if data.startswith("import:confirm:"):
                token = data.removeprefix("import:confirm:")
                return await self._confirm_import(
                    edit, user_id, context.user_data, token
                )
            if data == "test:simulate" and self.test_user_id == user_id:
                await self._simulate_change_preview(update, context, user_id)
                return None
            if action == "profile":
                await self._profile_callback(edit, user_id, data, context.user_data)
                return None
            if data in {"settings", "clear", "clear:yes", "delete", "delete:yes"}:
                return await self._settings_callback(edit, user_id, data)
            raise _Expired
        except _Expired:
            await self._show_subscriptions(edit, user_id)
            return EXPIRED

    @staticmethod
    def _decode(payload: str) -> SubscriptionTarget:
        try:
            return decode_target(payload)
        except ValueError as error:
            raise _Expired from error

    async def _settings_callback(
        self, edit: Show, user_id: int, data: str
    ) -> str | None:
        back = [InlineKeyboardButton("Back", callback_data="settings")]
        if data == "settings":
            await edit(
                "<b>Data and settings</b>\n\n"
                "Clear your watches, or delete everything SeatWatch keeps about you.",
                parse_mode=ParseMode.HTML,
                reply_markup=InlineKeyboardMarkup(
                    [
                        [
                            InlineKeyboardButton(
                                "Clear all watches", callback_data="clear"
                            )
                        ],
                        [
                            InlineKeyboardButton(
                                "Delete my data", callback_data="delete"
                            )
                        ],
                        [my_watches_button()],
                    ]
                ),
            )
        elif data == "clear":
            await edit(
                "Clear all watches?",
                reply_markup=InlineKeyboardMarkup(
                    [[styled_button("Clear all watches", "clear:yes", "danger")], back]
                ),
            )
        elif data == "clear:yes":
            count = await asyncio.to_thread(self.store.clear_subscriptions, user_id)
            await edit(
                f"Cleared {_plural(count, 'watch', 'watches')}."
                if count
                else "You had no watches.",
                reply_markup=InlineKeyboardMarkup([[my_watches_button()]]),
            )
            return "Watches cleared"
        elif data == "delete":
            await edit(
                "Delete your watches, profile and everything else SeatWatch keeps "
                "about you?",
                reply_markup=InlineKeyboardMarkup(
                    [[styled_button("Delete my data", "delete:yes", "danger")], back]
                ),
            )
        else:
            await asyncio.to_thread(self.store.delete_user, user_id)
            await edit("Your data was deleted.", reply_markup=self._home_keyboard())
            return "Data deleted"
        return None

    async def _prepare_private(self, update: Update, *, reply: bool = True) -> bool:
        chat = update.effective_chat
        user = update.effective_user
        if chat is None or user is None:
            return False
        if chat.type != ChatType.PRIVATE:
            if reply and update.effective_message:
                await update.effective_message.reply_text(
                    "Use this bot in a private chat."
                )
            return False
        await asyncio.to_thread(
            self.store.touch_user,
            telegram_user_id=user.id,
            private_chat_id=chat.id,
        )
        return True

    async def _add_exact_watches(self, send: Show, query: str, user_id: int) -> None:
        """Add watches for exact course or section codes; browsing is in the app."""
        catalog = await self.forecasts.catalog(None)
        if catalog is None:
            await send(NOT_READY)
            return
        parts = [part.strip() for part in re.split(r"[,;\n]+", query) if part.strip()]
        if len(parts) > 1:
            await self._add_several(send, parts, catalog, user_id)
            return
        target = catalog.exact_target(query)
        if target is None:
            await send(
                f"{_typed(query)} isn't in {catalog.snapshot.semester}. Check the code "
                "or find the course in the app.",
                reply_markup=self._find_courses_markup(),
            )
            return
        changed = await asyncio.to_thread(self.store.add_watch, user_id, target)
        label = target_label(target)
        stop_target = target
        if changed:
            text = f"Watching {label}."
        elif target.is_course:
            text = f"You already watch {label}."
        else:
            watched = await asyncio.to_thread(self.store.list_subscriptions, user_id)
            course = SubscriptionTarget(target.semester, target.course_code)
            if course in watched:
                stop_target = course
                text = (
                    f"You already watch all of {target.course_code}, including "
                    f"{target.section_code}."
                )
            else:
                text = f"You already watch {label}."
        await send(
            text,
            reply_markup=InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton(
                            "Stop watching",
                            callback_data=target_callback(STOP, stop_target),
                        ),
                        self.links.open_course(target.semester, target.course_code),
                    ],
                    [my_watches_button()],
                ]
            ),
        )

    async def _add_several(
        self,
        send: Show,
        parts: list[str],
        catalog: SubscriptionCatalog,
        user_id: int,
    ) -> None:
        targets: list[SubscriptionTarget] = []
        missing = []
        for part in parts:
            target = catalog.exact_target(part)
            if target is None:
                missing.append(_typed(part))
            elif target not in targets:
                targets.append(target)
        if missing:
            await send(
                f"These codes aren't in {catalog.snapshot.semester}:\n"
                + "\n".join(missing)
                + "\n\nCheck them and send the list again.",
                reply_markup=self._find_courses_markup(),
            )
            return
        added = 0
        for target in targets:
            added += await asyncio.to_thread(self.store.add_watch, user_id, target)
        if added == len(targets):
            heading = f"Added {_plural(added, 'watch', 'watches')}:"
        elif added:
            heading = (
                f"Added {_plural(added, 'watch', 'watches')}. You already watched "
                f"the other {len(targets) - added}:"
            )
        else:
            heading = "You already watch all of these:"
        await send(
            heading + "\n" + "\n".join(target_label(target) for target in targets),
            reply_markup=InlineKeyboardMarkup([[my_watches_button()]]),
        )

    async def _show_target(
        self,
        show: Show,
        user_id: int,
        target: SubscriptionTarget,
        catalog: SubscriptionCatalog | None = None,
    ) -> None:
        """Course facts for a course or section, with Watch or Stop watching."""
        catalog = catalog or await self.forecasts.catalog(None)
        watched = set(await asyncio.to_thread(self.store.list_subscriptions, user_id))
        watching = target in watched
        course = catalog.course(target.course_code) if catalog else None
        if catalog is None or course is None or not catalog.resolve(target):
            semester = catalog.snapshot.semester if catalog else target.semester
            rows = [[my_watches_button()]]
            if watching:
                rows.insert(
                    0,
                    [
                        InlineKeyboardButton(
                            "Stop watching", callback_data=target_callback(STOP, target)
                        )
                    ],
                )
            await show(
                f"{target_label(target)} isn't in {semester}.",
                reply_markup=InlineKeyboardMarkup(rows),
            )
            return
        forecast = ""
        if watching:
            lines = await self._watch_forecast_lines(user_id, [target], catalog)
            forecast = lines[target]
        await self._show(
            show,
            render_course_facts(
                catalog.snapshot.semester,
                course,
                catalog.snapshot.timestamp,
                section_code=target.section_code,
                watching=watching,
                links=self.links,
                forecast=forecast,
            ),
        )

    async def _watch_target(
        self, edit: Show, user_id: int, target: SubscriptionTarget
    ) -> str | None:
        catalog = await self.forecasts.catalog(None)
        if catalog is None:
            await edit(NOT_READY)
            return None
        if not catalog.resolve(target):
            await self._show_target(edit, user_id, target, catalog)
            return None
        changed = await asyncio.to_thread(self.store.add_watch, user_id, target)
        course = SubscriptionTarget(target.semester, target.course_code)
        if not changed and not target.is_course:
            watched = await asyncio.to_thread(self.store.list_subscriptions, user_id)
            if course in watched:
                await self._show_target(edit, user_id, course, catalog)
                return f"You already watch all of {target.course_code}"
        await self._show_target(edit, user_id, target, catalog)
        return f"Watching {target_label(target)}"

    async def _stop_target(
        self, edit: Show, user_id: int, target: SubscriptionTarget
    ) -> str:
        removed = await asyncio.to_thread(self.store.unsubscribe, user_id, target)
        if not removed:
            raise _Expired
        label = target_label(target)
        await edit(
            f"Stopped watching {label}.",
            reply_markup=InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton(
                            "Watch again", callback_data=target_callback(WATCH, target)
                        )
                    ],
                    [my_watches_button()],
                ]
            ),
        )
        return f"Stopped watching {label}"

    async def _show_import_receipt(
        self,
        send: Show,
        value: str,
        user_data: MutableMapping | None,
    ) -> None:
        try:
            semester, lines = decode_watch_import(value)
        except ValueError:
            await send(
                "This list isn't a SeatWatch import. On the site, open Watching, "
                "select Import and copy the list again."
            )
            return
        catalog = await self.forecasts.catalog(None)
        if catalog is None:
            await send(NOT_READY)
            return
        if semester != catalog.snapshot.semester:
            await send(
                f"This list is for {semester}. SeatWatch now shows "
                f"{catalog.snapshot.semester}. Copy the list again from the site."
            )
            return
        targets: list[SubscriptionTarget] = []
        missing = []
        for line in lines:
            target = catalog.exact_target(line)
            if target is None:
                missing.append(line)
            elif target not in targets:
                targets.append(target)
        whole = {target.course_code for target in targets if target.is_course}
        targets = [
            target
            for target in targets
            if target.is_course or target.course_code not in whole
        ]
        parts = []
        if targets:
            parts.append(
                "To add:\n"
                + "\n".join(f"• {escape(target_label(target))}" for target in targets)
            )
        if missing:
            parts.append(
                "Not found:\n" + "\n".join(f"• {escape(line)}" for line in missing)
            )
        if not targets:
            await send(
                f"<b>Nothing to import for {escape(semester)}</b>\n\n"
                + "\n\n".join(parts),
                parse_mode=ParseMode.HTML,
            )
            return
        token = token_hex(4)
        if user_data is not None:
            user_data["pending_import"] = {
                "token": token,
                "targets": [encode_target(target) for target in targets],
            }
        await send(
            f"<b>Import watches for {escape(semester)}</b>\n\n" + "\n\n".join(parts),
            parse_mode=ParseMode.HTML,
            reply_markup=InlineKeyboardMarkup(
                [
                    [
                        styled_button(
                            "Add watches", f"import:confirm:{token}", "primary"
                        )
                    ],
                    [InlineKeyboardButton("Cancel", callback_data=MY_WATCHES)],
                ]
            ),
        )

    async def _confirm_import(
        self,
        edit: Show,
        user_id: int,
        user_data: MutableMapping | None,
        token: str,
    ) -> str | None:
        pending = user_data.get("pending_import") if user_data is not None else None
        if not isinstance(pending, dict) or pending.get("token") != token:
            raise _Expired
        if user_data is not None:
            user_data.pop("pending_import", None)
        payloads = pending.get("targets", [])
        try:
            targets = [decode_target(payload) for payload in payloads]
        except ValueError:
            targets = []
        catalog = await self.forecasts.catalog(None)
        if (
            not targets
            or catalog is None
            or any(not catalog.resolve(target) for target in targets)
        ):
            raise _Expired
        for target in targets:
            await asyncio.to_thread(self.store.add_watch, user_id, target)
        await edit(
            f"Added {_plural(len(targets), 'watch', 'watches')}:\n"
            + "\n".join(target_label(target) for target in targets),
            reply_markup=InlineKeyboardMarkup([[my_watches_button()]]),
        )
        return "Watches added"

    async def _simulate_change_preview(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE, user_id: int
    ) -> None:
        edit = self._editor(update, context)
        catalog = await self.forecasts.catalog(None)
        if catalog is None:
            await edit("No enrollment snapshot is available.")
            return
        stored_targets = await asyncio.to_thread(self.store.list_subscriptions, user_id)
        targets = [target for target in stored_targets if catalog.resolve(target)]
        if not targets:
            await edit("Add at least one current watch before simulating a change.")
            return
        target = targets[0]
        previous = deepcopy(catalog.snapshot)
        current = deepcopy(catalog.snapshot)
        course = current.courses[target.course_code]
        section = (
            course.sections.get(target.section_code)
            if not target.is_course
            else next(iter(self._sorted_sections(course)), None)
        )
        if section is None:
            await edit("The watched course has no current sections to simulate.")
            return
        section.enrollment = (
            section.enrollment + 1
            if not section.capacity or section.enrollment < section.capacity
            else max(0, section.enrollment - 1)
        )
        section.fill = section.enrollment / section.capacity if section.capacity else 0
        course.average_fill = sum(item.fill for item in course.sections.values()) / len(
            course.sections
        )
        comparison = SnapshotComparator().compare_snapshots(current, previous)
        messages = render_personal_digest(
            comparison, current, previous, targets, self.links
        )
        if not messages:
            await edit("The selected watch did not produce a reportable simulation.")
            return
        await edit("Simulation only. No enrollment data changed. The digest follows.")
        send = self._sender(update, context)
        for message in messages:
            await self._show(send, message)

    async def _show_subscriptions(self, show: Show, user_id: int) -> None:
        targets = await asyncio.to_thread(self.store.list_subscriptions, user_id)
        catalog = await self.forecasts.catalog(None)
        await self._show(
            show,
            render_watches(targets, catalog.snapshot if catalog else None, self.links),
        )

    async def _watch_forecast_lines(
        self,
        user_id: int,
        targets: list[SubscriptionTarget],
        catalog: SubscriptionCatalog | None,
    ) -> dict[SubscriptionTarget, str]:
        profile = await asyncio.to_thread(self.store.get_profile, user_id)
        forecasts = await self.forecasts.for_watches(targets, profile, catalog)
        return {
            target: render_watch_forecast(
                forecasts.get(target),
                has_profile=profile is not None,
                has_program=bool(profile and profile.school and profile.major),
            )
            for target in targets
        }

    @staticmethod
    def _sorted_sections(course) -> list:
        return sorted(
            course.sections.values(),
            key=lambda section: get_section_sort_key(
                section.section_id, section.section_type
            ),
        )
