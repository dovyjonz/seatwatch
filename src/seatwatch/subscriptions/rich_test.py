"""Owner-only rich-message rehearsals using stored enrollment observations."""

import re
from collections.abc import Iterable
from datetime import datetime
from html import escape
from zoneinfo import ZoneInfo

from telegram import (
    Bot,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
    WebAppInfo,
)
from telegram.constants import ChatType
from telegram.error import TelegramError

from ..availability import NO_SEATS, calculate_availability, is_full
from ..data.database_manager import DatabaseManager
from ..models import Course, EnrollmentSnapshot, Section
from ..reporting.telegram_rich import send_rich
from ..utils import get_section_sort_key
from ..website.config import course_to_slug, semester_to_slug
from .models import SubscriptionTarget
from .payloads import watch_deep_link

ALMATY = ZoneInfo("Asia/Almaty")
EDIT_BUTTONS = InlineKeyboardMarkup(
    [
        [
            InlineKeyboardButton("Edit to rich", callback_data="test:rich:edit-rich"),
            InlineKeyboardButton("Edit to plain", callback_data="test:rich:edit-plain"),
        ]
    ]
)
PLAIN_PROBE = "Plain message"


def _table(headers: tuple[str, ...], rows: Iterable[tuple[str, ...]]) -> str:
    def row(tag: str, values: tuple[str, ...]) -> str:
        return (
            f"<tr><{tag}>{values[0]}</{tag}>"
            + "".join(f'<{tag} align="right">{value}</{tag}>' for value in values[1:])
            + "</tr>"
        )

    return (
        "<table compact>"
        + row("th", headers)
        + "".join(row("td", cells) for cells in rows)
        + "</table>"
    )


def _time(timestamp: str, time_format: str | None) -> str:
    date = datetime.fromisoformat(timestamp)
    date = (
        date.replace(tzinfo=ALMATY) if date.tzinfo is None else date.astimezone(ALMATY)
    )
    attr = f' format="{time_format}"' if time_format else ""
    label = f"{date.day} {date:%b %H:%M}"
    return f'<tg-time unix="{int(date.timestamp())}"{attr}>{label}</tg-time>'


def _section_label(section: Section) -> str:
    return escape(", ".join(filter(None, (section.section_id, section.instructor))))


def _left(section: Section, *, full_label: bool = False) -> str:
    if section.capacity <= 0:
        return NO_SEATS
    if full_label and is_full(section.enrollment, section.capacity):
        return "Full"
    return str(max(0, section.capacity - section.enrollment))


def _section_row(section: Section) -> tuple[str, str, str]:
    return (
        _section_label(section),
        f"{section.enrollment} of {section.capacity}",
        _left(section),
    )


def _sections(course: Course) -> list[Section]:
    return sorted(
        course.sections.values(),
        key=lambda section: get_section_sort_key(section.section_id),
    )


def previous_observation(
    current: EnrollmentSnapshot, data_dir: str
) -> EnrollmentSnapshot | None:
    database = DatabaseManager.create_read_only_for_semester(current.semester, data_dir)
    latest_id = database.get_latest_snapshot_id()
    if latest_id is None:
        return None
    latest = database.get_snapshot_data(latest_id)
    if latest is None or latest.timestamp != current.timestamp:
        return None
    previous_id = database.get_previous_snapshot_id(latest_id)
    return database.get_snapshot_data(previous_id) if previous_id is not None else None


