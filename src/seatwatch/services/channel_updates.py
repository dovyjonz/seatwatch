"""Announce priority, forecast, professor, date and email news in the channel.

``data/announced/<semester-slug>/<topic>.json`` holds the state readers were last told
about. A post is sent when the current state differs, and the file is replaced only
after the send, so a failed post is retried and a restart announces nothing twice.
A topic seen for the first time is recorded without a post, except a live forecast,
which is compared with the forecast it updates.

Each user whose watches a post concerns gets a copy cut down to those watches,
through the bot store's queue.
"""

import asyncio
import hashlib
import json
import logging
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import cache
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from ..config import Semester, Settings, get_timezone
from ..control.store import Announcement, ControlStore
from ..data.database_manager import DatabaseManager
from ..forecast import SLOTS
from ..forecast.live import configured_slots, registration_slots
from ..forecast.read import (
    apply_live_forecast,
    forecast_path,
    live_forecast_path,
    load_forecast,
    load_live_forecast,
    priority_directory,
)
from ..models import EnrollmentSnapshot
from ..priorities.download import in_registration_window, load_latest
from ..reporting.channel_post import ChannelPost, CourseLink
from ..reporting.telegram_reporter import TelegramReporter
from ..reporting.update_posts import (
    forecast_chances,
    render_dates_post,
    render_email_post,
    render_forecast_post,
    render_priority_post,
    render_professors_post,
    section_professors,
)
from ..subscriptions.models import BotProfile, PersonalCopy, SubscriptionTarget
from ..subscriptions.reader_slots import ReaderSlots, SlotNote
from ..subscriptions.store import SubscriptionStore
from ..website.config import semester_to_slug

logger = logging.getLogger(__name__)

# Older emails come from a mailbox backfill.
EMAIL_MAX_AGE = timedelta(days=1)
# No other post shows these.
UNTRACKED_KINDS = frozenset(
    {"postponed", "notice", "key_dates", "classroom", "schedule"}
)

Render = Callable[[CourseLink | None], ChannelPost | None]
NoteFor = Callable[[BotProfile | None], SlotNote | None]
Personal = Callable[[list[SubscriptionTarget], BotProfile | None], ChannelPost | None]


@dataclass(frozen=True)
class Update:
    """A changed topic: the state to record, and its post if one is due."""

    topic: str
    state: dict[str, Any]
    render: Render | None = None
    # The same post cut down to one reader's watches, or None if none is concerned.
    personal: Personal | None = None


def _read(path: Path) -> dict[str, Any] | None:
    try:
        return json.loads(path.read_bytes())
    except FileNotFoundError:
        return None


