"""Webhook and Mini App runtime for the Telegram subscription bot."""

import asyncio
import hmac
import logging
import re
import sqlite3
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic
from typing import Any, Protocol
from urllib.parse import urlsplit
from weakref import WeakValueDictionary

import uvicorn
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route
from telegram import (
    BotCommand,
    BotCommandScopeChat,
    MenuButtonDefault,
    MenuButtonWebApp,
    Update,
    WebAppInfo,
)
from telegram.constants import ChatAction
from telegram.error import BadRequest, Forbidden, TelegramError
from telegram.ext import Application, BaseUpdateProcessor, ChatMemberHandler

from ..cli.utils import find_active_semester
from ..config import Settings, get_settings, get_timezone
from ..control.gmail import GmailPoller
from ..control.logs import ControlLogHandler
from ..control.store import ControlStore
from ..data.database_manager import DatabaseManager
from ..website.config import get_configured_semesters, semester_to_slug
from .catalog import SubscriptionCatalog
from .confirmations import WatchConfirmations
from .dispatcher import SubscriptionDispatcher
from .forecasts import SubscriptionForecasts
from .formatting import BotLinks
from .interactions import SubscriptionInteractions
from .live_list import LiveLists
from .miniapp import MiniAppApi
from .models import BotDiagnostics
from .operator import OperatorMenu
from .previews import preview_route
from .publication import ReportPublication
from .reader_slots import semester_slot_note
from .site_connect import SiteConnect, TelegramLogin
from .store import SubscriptionStore

logger = logging.getLogger(__name__)

BOT_COMMANDS = [
    BotCommand("start", "Open SeatWatch"),
    BotCommand("watch", "Watch a course or section"),
    BotCommand("watches", "Manage your watches"),
    BotCommand("profile", "Set your registration profile"),
    BotCommand("help", "Get help"),
]
BOT_DIAGNOSTICS_COMMAND = BotCommand("test", "Open the operator menu")
OPERATOR_NOTES_SECONDS = 5.0
BOT_ALLOWED_UPDATES = [Update.MESSAGE, Update.CALLBACK_QUERY, Update.MY_CHAT_MEMBER]
MAX_CONCURRENT_UPDATES = 8
MAX_QUEUED_UPDATES = 1024
SLOW_UPDATE_SECONDS = 3.0
ACTIVE_SEMESTER_TTL_SECONDS = 30.0
IDLE_POLL_MIN_SECONDS = 1.0
IDLE_POLL_MAX_SECONDS = 30.0


class IdleBackoff:
    """Exponential idle delay, reset whenever work is found.

    Batches are activated by the poller process, so the bot cannot be woken by
    an in-process event; a capped backoff bounds both idle cost and latency.
    """

    def __init__(
        self,
        minimum: float = IDLE_POLL_MIN_SECONDS,
        maximum: float = IDLE_POLL_MAX_SECONDS,
    ) -> None:
        self.minimum = minimum
        self.maximum = maximum
        self._delay = minimum

    def reset(self) -> None:
        self._delay = self.minimum

    def next_delay(self) -> float:
        delay = self._delay
        self._delay = min(self.maximum, self._delay * 2)
        return delay


MENU_BUTTON_TEXT = "Open app"


SECRET_TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,256}")  # Telegram's alphabet


@dataclass(frozen=True)
class WebhookConfig:
    """Where Telegram reaches the bot, and how its requests are authenticated."""

    public_url: str
    secret_token: str
    listen: str = "127.0.0.1"
    port: int = 8443

    @property
    def url_path(self) -> str:
        return urlsplit(self.public_url).path.lstrip("/")

    @classmethod
    def from_settings(cls, settings: Settings) -> "WebhookConfig":
        """Read the webhook settings, failing fast on anything unsafe or missing.

        The secret token is mandatory: it is the only proof that a request to the
        public tunnel hostname really comes from Telegram.
        """
        secret = settings.telegram_webhook_secret
        secret_token = secret.get_secret_value().strip() if secret else ""
        if not secret_token:
            raise ValueError("TELEGRAM_WEBHOOK_SECRET is required for the bot webhook")
        if SECRET_TOKEN_PATTERN.fullmatch(secret_token) is None:
            raise ValueError(
                "TELEGRAM_WEBHOOK_SECRET must be 1-256 characters of A-Z, a-z, "
                "0-9, underscore, or hyphen"
            )
        public_url = (settings.telegram_webhook_url or "").strip()
        parts = urlsplit(public_url)
        if parts.scheme != "https" or not parts.hostname or parts.query:
            raise ValueError("TELEGRAM_WEBHOOK_URL must be a public https URL")
        return cls(
            public_url=public_url,
            secret_token=secret_token,
            listen=settings.telegram_bot.webhook_listen,
            port=settings.telegram_bot.webhook_port,
        )


