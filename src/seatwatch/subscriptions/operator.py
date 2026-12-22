"""The operator menu behind ``/test``: health, logs, milestones and actions.

Only the configured test user sees it, and only in a private chat. Every page
edits one message in place. State comes from ``control.db``, which the
scheduler writes; the bot only reads it and queues requests.
"""

import asyncio
import datetime as dt
import hashlib
import logging
import re
import shutil
from collections.abc import Awaitable, Callable
from pathlib import Path
from zoneinfo import ZoneInfo

from telegram import (
    Bot,
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
    Update,
)
from telegram.constants import ChatType
from telegram.error import BadRequest, TelegramError
from telegram.ext import (
    Application,
    ApplicationHandlerStop,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

from ..config import Settings
from ..control.announcements import kind_of, parse
from ..control.intake import (
    LABELS,
    Note,
    in_window,
    intake,
    milestone_times,
    short_time,
)
from ..control.store import Action, ControlStore, Request
from .forecasts import SubscriptionForecasts
from .models import BotDiagnostics

logger = logging.getLogger(__name__)

DiagnosticsProvider = Callable[[], Awaitable[BotDiagnostics]]
RichTest = Callable[[Message, Bot, list[str]], Awaitable[None]]
Clock = Callable[[], dt.datetime]

STALE_AFTER = dt.timedelta(minutes=2)
LOG_PAGE = 10
LOG_LINE = 360  # ten lines stay under Telegram's 4096 characters
CONFIGURED_SHOWN = 8
RUNTIME_SHOWN = 8  # per page
LABEL_LIMIT = 60
ADD_STATE = "op_add"
ADD_FORMAT = "YYYY-MM-DD HH:MM label, such as 2027-01-20 16:30 Cap raise"
ACTIONS: dict[str, tuple[str, str, str]] = {
    # The button, the start of the done message, and the failure message.
    "poll": ("Check now", "Check finished", "Check failed."),
    "site": ("Publish site", "Site published", "Site publishing failed."),
    "priorities": (
        "Refresh priorities",
        "Priorities refreshed",
        "Priority refresh failed.",
    ),
}
_ADD_TIME = re.compile(r"^\s*(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})\s+(\S.*?)\s*$")
_LOOKS_LIKE_TIME = re.compile(r"^\s*\d{4}-\d{1,2}-\d{1,2}\b")


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def ago(delta: dt.timedelta) -> str:
    """Two units at most: ``45s``, ``2m``, ``3h 5m``, ``3d 4h``."""
    seconds = max(0, int(delta.total_seconds()))
    days, rest = divmod(seconds, 86400)
    hours, rest = divmod(rest, 3600)
    minutes, seconds = divmod(rest, 60)
    if days:
        return f"{days}d {hours}h" if hours else f"{days}d"
    if hours:
        return f"{hours}h {minutes}m" if minutes else f"{hours}h"
    if minutes:
        return f"{minutes}m {seconds}s" if seconds and minutes < 10 else f"{minutes}m"
    return f"{seconds}s"


def configured_milestones(
    settings: Settings, tz: ZoneInfo
) -> list[tuple[dt.datetime, str]]:
    """Every deadline and priority time in ``settings.toml``, with its label."""
    found = []
    for semester in settings.semesters.values():
        entries = [(time, label) for time, label in semester.deadlines]
        for priority, slots in semester.priorities.items():
            entries.extend(
                (time, label if label.startswith("_") else f"P{priority} {label}")
                for time, label in slots
            )
        for time, label in entries:
            at = dt.datetime.fromisoformat(time)
            at = at.astimezone(tz) if at.tzinfo else at.replace(tzinfo=tz)
            found.append((at, "hidden" if label.startswith("_") else label))
    return sorted(found)


def _button(text: str, data: str) -> InlineKeyboardButton:
    return InlineKeyboardButton(text, callback_data=data)


BACK = [_button("Back", "op:home")]


class OperatorMenu:
    """Register ``/test`` and the ``op:`` buttons for the operator."""

    def __init__(
        self,
        control: ControlStore,
        *,
        settings: Settings,
        tz: ZoneInfo,
        test_user_id: int | None,
        forecasts: SubscriptionForecasts,
        diagnostics: DiagnosticsProvider | None,
        rich_test: RichTest,
        email_status: Callable[[], str] = lambda: "Email intake is off.",
        clock: Clock = _now,
    ) -> None:
        self.control = control
        self.settings = settings
        self.tz = tz
        self.test_user_id = test_user_id
        self.forecasts = forecasts
        self.diagnostics = diagnostics
        self.rich_test = rich_test
        self.email_status = email_status
        self.clock = clock

    def register(self, application: Application) -> None:
        if self.test_user_id is None:
            return
        application.add_handler(CommandHandler("test", self.command))
        application.add_handler(CallbackQueryHandler(self.callback, pattern=r"^op:"))
        # Group -1 runs first, so a pending Add never reaches the watch handler.
        application.add_handler(
            MessageHandler(filters.TEXT & ~filters.COMMAND, self.add_text), group=-1
        )

    def _is_operator(self, update: Update) -> bool:
        user, chat = update.effective_user, update.effective_chat
        return (
            user is not None
            and user.id == self.test_user_id
            and chat is not None
            and chat.type == ChatType.PRIVATE
        )

    # Entry points

    async def command(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        message = update.effective_message
        if message is None or not self._is_operator(update):
            return
        args = context.args or []
        if args and args[0] == "rich":
            await self.rich_test(message, context.bot, args[1:])
            return
        text, markup = await self.home()
        await message.reply_text(text, reply_markup=markup)

    async def callback(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        query = update.callback_query
        if query is None:
            return
        notice = None
        try:
            if self._is_operator(update):
                notice = await self._route(update, context, query)
        except BadRequest as error:
            if "message is not modified" not in error.message.lower():
                raise
        finally:
            try:
                await (query.answer(notice) if notice else query.answer())
            except BadRequest:
                pass  # Telegram already dropped the press

    async def _route(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE, query: CallbackQuery
    ) -> str | None:
        data = query.data or ""
        parts = data.split(":")
        page: tuple[str, InlineKeyboardMarkup] | None = None
        notice = None
        user_data = context.user_data if context.user_data is not None else {}
        if parts[1] != "ms" or parts[2:] != ["add"]:
            user_data.pop(ADD_STATE, None)
        match parts[1:]:
            case ["home"]:
                page = await self.home()
            case ["status"]:
                page = await self.status()
            case ["logs", offset] if offset.isdigit():
                page = self.logs(int(offset))
            case ["ms"]:
                page = self.milestones()
            case ["ms", "p", offset] if offset.isdigit():
                page = self.milestones(int(offset))
            case ["ms", "add"]:
                user_data[ADD_STATE] = True
                page = (
                    (
                        f"Send one message: {ADD_FORMAT} (registrar time), "
                        "or paste a registrar email."
                    ),
                    InlineKeyboardMarkup([[_button("Cancel", "op:ms")]]),
                )
            case ["ms", "x" | "r" as change, number, offset] if (
                number.isdigit() and offset.isdigit()
            ):
                await asyncio.to_thread(
                    self.control.set_cancelled, int(number), change == "x"
                )
                page = self.milestones(int(offset))
            case ["ann"]:
                page = self.announcements()
            case ["act"]:
                page = await self.actions()
            case ["act", action] if action in ACTIONS:
                await asyncio.to_thread(self.control.add_request, _action(action))
                notice = "Queued."
                page = await self.actions()
            case ["prev"]:
                page = self.previews()
            case ["prev", mode] if mode in {"samples", "edits"}:
                message = update.effective_message
                if message is not None:
                    await self.rich_test(
                        message, context.bot, [] if mode == "samples" else [mode]
                    )
                return None
            case ["an", "cancel" | "restore" as change, number] if number.isdigit():
                page = await self._toggle_announcement(int(number), change == "cancel")
            case _:
                page = await self.home()
                notice = "That button expired."
        text, markup = page
        await query.edit_message_text(text, reply_markup=markup)
        return notice

    async def add_text(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        """Consume the reply to Milestones → Add before anything else sees it."""
        message = update.effective_message
        user_data = context.user_data
        if (
            message is None
            or user_data is None
            or not user_data.get(ADD_STATE)
            or not self._is_operator(update)
        ):
            return
        found = await self._add(message.text or "")
        if isinstance(found, Note):
            text, markup, done = found.text, self.note_markup(found), True
        else:
            text, markup, done = found
        if done:
            user_data.pop(ADD_STATE, None)
        try:
            await message.reply_text(text, reply_markup=markup)
        except TelegramError:
            if isinstance(found, Note):
                # The background sender delivers it, Cancel button included.
                await asyncio.to_thread(
                    self.control.mark_note_sent, found.announcement_id, sent=False
                )
            raise
        raise ApplicationHandlerStop

    # Pages

    def _status_age(self) -> tuple[dt.timedelta, dict] | None:
        found = self.control.read_status()
        if found is None:
            return None
        updated, document = found
        return self.clock() - updated, document

    def _health(self) -> str:
        found = self._status_age()
        if found is None:
            return "The scheduler hasn't reported yet."
        age, document = found
        if age > STALE_AFTER:
            return f"Scheduler stopped, last seen {ago(age)} ago."
        started = (document.get("last_poll") or {}).get("started")
        if started is None:
            return "Scheduler running, no check yet."
        last = ago(self.clock() - dt.datetime.fromisoformat(started))
        failed = "" if document["last_poll"].get("ok") is not False else ", failed"
        return f"Scheduler polling, last check {last} ago{failed}."

    def _next_milestone(self) -> str:
        now = self.clock()
        upcoming = [
            (at, label)
            for at, label in configured_milestones(self.settings, self.tz)
            if at > now
        ]
        upcoming.extend(
            (item.at, f"{item.label}, added")
            for item in self.control.milestones(since=now)
            if item.active
        )
        if not upcoming:
            return "No milestone ahead."
        at, label = min(upcoming)
        return f"Next milestone: {label} at {self._time(at)}, in {ago(at - now)}."

    async def home(self) -> tuple[str, InlineKeyboardMarkup]:
        health = await asyncio.to_thread(self._health)
        milestone = await asyncio.to_thread(self._next_milestone)
        lines = ["Operator menu", health, milestone]
        if self.diagnostics is not None:
            diagnostics = await self.diagnostics()
            lines.append(f"Pending deliveries: {diagnostics.pending_deliveries}")
        markup = InlineKeyboardMarkup(
            [
                [_button("Status", "op:status"), _button("Logs", "op:logs:0")],
                [_button("Milestones", "op:ms"), _button("Announcements", "op:ann")],
                [_button("Actions", "op:act"), _button("Previews", "op:prev")],
            ]
        )
        return "\n".join(lines), markup

    async def status(self) -> tuple[str, InlineKeyboardMarkup]:
        lines = ["Status", "", "Scheduler"]
        found = await asyncio.to_thread(self._status_age)
        lines.append(await asyncio.to_thread(self._health))
        if found is not None:
            lines.extend(self._scheduler_lines(found[1]))
        lines += ["", "Bot"]
        if self.diagnostics is None:
            lines.append("Bot statistics are unavailable.")
        else:
            bot = await self.diagnostics()
            lines.append(
                f"Running for {bot.uptime}, {bot.users} users ({bot.active_users} "
                f"active), {bot.pending_deliveries} pending deliveries"
            )
        lines.append(self.email_status())
        lines += ["", "Data"]
        catalog = await self.forecasts.catalog(None)
        if catalog is None:
            lines.append("No seat data stored yet.")
        else:
            lines.append(
                f"{catalog.snapshot.semester}, stored {catalog.snapshot.timestamp}"
            )
        lines.append(await asyncio.to_thread(self._disk_line))
        return "\n".join(lines), InlineKeyboardMarkup([BACK])

    def _scheduler_lines(self, document: dict) -> list[str]:
        def when(value: str | None) -> str:
            if value is None:
                return "none"
            return self._time(dt.datetime.fromisoformat(value))

        poll = document.get("last_poll") or {}
        next_poll = document.get("next_poll")  # None while a check runs
        result = {True: "ok", False: "failed"}.get(poll.get("ok"), "")
        lines = [
            (
                f"Mode: {document.get('mode')}, hot window: "
                f"{'yes' if document.get('hot') else 'no'}"
            ),
            f"Last check: {when(poll.get('started'))}{', ' + result if result else ''}",
            f"Next check: {when(next_poll) if next_poll else 'in progress'}",
        ]
        milestone = document.get("next_milestone")
        if milestone:
            source = "added" if milestone.get("runtime") else "configured"
            lines.append(f"Next milestone: {when(milestone['at'])}, {source}")
        for name, job in (document.get("jobs") or {}).items():
            line = f"Job {name}: {job.get('state')}"
            if job.get("last_finished"):
                duration = job.get("duration_s")
                took = f", {ago(dt.timedelta(seconds=duration))}" if duration else ""
                outcome = "ok" if job.get("ok") else "failed"
                line += f", last {when(job['last_finished'])}{took}, {outcome}"
            lines.append(line)
        lines.append(f"Last channel report: {when(document.get('last_report'))}")
        lines.append(f"Started: {when(document.get('started'))}")
        return lines

    def _disk_line(self) -> str:
        path = self.control.path
        size = sum(
            candidate.stat().st_size
            for candidate in (path, Path(f"{path}-wal"))
            if candidate.exists()
        )
        free = shutil.disk_usage(path.parent).free
        return (
            f"Control file {size / 1024:.0f} KB, data disk {free / 2**30:.1f} GB free"
        )

    def logs(self, offset: int) -> tuple[str, InlineKeyboardMarkup]:
        records = self.control.logs(offset=offset, limit=LOG_PAGE)
        total = self.control.log_count()
        if not records:
            lines = ["Logs", "No warnings stored."]
        else:
            lines = [f"Logs {offset + 1}–{offset + len(records)} of {total}"]
            for record in records:
                line = (
                    f"{record.at.astimezone(self.tz):%H:%M %d %b} {record.level} "
                    f"{record.process}: {record.message}"
                )
                lines.append(
                    line if len(line) <= LOG_LINE else line[: LOG_LINE - 1] + "…"
                )
        row = []
        if offset > 0:
            row.append(_button("Newer", f"op:logs:{max(0, offset - LOG_PAGE)}"))
        if offset + LOG_PAGE < total:
            row.append(_button("Older", f"op:logs:{offset + LOG_PAGE}"))
        return "\n".join(lines), InlineKeyboardMarkup([row, BACK] if row else [BACK])

    def milestones(self, offset: int = 0) -> tuple[str, InlineKeyboardMarkup]:
        now = self.clock()
        configured = [
            (at, label)
            for at, label in configured_milestones(self.settings, self.tz)
            if at > now
        ][:CONFIGURED_SHOWN]
        added = self.control.milestones(since=now - dt.timedelta(hours=24))
        runtime = added[offset : offset + RUNTIME_SHOWN]
        lines = ["Milestones", "", "From settings.toml"]
        lines += [f"{self._time(at)}  {label}" for at, label in configured] or [
            "No upcoming milestones in settings.toml."
        ]
        lines += ["", "Added here or by email"]
        rows = []
        for item in runtime:
            state = "" if item.active else ", cancelled"
            lines.append(f"{self._time(item.at)}  {item.label} ({item.source}{state})")
            short = f"{item.at.astimezone(self.tz):%H:%M %d %b}"
            if item.active:
                rows.append([_button(f"Cancel {short}", f"op:ms:x:{item.id}:{offset}")])
            else:
                rows.append(
                    [_button(f"Restore {short}", f"op:ms:r:{item.id}:{offset}")]
                )
        if not runtime:
            lines.append("No milestones added in the last 24 hours or ahead.")
        pages = []
        if offset > 0:
            pages.append(
                _button("Earlier", f"op:ms:p:{max(0, offset - RUNTIME_SHOWN)}")
            )
        if offset + RUNTIME_SHOWN < len(added):
            pages.append(_button("Later", f"op:ms:p:{offset + RUNTIME_SHOWN}"))
        if pages:
            rows.append(pages)
        rows += [[_button("Add", "op:ms:add")], BACK]
        return "\n".join(lines), InlineKeyboardMarkup(rows)

    def announcements(self) -> tuple[str, InlineKeyboardMarkup]:
        items = self.control.announcements(10)
        if not items:
            return (
                "Announcements\nNo registrar emails recorded yet.",
                InlineKeyboardMarkup([BACK]),
            )
        lines = ["Announcements"]
        for item in items:
            milestones = self.control.milestones(announcement_id=item.id)
            if not milestones:
                state = "no milestone"
            elif any(milestone.active for milestone in milestones):
                state = "milestone added"
            else:
                state = "milestone cancelled"
            effective = (
                ", ".join(self._time(time) for time in item.effective_times)
                or "no time"
            )
            count = len(item.sections)
            lines.append(
                f"{LABELS.get(item.kind, item.kind)}: from {effective}, "
                f"{count} {'section' if count == 1 else 'sections'}, {state}"
            )
        return "\n".join(lines), InlineKeyboardMarkup([BACK])

    async def actions(self) -> tuple[str, InlineKeyboardMarkup]:
        lines = ["Actions"]
        found = await asyncio.to_thread(self._status_age)
        if found is None or found[0] > STALE_AFTER:
            lines.append("The scheduler is stopped. Requests expire after 10 minutes.")
        queued = await asyncio.to_thread(self.control.open_requests)
        now = self.clock()
        for request in queued:
            state = "running" if request.started_at else "queued"
            lines.append(
                f"{ACTIONS[request.action][0]}: {state}, asked {ago(now - request.requested_at)} ago"
            )
        rows = [
            [_button(button, f"op:act:{action}")]
            for action, (button, _, _) in ACTIONS.items()
        ]
        return "\n".join(lines), InlineKeyboardMarkup([*rows, BACK])

    def previews(self) -> tuple[str, InlineKeyboardMarkup]:
        return (
            (
                "Previews\nA simulated change doesn't change seats or send a real "
                "notification. /test rich <channel ID> also posts the samples to a "
                "private channel."
            ),
            InlineKeyboardMarkup(
                [
                    [_button("Simulate watched change", "test:simulate")],
                    [_button("Rich message samples", "op:prev:samples")],
                    [_button("Edit probes", "op:prev:edits")],
                    BACK,
                ]
            ),
        )

    # Milestone changes

    async def _add(
        self, text: str
    ) -> tuple[str, InlineKeyboardMarkup | None, bool] | Note:
        """Reply text, buttons, and whether the Add is finished; or a pasted note."""
        now = self.clock()
        found = _ADD_TIME.match(text)
        if found is None and _LOOKS_LIKE_TIME.match(text):
            return f"Send the time as {ADD_FORMAT}.", None, False
        if found is not None:
            try:
                at = dt.datetime.fromisoformat(f"{found[1]}T{found[2]:0>5}")
            except ValueError:
                return f"That date doesn't exist. Send {ADD_FORMAT}.", None, False
            at = at.replace(tzinfo=self.tz)
            if len(found[3]) > LABEL_LIMIT:
                return (
                    f"Keep the label to {LABEL_LIMIT} characters. Send {ADD_FORMAT}.",
                    None,
                    False,
                )
            if not in_window(at, now):
                return (
                    (
                        "Send a time from 1 hour ago to 120 days ahead, as "
                        f"{ADD_FORMAT}."
                    ),
                    None,
                    False,
                )
            await asyncio.to_thread(self.control.add_milestone, at, found[3], "manual")
            return (
                f"Hidden milestone added for {self._time(at)}: {found[3]}.",
                InlineKeyboardMarkup([[_button("Milestones", "op:ms")]]),
                True,
            )
        subject, _, body = text.strip().partition("\n")
        if kind_of(subject, body) == "other":
            # No subject line: read it all as the body (a postponement, say).
            subject, body = "", text.strip()
        if kind_of(subject, body) == "other":
            return (
                (
                    f"That isn't a registrar announcement. Send {ADD_FORMAT}, or paste "
                    "a registrar email with its subject on the first line."
                ),
                None,
                False,
            )
        parsed = parse(subject, body, now, self.tz)
        if not milestone_times(parsed, now):
            return (
                (
                    "That email has no time from 1 hour ago to 120 days ahead, so "
                    f"no milestone was added. Send {ADD_FORMAT}."
                ),
                None,
                False,
            )
        message_id = "pasted:" + hashlib.sha256(text.strip().encode()).hexdigest()[:16]
        note = await asyncio.to_thread(
            intake,
            self.control,
            message_id=message_id,
            subject=subject,
            body=body,
            received_at=now,
            now=now,
            tz=self.tz,
            source="manual",
            note_sent=True,  # the reply below
        )
        if note is None:
            return "That email is already recorded.", None, True
        return note

    async def _toggle_announcement(
        self, announcement_id: int, cancel: bool
    ) -> tuple[str, InlineKeyboardMarkup]:
        await asyncio.to_thread(
            self.control.set_announcement_cancelled, announcement_id, cancel
        )
        if cancel:
            return "Milestone cancelled.", InlineKeyboardMarkup(
                [[_button("Restore", f"op:an:restore:{announcement_id}")]]
            )
        return "Milestone restored: checks speed up around it.", InlineKeyboardMarkup(
            [[_button("Cancel milestone", f"op:an:cancel:{announcement_id}")]]
        )

    @staticmethod
    def note_markup(note: Note) -> InlineKeyboardMarkup | None:
        if not note.cancellable:
            return None
        return InlineKeyboardMarkup(
            [[_button("Cancel milestone", f"op:an:cancel:{note.announcement_id}")]]
        )

    # Messages the operator didn't ask for

    async def send(self, bot, text: str, markup: InlineKeyboardMarkup | None = None):
        if self.test_user_id is None:
            return
        await bot.send_message(
            chat_id=self.test_user_id, text=text, reply_markup=markup
        )

    async def notify(self, bot) -> None:
        """Send each unsent announcement note and request result once.

        Telegram refusing one message (BadRequest) drops it; any other error
        stops that kind until the next round. Without an operator, nothing is
        marked sent.
        """
        if self.test_user_id is None:
            return
        for announcement_id, text, cancellable in await asyncio.to_thread(
            self.control.unsent_notes
        ):
            note = Note(text, announcement_id, cancellable)
            if not await self._deliver(bot, note.text, self.note_markup(note)):
                break
            await asyncio.to_thread(self.control.mark_note_sent, announcement_id)
        for request in await asyncio.to_thread(self.control.unnotified_requests):
            if not await self._deliver(bot, request_result(request)):
                break
            await asyncio.to_thread(self.control.mark_notified, request.id)

    async def _deliver(
        self, bot, text: str, markup: InlineKeyboardMarkup | None = None
    ) -> bool:
        """False when the message should be sent again later."""
        try:
            await self.send(bot, text, markup)
        except BadRequest:
            logger.warning("Telegram refused an operator message; dropped it")
        except TelegramError:
            logger.warning("Operator message not sent; retrying later")
            return False
        return True

    def _time(self, at: dt.datetime) -> str:
        return short_time(at.astimezone(self.tz))


def _action(name: str) -> Action:
    if name == "poll" or name == "site" or name == "priorities":
        return name
    raise ValueError(name)


def request_result(request: Request) -> str:
    button, done, failed = ACTIONS[request.action]
    if request.outcome == "expired":
        return f"{button} expired: the scheduler didn't start it within 10 minutes."
    if request.outcome != "ok":
        return f"{failed} See Logs."
    start = request.started_at or request.requested_at
    took = ago((request.finished_at or start) - start)
    return f"{done} in {took}."