def render_samples(
    current: EnrollmentSnapshot,
    previous: EnrollmentSnapshot | None,
    bot_username: str,
    site_url: str,
    *,
    mini_app_enabled: bool,
) -> list[tuple[str, InlineKeyboardMarkup]]:
    prior = previous.courses if previous else {}

    def delta(course: Course, section: Section) -> int | None:
        old = prior.get(course.course_code)
        before = old.sections.get(section.section_id) if old else None
        return section.enrollment - before.enrollment if before else None

    def changed(course: Course) -> bool:
        return any(delta(course, section) for section in course.sections.values())

    courses = sorted(
        (course for course in current.courses.values() if course.sections),
        key=lambda course: (not changed(course), course.course_code),
    )[:2]
    if not courses:
        return []
    main = courses[0]
    section_headers = ("Section", "Taken", "Left")
    main_sections = _sections(main)
    sample_section = next(
        (
            section
            for section in main_sections
            if is_full(section.enrollment, section.capacity)
        ),
        main_sections[0],
    )
    title = escape(f"{main.course_code} {main.course_title or ''}".strip())
    semester_slug = semester_to_slug(current.semester)
    course_url = (
        f"{site_url}/courses/{semester_slug}/{course_to_slug(main.course_code)}/"
    )
    open_course = (
        InlineKeyboardButton("Open course", web_app=WebAppInfo(course_url))
        if mini_app_enabled
        else InlineKeyboardButton("Open course", url=course_url)
    )
    bot_url = f"https://t.me/{bot_username}"

    def watch_url(course: Course) -> str:
        return watch_deep_link(
            bot_username, SubscriptionTarget(current.semester, course.course_code)
        )

    facts = (
        f"<h4>{title}</h4>"
        + _table(section_headers, map(_section_row, main_sections))
        + f"<footer>Seats as of {_time(current.timestamp, 'r')}</footer>"
    )

    def watch_cell(label: str) -> str:
        return f'<tg-button type="callback_data" style="link" data="test:rich:row">{escape(label)}</tg-button>'

    watch_rows = []
    for course in courses:
        availability = calculate_availability(
            {
                section.section_id: {
                    "type": section.section_type,
                    "currentEnrollment": section.enrollment,
                    "currentCapacity": section.capacity,
                }
                for section in course.sections.values()
            }
        )
        types = availability["types"]
        left = availability["available"]
        if types:
            limiting = min(types, key=lambda item: item["available"])
            taken = f"{limiting['enrollment']} of {limiting['capacity']}"
            remaining = str(left) if left else "Full"
            limits = availability["limitingTypes"]
            if len(limits) < len(types):
                remaining += (
                    f"<br>{escape(' and '.join(value.lower() for value in limits))}"
                )
        else:
            taken, remaining = "0 of 0", NO_SEATS
        watch_rows.append((watch_cell(course.course_code), taken, remaining))
    watch_rows.append(
        (
            watch_cell(f"{main.course_code} / {sample_section.section_id}"),
            f"{sample_section.enrollment} of {sample_section.capacity}",
            _left(sample_section, full_label=True),
        )
    )
    watches = "<h4>My watches</h4>" + _table(("Watch", "Taken", "Left"), watch_rows)

    def digest_table(course: Course) -> str:
        sections = _sections(course)
        changed_sections = [section for section in sections if delta(course, section)]
        rows = []
        for section in changed_sections or sections:
            label, taken, left = _section_row(section)
            change = delta(course, section)
            rows.append(
                (
                    label,
                    taken,
                    f"{change:+d}"
                    if change
                    else "None"
                    if change == 0
                    else "No comparison",
                    left,
                )
            )
        return _table(("Section", "Taken", "Change", "Left"), rows)

    headline = "Enrollment changed in" if changed(main) else "Seats in"
    digest = f"<h4>{headline} {escape(main.course_code)}</h4>" + digest_table(main)
    for extra in courses[1:]:
        digest += f"<details><summary>{escape(extra.course_code)}</summary>{digest_table(extra)}</details>"

    def channel_table(course: Course) -> str:
        code = f'<a href="{escape(watch_url(course))}">{escape(course.course_code)}</a>'
        heading = (
            f'<tr><td colspan="3">{code} {escape(course.course_title or "")}</td></tr>'
        )
        table = _table(
            ("Section", "Seats taken", "Left"), map(_section_row, _sections(course))
        )
        return table.replace("</tr>", "</tr>" + heading, 1)

    channel = "<h4>Seats by section</h4>" + channel_table(main)
    for extra in courses[1:]:
        channel += f"<details><summary>{escape(extra.course_code)}</summary>{channel_table(extra)}</details>"
    channel += f"<footer>Seats as of {_time(current.timestamp, None)}</footer>"

    return [
        (
            facts,
            InlineKeyboardMarkup(
                [[InlineKeyboardButton("Watch", url=watch_url(main)), open_course]]
            ),
        ),
        (watches, InlineKeyboardMarkup([[open_course]])),
        (
            digest,
            InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton(
                            "My watches", callback_data="test:rich:watches"
                        ),
                        open_course,
                    ]
                ]
            ),
        ),
        (
            channel,
            InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton("Get alerts", url=bot_url),
                        InlineKeyboardButton(
                            "See all courses",
                            url=f"{site_url}/semesters/{semester_slug}/courses/",
                        ),
                    ]
                ]
            ),
        ),
    ]


async def private_test_channel(
    bot: Bot, destination: str, reporting_channel: str | None
) -> int | None:
    if not re.fullmatch(r"-100[0-9]+", destination):
        return None
    try:
        chat_id = int(destination)
        if reporting_channel:
            configured = reporting_channel.strip()
            if re.fullmatch(r"[+-]?[0-9]+", configured):
                report_id = int(configured)
            else:
                report_id = (await bot.get_chat(configured)).id
            if report_id == chat_id:
                return None
        chat = await bot.get_chat(chat_id)
    except (TelegramError, ValueError):
        return None
    if chat.type == ChatType.CHANNEL and not (chat.username or chat.active_usernames):
        return chat.id
    return None


async def send_probe(bot: Bot, message: Message, mode: str, timestamp: str) -> None:
    if mode == "edits":
        await message.reply_text(PLAIN_PROBE, reply_markup=EDIT_BUTTONS)
        await send_rich(bot, message.chat_id, "<h4>Rich message</h4>", EDIT_BUTTONS)
    else:
        time_format = "t" if mode == "time-format" else None
        label = "With time format" if time_format else "Without time format"
        await send_rich(
            bot,
            message.chat_id,
            f"<h4>{label}</h4><p>{_time(timestamp, time_format)}</p>",
        )