def create_web_app(
    application: Application,
    webhook: WebhookConfig,
    *,
    miniapp: MiniAppApi | None = None,
    connect: SiteConnect | None = None,
    site_origin: str = "",
) -> Starlette:
    """Build the ASGI app: the Telegram webhook, link images and optional Mini App routes.

    Follows python-telegram-bot's custom webhook pattern: verify the secret header,
    then hand the update to the application's own queue.
    """
    expected = webhook.secret_token.encode()

    async def telegram(request: Request) -> Response:
        received = request.headers.get("x-telegram-bot-api-secret-token", "")
        if not hmac.compare_digest(received.encode(), expected):
            return Response(status_code=403)
        try:
            update = Update.de_json(await request.json(), application.bot)
        except (ValueError, TypeError):
            return Response(status_code=400)
        if update is None:
            return Response(status_code=400)
        await application.update_queue.put(update)
        return Response()

    routes = [Route(f"/{webhook.url_path}", telegram, methods=["POST"])]
    routes.append(
        preview_route(Path(get_settings().directories.data_storage) / "previews")
    )
    middleware = []
    if miniapp is not None:
        routes.extend(miniapp.routes())
        if connect is not None:
            routes.extend(connect.routes())
        middleware.append(
            Middleware(
                CORSMiddleware,
                allow_origins=[site_origin],
                allow_methods=["GET", "POST", "PUT", "DELETE"],
                allow_headers=["Authorization", "Content-Type"],
                allow_credentials=True,
                max_age=600,
            )
        )
    return Starlette(routes=routes, middleware=middleware)


class OperationalStatsStore(Protocol):
    def operational_stats(self) -> dict[str, int]: ...


class BotRuntimeDiagnostics:
    """Keep a small, identifier-free operational view for developer test mode."""

    def __init__(
        self,
        store: OperationalStatsStore,
        *,
        clock: Callable[[], float] = monotonic,
    ) -> None:
        self._store = store
        self._clock = clock
        self._started_at = clock()

    async def snapshot(self) -> BotDiagnostics:
        stats = await asyncio.to_thread(self._store.operational_stats)
        elapsed = max(0, int(self._clock() - self._started_at))
        hours, remainder = divmod(elapsed, 3600)
        minutes, seconds = divmod(remainder, 60)
        uptime = f"{hours}h {minutes}m" if hours else f"{minutes}m {seconds}s"
        return BotDiagnostics(
            uptime=uptime,
            users=stats["users"],
            active_users=stats["active_users"],
            pending_deliveries=stats["pending_deliveries"],
        )


class LatencyTrackingUpdateProcessor(BaseUpdateProcessor):
    """Process different chats concurrently while preserving per-chat order."""

    def __init__(
        self,
        max_concurrent_updates: int,
        *,
        slow_update_seconds: float,
    ) -> None:
        super().__init__(max(MAX_QUEUED_UPDATES, max_concurrent_updates))
        self.slow_update_seconds = slow_update_seconds
        self._active_updates = asyncio.Semaphore(max_concurrent_updates)
        self._chat_locks: WeakValueDictionary[int, asyncio.Lock] = WeakValueDictionary()

    async def do_process_update(
        self,
        update: object,
        coroutine: Awaitable[Any],
    ) -> None:
        started = monotonic()
        handler_started: float | None = None
        chat = getattr(update, "effective_chat", None)
        chat_id = getattr(chat, "id", None)
        try:
            if chat_id is None:
                async with self._active_updates:
                    handler_started = monotonic()
                    await coroutine
            else:
                lock = self._chat_locks.get(chat_id)
                if lock is None:
                    lock = asyncio.Lock()
                    self._chat_locks[chat_id] = lock
                async with lock:
                    async with self._active_updates:
                        handler_started = monotonic()
                        await coroutine
        finally:
            finished = monotonic()
            elapsed = finished - started
            queue_wait = (
                handler_started - started if handler_started is not None else elapsed
            )
            handler_duration = (
                finished - handler_started if handler_started is not None else 0.0
            )
            update_type = self._update_type(update)
            log = logger.warning if elapsed >= self.slow_update_seconds else logger.info
            log(
                "Telegram update processed type=%s queue_wait_ms=%.0f "
                "handler_duration_ms=%.0f duration_ms=%.0f slow=%s",
                update_type,
                queue_wait * 1000,
                handler_duration * 1000,
                elapsed * 1000,
                elapsed >= self.slow_update_seconds,
            )

    async def initialize(self) -> None:
        pass

    async def shutdown(self) -> None:
        pass

    @staticmethod
    def _update_type(update: object) -> str:
        if getattr(update, "callback_query", None) is not None:
            return "callback_query"
        if getattr(update, "message", None) is not None:
            return "message"
        if getattr(update, "my_chat_member", None) is not None:
            return "my_chat_member"
        return "other"


