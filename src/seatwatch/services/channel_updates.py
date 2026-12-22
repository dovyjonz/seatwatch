"""Announce priority, forecast, professor and registration date changes in the channel.

``data/announced/<semester-slug>/<topic>.json`` holds the state readers were last told
about. A post is sent when the current state differs, and the file is replaced only
after the send, so a failed post is retried and a restart announces nothing twice.
A topic seen for the first time is recorded without a post, except a live forecast,
which is compared with the forecast it updates.
"""

import asyncio
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from ..config import Semester, Settings, get_timezone
from ..data.database_manager import DatabaseManager
from ..forecast import SLOTS
from ..forecast.live import configured_slots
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
    render_forecast_post,
    render_priority_post,
    render_professors_post,
    section_professors,
)
from ..website.config import semester_to_slug

logger = logging.getLogger(__name__)

Render = Callable[[CourseLink | None], ChannelPost | None]


@dataclass(frozen=True)
class Update:
    """A changed topic: the state to record, and its post if one is due."""

    topic: str
    state: dict[str, Any]
    render: Render | None = None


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
    root: Path, semester: str, old: dict[str, Any] | None
) -> Update | None:
    document = load_latest(priority_directory(root, semester_to_slug(semester)))
    if document is None:
        return None
    state = {"courses": document["courses"]}
    if state == old:
        return None
    if old is None:
        return Update("priorities", state)
    return Update(
        "priorities",
        state,
        lambda link: render_priority_post(
            old["courses"],
            document["courses"],
            semester=semester,
            found_at=document["fetchedAt"],
            course_link=link,
        ),
    )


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
    upcoming = [slot for slot in SLOTS if slot in slots and slots[slot] > now]

    return Update(
        "forecast",
        state,
        lambda link: render_forecast_post(
            before, forecast, upcoming=upcoming, current=snapshot, course_link=link
        ),
    )


def _professors_update(
    old: dict[str, Any] | None, snapshot: EnrollmentSnapshot
) -> Update | None:
    state = section_professors(snapshot)
    if state == old:
        return None
    if old is None:
        return Update("professors", state)
    return Update(
        "professors", state, lambda link: render_professors_post(old, snapshot, link)
    )


def _dates_update(
    semester: str, config: Semester, old: dict[str, Any] | None, settings: Settings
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
    return Update(
        "dates",
        dates,
        lambda _link: render_dates_post(old, dates, semester=semester),
    )


def _latest_snapshot(semester: str) -> EnrollmentSnapshot | None:
    database = DatabaseManager(semester=semester)
    snapshot_id = database.get_latest_snapshot_id()
    return database.get_snapshot_data(snapshot_id) if snapshot_id else None


async def announce_updates(
    settings: Settings,
    now: datetime,
    *,
    make_reporter: Callable[[], TelegramReporter] = TelegramReporter,
    latest_snapshot: Callable[[str], EnrollmentSnapshot | None] = _latest_snapshot,
) -> None:
    """Post every unannounced change of the terms in registration.

    ``now`` is registrar wall time. One failed topic doesn't stop the others.
    """
    if settings.notifications.dry_run:
        return
    root = Path(settings.directories.data_storage)
    reporter: TelegramReporter | None = None
    for semester, config in settings.semesters.items():
        if not in_registration_window(config, now):
            continue
        folder = root / "announced" / semester_to_slug(semester)
        snapshot = await asyncio.to_thread(latest_snapshot, semester)
        finders: dict[str, Callable[[dict[str, Any] | None], Update | None]] = {
            "dates": lambda old, s=semester, c=config: _dates_update(
                s, c, old, settings
            ),
            "priorities": lambda old, s=semester: _priority_update(root, s, old),
        }
        if snapshot is not None:
            finders["forecast"] = lambda old, s=semester, n=snapshot: _forecast_update(
                root, s, old, settings, now, n
            )
            finders["professors"] = lambda old, n=snapshot: _professors_update(old, n)
        for topic, find in finders.items():
            path = folder / f"{topic}.json"
            try:
                update = await asyncio.to_thread(lambda p=path, f=find: f(_read(p)))
                if update is None:
                    continue
                if update.render is not None:
                    reporter = reporter or make_reporter()
                    link = await reporter.course_link(snapshot) if snapshot else None
                    post = await asyncio.to_thread(update.render, link)
                    if post is not None:
                        await reporter.send_post(post)
                await asyncio.to_thread(_write, path, update.state)
                logger.info(
                    "Recorded channel update topic=%s semester=%s", topic, semester
                )
            except Exception:
                logger.exception(
                    "Channel update failed topic=%s semester=%s", topic, semester
                )