def _write(path: Path, state: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
    pending.replace(path)


def _priority_update(
    root: Path,
    semester: str,
    old: dict[str, Any] | None,
    settings: Settings,
    now: datetime,
) -> Update | None:
    document = load_latest(priority_directory(root, semester_to_slug(semester)))
    if document is None:
        return None
    state = {"courses": document["courses"]}
    if state == old:
        return None
    if old is None:
        return Update("priorities", state)
    slots = registration_slots(semester, settings)

    def slot_text(
        profile: BotProfile,
    ) -> Callable[[Mapping[str, Any], str], str | None]:
        return lambda listed, code: ReaderSlots(profile, listed, slots, now).text(code)

    return Update(
        "priorities",
        state,
        lambda link: render_priority_post(
            old["courses"],
            document["courses"],
            programs=document["programs"],
            semester=semester,
            found_at=document["fetchedAt"],
            course_link=link,
        ),
        lambda targets, profile: render_priority_post(
            old["courses"],
            document["courses"],
            programs=document["programs"],
            semester=semester,
            found_at=document["fetchedAt"],
            targets=targets,
            reader_slot=slot_text(profile)
            if profile and profile.school and profile.major
            else None,
        ),
    )


def _profile_hint(profile: BotProfile | None) -> str:
    if profile is None:
        return "Set /profile to get only your slot."
    if not (profile.school and profile.major):
        return "Set your program in /profile to get only your slot."
    return ""


def _forecast_update(
    root: Path,
    semester: str,
    old: dict[str, Any] | None,
    settings: Settings,
    now: datetime,
    snapshot: EnrollmentSnapshot,
) -> Update | None:
    slug = semester_to_slug(semester)
    try:
        forecast = load_forecast(forecast_path(root, slug), semester)
    except FileNotFoundError:
        return None
    frozen = forecast_chances(forecast)
    live = load_live_forecast(live_forecast_path(root, slug), semester)
    forecast = apply_live_forecast(forecast, live)
    state = {
        "builtAt": forecast["builtAt"],
        "asOf": forecast.get("asOf"),
        "chances": forecast_chances(forecast),
    }
    if old is None:
        if state["asOf"] is None:
            return Update("forecast", state)
        before = frozen
    elif (old["builtAt"], old["asOf"]) == (state["builtAt"], state["asOf"]):
        return None
    else:
        before = old["chances"]
    slots = configured_slots(semester, settings)
    document = load_latest(priority_directory(root, slug))
    rules = document["courses"] if document else {}
    upcoming = [slot for slot in SLOTS if slot in slots and slots[slot] > now]

    return Update(
        "forecast",
        state,
        lambda link: render_forecast_post(
            before, forecast, upcoming=upcoming, current=snapshot, course_link=link
        ),
        lambda targets, profile: render_forecast_post(
            before,
            forecast,
            upcoming=upcoming,
            current=snapshot,
            targets=targets,
            reader_slots=ReaderSlots(
                profile, rules, registration_slots(semester, settings), now
            ).next_openings
            if profile
            else None,
            hint=_profile_hint(profile),
        ),
    )


def _professors_update(
    old: dict[str, Any] | None, snapshot: EnrollmentSnapshot, note: NoteFor
) -> Update | None:
    state = section_professors(snapshot)
    if state == old:
        return None
    if old is None:
        return Update("professors", state)
    return Update(
        "professors",
        state,
        lambda link: render_professors_post(old, snapshot, link),
        lambda targets, profile: render_professors_post(
            old, snapshot, targets=targets, slot_note=note(profile)
        ),
    )


def _is_slot(name: str) -> bool:
    return re.match(r"P\d", name) is not None


def _slot_times(dates: Mapping[str, str]) -> dict[str, datetime]:
    """The slots among announced dates, in time order."""
    slots = {
        name: datetime.fromisoformat(when)
        for name, when in dates.items()
        if _is_slot(name)
    }
    return dict(sorted(slots.items(), key=lambda item: item[1]))


def _dates_update(
    semester: str,
    config: Semester,
    old: dict[str, Any] | None,
    settings: Settings,
    now: datetime,
) -> Update | None:
    timezone = get_timezone(settings)

    def aware(text: str) -> str:
        value = datetime.fromisoformat(text)
        return (value if value.tzinfo else value.replace(tzinfo=timezone)).isoformat()

    dates = {
        f"P{number}" if label == "ALL" else f"P{number} {label}": aware(when)
        for number, group in config.priorities.items()
        for when, label in group
        if not label.startswith("_")  # hidden: speeds up polling only
    } | {
        label: aware(when)
        for when, label in config.deadlines
        if not label.startswith("_")
    }
    if dates == old:
        return None
    if old is None:
        return Update("dates", dates)

    def concerns(profile: BotProfile, name: str) -> bool:
        """Whether a date affects the reader, in the old schedule or the new one."""
        if not _is_slot(name):
            return True
        return any(
            ReaderSlots(profile, {}, _slot_times(times), now).concerns_date(name)
            for times in (old, dates)
        )

    return Update(
        "dates",
        dates,
        lambda _link: render_dates_post(old, dates, semester=semester),
        lambda _targets, profile: render_dates_post(
            old,
            dates,
            semester=semester,
            concerns=(lambda name: concerns(profile, name)) if profile else None,
        ),
    )


def _personal_copies(
    personal: Personal,
    watchers: dict[int, list[SubscriptionTarget]],
    profile_of: Callable[[int], BotProfile | None],
) -> list[PersonalCopy]:
    """Each concerned watcher's copy. Equal watches and profiles are rendered once."""
    render = cache(lambda targets, profile: personal(list(targets), profile))
    copies = []
    for user, targets in watchers.items():
        profile = profile_of(user)
        concerned = tuple(t for t in targets if render((t,), profile) is not None)
        if concerned and (post := render(concerned, profile)) is not None:
            copies.append(PersonalCopy(user, concerned, post.html, post.silent))
    return copies


@dataclass
class _Announcer:
    """Send one term's updates and record them, in an order that survives a crash.

    Copies are staged, the channel post is sent, the state is recorded, the copies
    are released. A failure before the record repeats the whole update; one after it
    only repeats the release, on the next run.
    """

    log: Path  # every post sent, one JSON object a line
    semester: str
    snapshot: EnrollmentSnapshot | None
    reporter: Callable[[], TelegramReporter]
    store: Callable[[], SubscriptionStore]
    posted: bool = False

    def _name(self, topic: str, state: dict[str, Any]) -> str:
        digest = hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()
        return f"{topic}/{self.semester}/{digest}"

    async def release(self, topic: str, state: dict[str, Any]) -> None:
        await asyncio.to_thread(
            lambda: self.store().release_updates(self._name(topic, state))
        )

    def _stage(self, update: Update, personal: Personal) -> None:
        store = self.store()
        try:
            copies = _personal_copies(
                personal, store.watchers(self.semester), store.get_profile
            )
        except Exception:
            logger.exception("Could not render private copies topic=%s", update.topic)
            copies = []  # the channel post still goes out
        store.stage_updates(self._name(update.topic, update.state), copies)

    def _log(self, topic: str, post: ChannelPost) -> None:
        """Keep the post. It is out already, so a failure here must not repeat it."""
        entry = {
            "at": datetime.now(UTC).isoformat(timespec="seconds"),
            "topic": topic,
            "silent": post.silent,
            "html": post.html,
        }
        try:
            self.log.parent.mkdir(parents=True, exist_ok=True)
            with self.log.open("a", encoding="utf-8") as file:
                file.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except OSError:
            logger.exception("Could not log a channel post topic=%s", topic)

    async def announce(self, update: Update, path: Path) -> None:
        post = None
        if update.render is not None:
            reporter = self.reporter()
            link = await reporter.course_link(self.snapshot) if self.snapshot else None
            post = await asyncio.to_thread(update.render, link)
            if post is not None:
                if update.personal is not None:
                    await asyncio.to_thread(self._stage, update, update.personal)
                await reporter.send_post(post)
                self.posted = True
                await asyncio.to_thread(self._log, update.topic, post)
        await asyncio.to_thread(_write, path, update.state)
        logger.info(
            "Recorded channel update topic=%s semester=%s posted=%s",
            update.topic,
            self.semester,
            post is not None,
        )
        if post is not None:
            await self.release(update.topic, update.state)


def _is_news(email: Announcement, now: datetime) -> bool:
    """Whether an email tells readers something the other posts will not.

    A change already in force shows up as a seat, professor or priority post, so
    those emails count only as a warning ahead of time. ``now`` is aware.
    """
    if now - email.received_at > EMAIL_MAX_AGE:
        return False
    return email.kind in UNTRACKED_KINDS or any(
        at > now for at in email.effective_times
    )


async def _announce_emails(
    control: ControlStore,
    path: Path,
    now: datetime,
    timezone: ZoneInfo,
    announcer: _Announcer,
    note: NoteFor,
) -> None:
    """Post new registrar emails to all students, oldest first. ``now`` is aware."""
    snapshot = announcer.snapshot
    told = await asyncio.to_thread(_read, path)
    if told is None:
        last = await asyncio.to_thread(control.last_announcement_id)
        await announcer.announce(Update("emails", {"last_id": last}), path)
        return
    await announcer.release("emails", told)
    for email in await asyncio.to_thread(control.announcements_after, told["last_id"]):
        update = Update("emails", {"last_id": email.id})
        if _is_news(email, now):
            update = Update(
                "emails",
                {"last_id": email.id},
                lambda link, e=email: render_email_post(
                    e, tz=timezone, current=snapshot, course_link=link
                ),
                lambda targets, profile, e=email: render_email_post(
                    e,
                    tz=timezone,
                    current=snapshot,
                    targets=targets,
                    slot_note=note(profile),
                ),
            )
        await announcer.announce(update, path)


def _note_for(root: Path, semester: str, settings: Settings, now: datetime) -> NoteFor:
    """Make each reader's slot note; the priority list is read once, when needed."""

    @cache
    def rules() -> dict[str, Any]:
        try:
            document = load_latest(priority_directory(root, semester_to_slug(semester)))
            return dict(document["courses"]) if document else {}
        except (OSError, ValueError, KeyError):  # the copies go out without a slot
            logger.warning("Could not read priorities semester=%s", semester)
            return {}

    def note(profile: BotProfile | None) -> SlotNote | None:
        if profile is None:
            return None
        slots = registration_slots(semester, settings)
        return ReaderSlots(profile, rules(), slots, now).note

    return note


def _latest_snapshot(semester: str) -> EnrollmentSnapshot | None:
    database = DatabaseManager(semester=semester)
    snapshot_id = database.get_latest_snapshot_id()
    return database.get_snapshot_data(snapshot_id) if snapshot_id else None


async def announce_updates(
    settings: Settings,
    now: datetime,
    *,
    control: ControlStore | None = None,
    make_reporter: Callable[[], TelegramReporter] = TelegramReporter,
    latest_snapshot: Callable[[str], EnrollmentSnapshot | None] = _latest_snapshot,
) -> bool:
    """Post every unannounced change of the terms in registration; whether any went out.

    ``now`` is registrar wall time. One failed topic doesn't stop the others.
    """
    if settings.notifications.dry_run:
        return False
    posted = False
    root = Path(settings.directories.data_storage)
    reporter = cache(make_reporter)
    emails_due = control is not None
    for semester, config in settings.semesters.items():
        if not in_registration_window(config, now):
            continue
        folder = root / "announced" / semester_to_slug(semester)
        snapshot = await asyncio.to_thread(latest_snapshot, semester)
        note = _note_for(root, semester, settings, now)
        announcer = _Announcer(
            folder / "posts.jsonl",
            semester,
            snapshot,
            reporter,
            lambda: SubscriptionStore(settings.directories.telegram_bot_state),
        )
        finders: dict[str, Callable[[dict[str, Any] | None], Update | None]] = {
            "dates": lambda old, s=semester, c=config: _dates_update(
                s, c, old, settings, now
            ),
            "priorities": lambda old, s=semester: _priority_update(
                root, s, old, settings, now
            ),
        }
        if snapshot is not None:
            finders["forecast"] = lambda old, s=semester, n=snapshot: _forecast_update(
                root, s, old, settings, now, n
            )
            finders["professors"] = lambda old, n=snapshot, t=note: _professors_update(
                old, n, t
            )
        for topic, find in finders.items():
            path = folder / f"{topic}.json"
            try:
                old = await asyncio.to_thread(_read, path)
                if old is not None:
                    await announcer.release(topic, old)
                update = await asyncio.to_thread(find, old)
                if update is not None:
                    await announcer.announce(update, path)
            except Exception:
                logger.exception(
                    "Channel update failed topic=%s semester=%s", topic, semester
                )
        if control is not None and emails_due:
            emails_due = False  # an email names no term: use the first in registration
            try:
                await _announce_emails(
                    control,
                    root / "announced" / "emails.json",
                    now.replace(tzinfo=get_timezone(settings)),
                    get_timezone(settings),
                    announcer,
                    note,
                )
            except Exception:
                logger.exception("Channel update failed topic=emails")
        posted |= announcer.posted
    return posted