def launch_url(settings: Settings) -> str:
    """Return the page Telegram opens: the active semester's dashboard.

    The site root is a meta-refresh redirect that would drop Telegram's launch
    parameters, so the Mini App opens the semester page directly.
    """
    semester = find_active_semester()
    base = settings.website.base_url
    return f"{base}/semesters/{semester_to_slug(semester)}/" if semester else base


def bot_commands() -> list[BotCommand]:
    """Return the command menu visible to ordinary users."""
    return list(BOT_COMMANDS)


class SubscriptionBotRuntime:
    """Own the Telegram webhook, command handlers, recovery, and delivery dispatch."""

    def __init__(self) -> None:
        settings = get_settings()
        if settings.telegram_bot_token is None:
            raise ValueError("TELEGRAM_BOT_TOKEN is required for the subscription bot")
        token = settings.telegram_bot_token.get_secret_value()
        self.settings = settings
        self.webhook = WebhookConfig.from_settings(settings)
        self.test_user_id = settings.telegram_bot_test_user_id
        self.app_url = (
            launch_url(settings) if settings.website.miniapp_api_url else None
        )
        self.store = SubscriptionStore(settings.directories.telegram_bot_state)
        self.diagnostics = BotRuntimeDiagnostics(self.store)
        self.control = ControlStore.from_settings(settings)
        self._catalog_lock = asyncio.Lock()
        self._clock: Callable[[], float] = monotonic
        self._semester_cache: tuple[float, str | None] | None = None
        self._catalogs: dict[str, tuple[int, SubscriptionCatalog]] = {}
        forecasts = SubscriptionForecasts(
            Path(settings.directories.data_storage),
            get_configured_semesters(),
            self._latest_catalog,
        )
        update_processor = LatencyTrackingUpdateProcessor(
            MAX_CONCURRENT_UPDATES,
            slow_update_seconds=SLOW_UPDATE_SECONDS,
        )
        self.application = (
            Application.builder()
            .token(token)
            .concurrent_updates(update_processor)
            .build()
        )
        site = urlsplit(settings.website.base_url)
        self.site_origin = f"{site.scheme}://{site.netloc}"
        interactions = SubscriptionInteractions(
            self.store,
            forecasts,
            test_user_id=self.test_user_id,
            app_url=self.app_url,
            site_url=settings.website.base_url,
            reporting_channel=(
                settings.telegram_chat_id.get_secret_value()
                if self.test_user_id is not None and settings.telegram_chat_id
                else None
            ),
        )
        miniapp = (
            MiniAppApi(
                self.store,
                forecasts,
                token,
                self.site_origin,
                confirm_watch=WatchConfirmations(
                    self.store,
                    self.application.bot,
                    interactions.course_message,
                ).add,
            )
            if self.app_url
            else None
        )
        connect = None
        if (
            self.app_url
            and miniapp
            and settings.telegram_connect_url
            and settings.telegram_login_secret
        ):
            connect = SiteConnect(
                miniapp,
                TelegramLogin(
                    # Telegram uses the bot's id as the client id.
                    client_id=token.partition(":")[0],
                    client_secret=settings.telegram_login_secret.get_secret_value(),
                    redirect_uri=f"{settings.telegram_connect_url}/callback",
                ),
                can_message=self._can_message,
                home_path=urlsplit(self.app_url).path or "/",
            )
        self.web_app = create_web_app(
            self.application,
            self.webhook,
            miniapp=miniapp,
            connect=connect,
            site_origin=self.site_origin,
        )
        self.operator = OperatorMenu(
            self.control,
            settings=settings,
            tz=get_timezone(settings),
            test_user_id=self.test_user_id,
            forecasts=forecasts,
            diagnostics=self.diagnostics.snapshot,
            rich_test=interactions.rich_test,
        )
        self.gmail = GmailPoller.from_settings(
            settings,
            self.control,
            send_alert=lambda text: self.operator.send(self.application.bot, text),
            enrolled=self._enrolled_sections,
        )
        if self.gmail is not None:
            self.operator.email_status = self.gmail.status_text
        # The operator's handlers go first: its ^op: buttons before the generic one.
        self.operator.register(self.application)
        interactions.register(self.application)
        self.application.add_handler(
            ChatMemberHandler(self._chat_member, ChatMemberHandler.MY_CHAT_MEMBER)
        )

    async def run(self) -> None:
        """Serve webhook and Mini App requests until cancelled, then stop cleanly."""
        initialized = False
        started = False
        server: uvicorn.Server | None = None
        serve_task: asyncio.Task | None = None
        delivery_task: asyncio.Task | None = None
        results_task: asyncio.Task | None = None
        gmail_task: asyncio.Task | None = None
        app_logger = logging.getLogger("seatwatch")
        control = getattr(self, "control", None)
        log_handler = ControlLogHandler(control, "bot") if control else None
        if log_handler is not None:
            app_logger.addHandler(log_handler)
        try:
            await self.application.initialize()
            initialized = True
            await self._configure_commands()
            await self._configure_menu_button()
            await self.application.start()
            started = True
            server = uvicorn.Server(
                uvicorn.Config(
                    self.web_app,
                    host=self.webhook.listen,
                    port=self.webhook.port,
                    log_config=None,
                    access_log=False,
                )
            )
            serve_task = asyncio.create_task(server.serve())
            while not server.started:
                if serve_task.done():
                    serve_task.result()
                    raise RuntimeError("The bot web server stopped during startup")
                await asyncio.sleep(0.05)
            # Telegram only learns the URL once the listener accepts requests.
            await self.application.bot.set_webhook(
                self.webhook.public_url,
                secret_token=self.webhook.secret_token,
                allowed_updates=BOT_ALLOWED_UPDATES,
            )
            logger.info("Telegram webhook listening on port %d", self.webhook.port)
            delivery_task = asyncio.create_task(self._delivery_loop())
            tasks = {serve_task, delivery_task}
            if getattr(self, "operator", None) is not None:
                results_task = asyncio.create_task(self._operator_notes_loop())
                tasks.add(results_task)
            if getattr(self, "gmail", None) is not None:
                gmail_task = asyncio.create_task(self.gmail.run())
                tasks.add(gmail_task)
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            if server is not None:
                server.should_exit = True
            for task in (delivery_task, results_task, gmail_task):
                if task is not None:
                    task.cancel()
            await asyncio.gather(
                *(
                    task
                    for task in (serve_task, delivery_task, results_task, gmail_task)
                    if task is not None
                ),
                return_exceptions=True,
            )
            if started:
                await self.application.stop()
            if initialized:
                await self.application.shutdown()
            if log_handler is not None:
                app_logger.removeHandler(log_handler)

    async def _configure_commands(self) -> None:
        await self.application.bot.set_my_commands(bot_commands())
        if self.test_user_id is not None:
            await self.application.bot.set_my_commands(
                [*bot_commands(), BOT_DIAGNOSTICS_COMMAND],
                scope=BotCommandScopeChat(self.test_user_id),
            )
            logger.info("Telegram developer diagnostics access is enabled")

    async def _configure_menu_button(self) -> None:
        """Point the chat menu button at the Mini App, or restore Telegram's default."""
        button = (
            MenuButtonWebApp(MENU_BUTTON_TEXT, WebAppInfo(url=self.app_url))
            if self.app_url
            else MenuButtonDefault()
        )
        await self.application.bot.set_chat_menu_button(menu_button=button)

    async def _latest_catalog(
        self, semester: str | None = None
    ) -> SubscriptionCatalog | None:
        async with self._catalog_lock:
            semester = semester or await self._active_semester()
            if not semester:
                return None
            try:
                snapshot_id = await asyncio.to_thread(
                    self._latest_snapshot_id, semester
                )
            except sqlite3.DatabaseError:
                logger.warning("Enrollment catalog unavailable for %s", semester)
                return None
            if not snapshot_id:
                return None
            cached = self._catalogs.get(semester)
            if cached and cached[0] == snapshot_id:
                return cached[1]
            snapshot = await asyncio.to_thread(
                self._load_snapshot, semester, snapshot_id
            )
            if snapshot is None:
                return None
            catalog = SubscriptionCatalog(snapshot)
            self._catalogs[semester] = (snapshot_id, catalog)
            return catalog

    async def _active_semester(self) -> str | None:
        """Find the active semester, scanning databases at most once per TTL."""
        now = self._clock()
        cached = self._semester_cache
        if cached is not None and now - cached[0] < ACTIVE_SEMESTER_TTL_SECONDS:
            return cached[1]
        semester = await asyncio.to_thread(find_active_semester)
        self._semester_cache = (now, semester)
        return semester

    @staticmethod
    def _latest_snapshot_id(semester: str) -> int | None:
        database = DatabaseManager.create_read_only_for_semester(semester)
        return database.get_latest_snapshot_id()

    @staticmethod
    def _load_snapshot(semester: str, snapshot_id: int):
        database = DatabaseManager.create_read_only_for_semester(semester)
        return database.get_snapshot_data(snapshot_id)

    def _enrolled_sections(self) -> dict[str, dict[str, int]]:
        """Capacities in the active term by course code, one entry per cross-listed code."""
        semester = find_active_semester()
        snapshot_id = self._latest_snapshot_id(semester) if semester else None
        if semester is None or snapshot_id is None:
            return {}
        sections: dict[str, dict[str, int]] = {}
        for code, course in self._load_snapshot(semester, snapshot_id).courses.items():
            for part in code.split("/"):
                sections.setdefault(part.strip(), {}).update(
                    (name, section.capacity)
                    for name, section in course.sections.items()
                )
        return sections

    async def _delivery_loop(self) -> None:
        bot_config = self.settings.telegram_bot
        dispatcher = SubscriptionDispatcher(
            self.store,
            None,
            self.application.bot,
            links=BotLinks(self.settings.website.base_url, self.app_url),
            reader_for_semester=DatabaseManager.create_read_only_for_semester,
            slot_note=lambda semester, profile: semester_slot_note(
                self.settings, semester, profile, datetime.now(UTC)
            ),
            retry_base_seconds=bot_config.retry_base_seconds,
            retry_max_seconds=bot_config.retry_max_seconds,
            per_chat_interval=bot_config.per_chat_interval_seconds,
            global_interval=1 / bot_config.global_rate_per_second,
        )
        lists = LiveLists(
            self.store,
            self.application.bot,
            self._latest_catalog,
            dispatcher.links,
            dispatcher,
        )
        cleanup_interval = bot_config.cleanup_interval_seconds
        recovery_interval = 60
        next_cleanup = 0.0
        next_recovery = 0.0
        loop = asyncio.get_running_loop()
        backoff = IdleBackoff()
        while True:
            if loop.time() >= next_recovery:
                await asyncio.to_thread(self._recover_pending_batches)
                next_recovery = loop.time() + recovery_interval
            if loop.time() >= next_cleanup:
                await asyncio.to_thread(
                    self.store.cleanup,
                    completed_batch_days=bot_config.completed_batch_days,
                    inactive_user_days=bot_config.inactive_user_days,
                )
                next_cleanup = loop.time() + cleanup_interval
            if (
                await dispatcher.dispatch_one()
                or await dispatcher.dispatch_update()
                or await lists.refresh_one()
            ):
                backoff.reset()
            else:
                await asyncio.sleep(backoff.next_delay())

    async def _operator_notes_loop(self) -> None:
        """Send the operator announcement notes and request results."""
        while True:
            try:
                await self.operator.notify(self.application.bot)
            except Exception:
                logger.warning("Operator notes unavailable", exc_info=True)
            await asyncio.sleep(OPERATOR_NOTES_SECONDS)

    def _recover_pending_batches(self) -> None:
        semesters = {batch.semester for batch in self.store.list_pending_batches()}
        for semester in semesters:
            try:
                database = DatabaseManager.create_read_only_for_semester(semester)
                ReportPublication(self.store, database).recover(semester=semester)
            except sqlite3.OperationalError as error:
                if "locked" not in str(error).lower():
                    raise
                logger.warning(
                    "Enrollment database is busy; pending batch recovery deferred"
                )

    async def _chat_member(self, update: Update, _context) -> None:
        change = update.my_chat_member
        if change is None or update.effective_chat is None:
            return
        if change.new_chat_member.status in {"kicked", "left"}:
            await asyncio.to_thread(
                self.store.deactivate_user, update.effective_chat.id
            )
        else:
            await asyncio.to_thread(self.store.activate_user, update.effective_chat.id)

    async def _can_message(self, user_id: int) -> bool | None:
        """Whether Telegram lets the bot write to a user; None if it can't be told."""
        try:
            await self.application.bot.send_chat_action(user_id, ChatAction.TYPING)
        except (Forbidden, BadRequest):
            return False
        except TelegramError:
            return None
        return True
