"""Rich Telegram messages for the private bot: course facts, watches, digests."""

from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from html import escape
from zoneinfo import ZoneInfo

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

from ..availability import NO_SEATS, calculate_availability, is_full
from ..data.instructor_normalization import (
    TBA_INSTRUCTOR_VALUES,
    clean_instructor_text,
    instructor_identity,
)
from ..forecast.read import fills_by_text
from ..models import Course, EnrollmentComparison, EnrollmentSnapshot, Section
from ..reporting.telegram_rich import rich_size
from ..utils import get_section_sort_key
from ..website.config import course_to_slug, semester_to_slug
from .forecasts import WatchForecast
from .matching import filter_comparison
from .models import AlertSection, SubscriptionTarget
from .payloads import encode_target

ALMATY = ZoneInfo("Asia/Almaty")
MAX_BLOCKS = 450
MAX_CHARS = 30_000
MAX_WATCH_ROWS = 400
MAX_REGISTERED_COURSES = 3
LIVE_NOTE = "Updates here when your seats change. No changes since"
NOT_ASSIGNED = "Professor not assigned"
MY_WATCHES = "watches"
PIN_WATCHES = "pin"
DETAIL, WATCH, STOP = "d", "w", "u"
# "I'm registered", its confirmation, and keeping the watch after all.
REGISTERED, REGISTERED_YES, REGISTERED_NO = "r", "y", "k"
# The registration page answers signed-out visitors with "Access denied". The login page
# sends them on to it, and skips the form for those already signed in.
REGISTER_URL = (
    "https://registrar.nu.edu.kz/user/login"
    "?destination=my-registrar/course-registration"
)


@dataclass(frozen=True)
class RichMessage:
    html: str
    markup: InlineKeyboardMarkup | None = None
    silent: bool = False
    # The sections an alert offers, if it can be rewritten once they fill.
    offers: tuple[AlertSection, ...] = ()


@dataclass(frozen=True)
class BotLinks:
    """Site and Mini App addresses, built from settings without reading files."""

    site_url: str = ""
    app_url: str | None = None

    def course_url(self, semester: str, course_code: str) -> str:
        return (
            f"{self.site_url.rstrip('/')}/courses/{semester_to_slug(semester)}/"
            f"{course_to_slug(course_code)}/"
        )

    def open_course(self, semester: str, course_code: str) -> InlineKeyboardButton:
        url = self.course_url(semester, course_code)
        if self.app_url:
            return InlineKeyboardButton("Open course", web_app=WebAppInfo(url))
        return InlineKeyboardButton("Open course", url=url)

    def find_courses(self) -> InlineKeyboardButton | None:
        if self.app_url:
            return InlineKeyboardButton(
                "Find courses", web_app=WebAppInfo(self.app_url)
            )
        if self.site_url:
            return InlineKeyboardButton("Find courses", url=self.site_url)
        return None


def target_callback(action: str, target: SubscriptionTarget) -> str:
    """Callback data for a target; at most 2 + 58 bytes, inside Telegram's 64."""
    return f"{action}:{encode_target(target)}"


def target_label(target: SubscriptionTarget) -> str:
    if target.section_code:
        return f"{target.course_code} / {target.section_code}"
    return target.course_code


def my_watches_button() -> InlineKeyboardButton:
    return InlineKeyboardButton("My watches", callback_data=MY_WATCHES)


def pin_watches_button() -> InlineKeyboardButton:
    """My watches under news: the news stays, and the list is pinned below it."""
    return InlineKeyboardButton("My watches", callback_data=PIN_WATCHES)


def render_watch_list(
    heading: str, targets: Iterable[SubscriptionTarget]
) -> RichMessage:
    """Several watches added at once, by name."""
    items = "".join(f"<li>{escape(target_label(target))}</li>" for target in targets)
    return RichMessage(
        f"<h4>{escape(heading)}</h4><ul>{items}</ul>",
        InlineKeyboardMarkup([[my_watches_button()]]),
    )


def styled_button(text: str, data: str, style: str) -> InlineKeyboardButton:
    """A callback button in Telegram's primary (blue) or danger (red) style."""
    return InlineKeyboardButton(text, callback_data=data, api_kwargs={"style": style})


def professor_name(instructor: str | None) -> str | None:
    """Short professor name for tables: a surname, and "+1" for each other one."""
    text = clean_instructor_text(instructor)
    if (
        not text
        or text.upper() in TBA_INSTRUCTOR_VALUES | {"TBD", "STAFF"}
        or not instructor_identity(text)
    ):
        return None
    parts = [part.strip() for part in text.split(",") if part.strip()]
    if len(parts) == 2 and (" " not in parts[0] or " " not in parts[1]):
        return parts[0]  # "Last, First"
    if (
        len(parts) >= 4
        and len(parts) % 2 == 0
        and all(" " not in part for part in parts)
    ):
        # "Last, First, Last, First"
        count = len(parts) // 2
        return parts[0] + (f" +{count - 1}" if count > 1 else "")
    surname = parts[0].split()[-1]
    return surname + (f" +{len(parts) - 1}" if len(parts) > 1 else "")


def tg_time(moment: str | datetime, time_format: str | None = None) -> str:
    date = datetime.fromisoformat(moment) if isinstance(moment, str) else moment
    if date.tzinfo is None:  # Stored times are Almaty wall-clock times.
        date = date.replace(tzinfo=ALMATY)
    attr = f' format="{time_format}"' if time_format else ""
    label = f"{date.day} {date:%b %H:%M}"
    return f'<tg-time unix="{int(date.timestamp())}"{attr}>{label}</tg-time>'


def table(
    headers: Sequence[str],
    rows: Iterable[Sequence[str]],
    *,
    group_tag: str = "td",
    right_from: int = 1,
    right_cols: set[int] | None = None,
) -> str:
    """A compact table: numeric columns right-aligned, text columns left-aligned.

    A one-cell row spans the table, as a `group_tag` cell.
    """

    def is_right(idx: int) -> bool:
        return idx in right_cols if right_cols is not None else idx >= right_from

    def row(tag: str, values: Sequence[str]) -> str:
        if len(values) == 1:
            tag = group_tag if tag == "td" else tag
            return (
                f'<tr><{tag} colspan="{len(headers)}" align="left">'
                f"{values[0]}</{tag}></tr>"
            )
        return (
            "<tr>"
            + "".join(
                f"<{tag}{' align="right"' if is_right(idx) else ''}>{value}</{tag}>"
                for idx, value in enumerate(values)
            )
            + "</tr>"
        )

    return (
        "<table compact>"
        + row("th", headers)
        + "".join(row("td", cells) for cells in rows)
        + "</table>"
    )


def _sorted(sections: Iterable[Section]) -> list[Section]:
    return sorted(
        sections,
        key=lambda section: get_section_sort_key(
            section.section_id, section.section_type
        ),
    )


def seats_left(enrollment: int, capacity: int) -> str:
    if capacity <= 0:
        return NO_SEATS
    if is_full(enrollment, capacity):
        return "Full"
    return str(capacity - enrollment)


def _taken(section: Section) -> str:
    return f"{section.enrollment} of {section.capacity}"


def _title(course: Course) -> str:
    return escape(f"{course.course_code} {course.course_title or ''}".strip())


def render_course_facts(
    semester: str,
    course: Course,
    timestamp: str,
    *,
    section_code: str = "",
    watching: bool,
    links: BotLinks,
    forecast: str = "",
    notice: str = "",
) -> RichMessage:
    """A course's seats by section, with Watch or Stop watching.

    ``notice`` says what a button just did.
    """
    if watching and not notice:
        notice = f"You watch {section_code or 'this course'}."
    sections = _sorted(course.sections.values())
    if section_code:
        sections = [s for s in sections if s.section_id == section_code]
    rows = [
        (
            escape(f"{s.section_id}, {professor_name(s.instructor) or NOT_ASSIGNED}"),
            _taken(s),
            seats_left(s.enrollment, s.capacity),
        )
        for s in sections
    ]
    html = (
        f"<h4>{_title(course)}</h4>"
        + (f"<p>{escape(notice)}</p>" if notice else "")
        + table(("Section", "Taken", "Left"), rows)
        + forecast
        + f"<footer>{escape(semester)}. Seats as of {tg_time(timestamp, 'r')}</footer>"
    )
    target = SubscriptionTarget(semester, course.course_code, section_code)
    action = (
        InlineKeyboardButton(
            "Stop watching", callback_data=target_callback(STOP, target)
        )
        if watching
        else styled_button("Watch", target_callback(WATCH, target), "primary")
    )
    return RichMessage(
        html,
        InlineKeyboardMarkup(
            [
                [action, links.open_course(semester, course.course_code)],
                [my_watches_button()],
            ]
        ),
    )


def _course_seats(course: Course) -> tuple[str, str, str]:
    """Taken, left, and optional limiting type label for a whole course."""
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
    if not types:
        return "0 of 0", NO_SEATS, ""
    limiting = min(types, key=lambda item: item["available"])
    left = availability["available"]
    remaining = str(left) if left else "Full"
    limits = availability["limitingTypes"]
    limit_label = " and ".join(limits) if len(limits) < len(types) else ""
    return f"{limiting['enrollment']} of {limiting['capacity']}", remaining, limit_label


def render_watches(
    targets: Sequence[SubscriptionTarget],
    snapshot: EnrollmentSnapshot | None,
    links: BotLinks,
    *,
    live: bool = False,
) -> RichMessage:
    """One table row per watch; the first cell opens the watch.

    ``live`` is the pinned list, which the bot edits when its seats change.
    """
    buttons = [[InlineKeyboardButton("Data and settings", callback_data="settings")]]
    if find := links.find_courses():
        buttons.insert(0, [find])
    markup = InlineKeyboardMarkup(buttons)
    if not targets:
        return RichMessage(
            "<h4>My watches</h4><p>You don't watch any courses yet. Send a course "
            "code, such as CSCI 151, or find courses in the app.</p>",
            markup,
        )
    head = "<h4>My watches</h4>"
    footer = (
        f"<footer>{escape(snapshot.semester)}. "
        f"{LIVE_NOTE if live else 'Seats as of'} "
        # A list that hasn't changed is current, so an age would make it look stale.
        f"{tg_time(snapshot.timestamp, None if live else 'r')}</footer>"
        if snapshot
        else ""
    )
    rows: list[tuple[str, str, str]] = []
    for target in targets:
        cell = _link_button(target_label(target), target_callback(DETAIL, target))
        course = (
            snapshot.courses.get(target.course_code)
            if snapshot and snapshot.semester == target.semester
            else None
        )
        section = course.sections.get(target.section_code) if course else None
        if course and target.is_course:
            taken, remaining, limit_label = _course_seats(course)
            watch_cell = f"{cell}<br>{escape(limit_label)}" if limit_label else cell
            rows.append((watch_cell, taken, remaining))
        elif section:
            rows.append(
                (
                    cell,
                    _taken(section),
                    seats_left(section.enrollment, section.capacity),
                )
            )
        else:
            rows.append((cell, "", "Not listed"))
    shown = min(len(rows), MAX_WATCH_ROWS)

    def compose(count: int) -> str:
        note = (
            f"<p>Showing {count} of {len(rows)} watches.</p>"
            if count < len(rows)
            else ""
        )
        return head + table(("Watch", "Taken", "Left"), rows[:count]) + note + footer

    html = compose(shown)
    while shown > 1 and too_big(html):
        shown = max(1, shown - max(1, shown // 20))
        html = compose(shown)
    return RichMessage(html, markup)


def too_big(html: str) -> bool:
    size = rich_size(html)
    return size.blocks > MAX_BLOCKS or size.chars > MAX_CHARS


def render_watch_forecast(
    forecast: WatchForecast | None, *, has_profile: bool, has_program: bool
) -> str:
    """A watch's slot forecast as rich-message blocks, or the live state."""
    if forecast is None:
        return ""
    if forecast.live_state:
        return f"<p>{escape(forecast.live_state)}</p>"
    lines = []
    if not has_profile:
        lines.append("Set /profile to see your slot.")
    elif not has_program:
        lines.append("Set your program in /profile to see your slot.")
    elif forecast.verdict:
        verdict = forecast.verdict[:1].upper() + forecast.verdict[1:]
        if forecast.slot and forecast.opens_at:
            slot = f"{escape(forecast.slot)}, {tg_time(forecast.opens_at)}"
            lines.append(f"Your slot: {slot}. {escape(verdict)}.")
        elif forecast.slot:
            lines.append(escape(f"Your slot: {forecast.slot}. {verdict}."))
        else:
            lines.append(escape(f"{verdict}."))
    if forecast.show_fills_by and (
        fill := fills_by_text(forecast.fills_by, forecast.verdict, forecast.slot)
    ):
        lines.append(escape(f"{fill}."))
    lines.extend(escape(reason) for reason in forecast.reasons[:2])
    if not forecast.verdict:
        return "".join(f"<p>{line}</p>" for line in lines)
    lines.append(escape(forecast.timestamp_text))
    items = "".join(f"<li>{line}</li>" for line in lines)
    return f"<h5>Forecast</h5><ul>{items}</ul>"


# Digest change kinds, in the order the heading counts them.
OPENED, OPEN_AGAIN, FILLED = "opened", "open again", "filled"
SECTION_ADDED, SECTION_REMOVED = "section added", "section removed"
COURSE_ADDED, COURSE_REMOVED, SEATS = "course added", "course removed", "seats"
ALMOST_FULL, SEATS_REMOVED = "almost full", "seats removed"
KIND_ORDER = (
    OPENED,
    OPEN_AGAIN,
    ALMOST_FULL,
    FILLED,
    SEATS_REMOVED,
    SECTION_ADDED,
    SECTION_REMOVED,
    COURSE_ADDED,
    COURSE_REMOVED,
    SEATS,
)
# Kinds with a seat the reader can still take.
SEAT_KINDS = frozenset({OPENED, OPEN_AGAIN, ALMOST_FULL})
# Digest row order. Only these kinds are worth a message; other changes come along.
KIND_RANK = {
    OPENED: 0,
    OPEN_AGAIN: 0,
    ALMOST_FULL: 1,
    FILLED: 2,
    SEATS_REMOVED: 3,
    SECTION_ADDED: 4,
    SECTION_REMOVED: 4,
    COURSE_ADDED: 4,
    COURSE_REMOVED: 4,
}
REST_RANK = 5
PHRASES = {
    OPENED: ("section", "opened"),
    OPEN_AGAIN: ("section", "open again"),
    ALMOST_FULL: ("section", "almost full"),
    FILLED: ("section", "filled"),
    SEATS_REMOVED: ("section", "without seats"),
    SECTION_ADDED: ("section", "added"),
    SECTION_REMOVED: ("section", "removed"),
    COURSE_ADDED: ("course", "added"),
    COURSE_REMOVED: ("course", "removed"),
    SEATS: ("seat count", "changed"),
}


@dataclass(frozen=True)
class ChangeRow:
    rank: int
    kind: str | None
    sort_key: tuple
    cells: tuple[str, ...]
    label: str
    section: str = ""
    new_seats: bool = False  # an added course or section with a seat left

    @property
    def offers_seat(self) -> bool:
        return self.kind in SEAT_KINDS or self.new_seats


@dataclass(frozen=True)
class CourseChanges:
    code: str
    title: str
    rows: list[ChangeRow]

    @property
    def rank(self) -> int:
        return min(row.rank for row in self.rows)


def section_cell(section_id: str, instructor: str | None) -> str:
    name = professor_name(instructor)
    return escape(f"{section_id}, {name}" if name else section_id)


def _delta(value: int) -> str:
    return f"+{value}" if value > 0 else str(value)


def almost_full(enrollment: int, capacity: int) -> bool:
    """Three seats or fewer left, in a section at least three quarters full.

    Of the sections that got here in five past terms, 59% filled within a day.
    """
    return 0 < capacity - enrollment <= 3 and enrollment >= 0.75 * capacity


def _modified_row(code: str, change, section: Section) -> ChangeRow | None:
    prev_cap = change.previous_capacity or 0
    cap = section.capacity
    prev_en = change.previous_enrollment or 0
    enrolled = section.enrollment
    professor = instructor_identity(change.previous_instructor) != instructor_identity(
        change.current_instructor
    )
    was_full, now_full = is_full(prev_en, prev_cap), is_full(enrolled, cap)
    kind = None
    parts = []
    if prev_cap <= 0 < cap:
        # Seats can open and go between two checks.
        kind, parts = FILLED if now_full else OPENED, ["Opened"]
    elif cap <= 0 < prev_cap:
        kind, parts = SEATS_REMOVED, ["Seats removed"]
    else:
        if enrolled != prev_en:
            parts.append(_delta(enrolled - prev_en))
        if cap != prev_cap:
            parts.append(f"was {prev_cap} seats")
        if was_full and not now_full:
            kind = OPEN_AGAIN
        elif now_full and not was_full:
            kind = FILLED
        elif almost_full(enrolled, cap) and not almost_full(prev_en, prev_cap):
            kind = ALMOST_FULL
    if professor:
        name = professor_name(section.instructor)
        parts.append(f"now {name}" if name else NOT_ASSIGNED.lower())
    if not parts:
        return None
    text = ", ".join(parts)
    return ChangeRow(
        KIND_RANK[kind] if kind else REST_RANK,
        kind,
        get_section_sort_key(section.section_id, section.section_type),
        (
            section_cell(section.section_id, section.instructor),
            _taken(section),
            escape(text[:1].upper() + text[1:]),
            seats_left(enrolled, cap),
        ),
        f"{code} {section.section_id}",
        section.section_id,
    )


def _digest_courses(
    comparison: EnrollmentComparison, current: EnrollmentSnapshot
) -> list[CourseChanges]:
    courses: list[CourseChanges] = []
    for course in comparison.new_courses:
        count = len(course.sections)
        taken, left, _ = _course_seats(course)
        row = ChangeRow(
            KIND_RANK[COURSE_ADDED],
            COURSE_ADDED,
            (),
            (f"{count} section{'s' * (count != 1)}", taken, "New course", left),
            course.course_code,
            new_seats=left not in {"Full", NO_SEATS},
        )
        courses.append(CourseChanges(course.course_code, _title(course), [row]))
    for course in comparison.removed_courses:
        count = len(course.sections)
        row = ChangeRow(
            KIND_RANK[COURSE_REMOVED],
            COURSE_REMOVED,
            (),
            (f"{count} section{'s' * (count != 1)}", "", "Removed course", ""),
            course.course_code,
        )
        courses.append(CourseChanges(course.course_code, _title(course), [row]))
    for change in comparison.changed_courses:
        course = current.courses.get(change.course_code)
        if course is None:
            continue
        rows: list[ChangeRow] = []
        for section in change.added_sections:
            rows.append(
                ChangeRow(
                    KIND_RANK[SECTION_ADDED],
                    SECTION_ADDED,
                    get_section_sort_key(section.section_id, section.section_type),
                    (
                        section_cell(section.section_id, section.instructor),
                        _taken(section),
                        "New",
                        seats_left(section.enrollment, section.capacity),
                    ),
                    f"{change.course_code} {section.section_id}",
                    new_seats=section.enrollment < section.capacity,
                )
            )
        for section in change.removed_sections:
            rows.append(
                ChangeRow(
                    KIND_RANK[SECTION_REMOVED],
                    SECTION_REMOVED,
                    get_section_sort_key(section.section_id, section.section_type),
                    (
                        section_cell(section.section_id, section.instructor),
                        "",
                        "Removed",
                        "",
                    ),
                    f"{change.course_code} {section.section_id}",
                )
            )
        for modified in change.modified_sections:
            section = course.sections.get(modified.section_id)
            if section and (
                row := _modified_row(change.course_code, modified, section)
            ):
                rows.append(row)
        if rows:
            rows.sort(key=lambda row: (row.rank, row.sort_key))
            courses.append(CourseChanges(change.course_code, _title(course), rows))
    courses.sort(key=lambda course: (course.rank, course.code))
    return courses


def change_heading(courses: list[CourseChanges]) -> str:
    important = [row for course in courses for row in course.rows if row.kind]
    if len(important) == 1:
        row = important[0]
        return {
            OPENED: f"Seats opened in {row.label}",
            OPEN_AGAIN: f"{row.label} is open again",
            ALMOST_FULL: f"{row.label} is almost full",
            SEATS_REMOVED: f"{row.label} has no seats now",
            FILLED: f"{row.label} is full",
            SECTION_ADDED: f"{row.label} was added",
            SECTION_REMOVED: f"{row.label} was removed",
            COURSE_ADDED: f"{row.label} was added",
            COURSE_REMOVED: f"{row.label} was removed",
            SEATS: f"Seat count changed in {row.label}",
        }[row.kind or ""]
    if important:
        counts = {kind: 0 for kind in KIND_ORDER}
        for row in important:
            counts[row.kind or ""] += 1
        phrases = []
        last_noun = None
        for kind in KIND_ORDER:
            count = counts[kind]
            if not count or len(phrases) == 3:
                continue
            noun, verb = PHRASES[kind]
            shown = "" if noun == last_noun else f" {noun}{'s' * (count != 1)}"
            phrases.append(f"{count}{shown} {verb}")
            last_noun = noun
        return ", ".join(phrases)
    if len(courses) == 1:
        return f"Seat changes in {courses[0].code}"
    return f"Seat changes in {len(courses)} courses"


def _course_block(course: CourseChanges) -> list[tuple[str, ...]]:
    return [(f"<b>{course.title}</b>",), *(row.cells for row in course.rows)]


def _compose(heading: str, main, rest, footer: str) -> str:
    headers = ("Section", "Taken", "Change", "Left")
    html = f"<h4>{escape(heading)}</h4>"
    if main:
        html += table(
            headers,
            [cells for c in main for cells in _course_block(c)],
            right_cols={1, 3},
        )
    if rest:
        count = len(rest)
        html += (
            f"<details><summary>Seat changes in {count} more "
            f"course{'s' * (count != 1)}</summary>"
            + table(
                headers,
                [cells for c in rest for cells in _course_block(c)],
                right_cols={1, 3},
            )
            + "</details>"
        )
    return html + footer


def render_personal_digest(
    comparison: EnrollmentComparison,
    current: EnrollmentSnapshot,
    previous: EnrollmentSnapshot,
    targets: list[SubscriptionTarget],
    links: BotLinks,
    slot_note: Callable[[list[str]], str] | None = None,
) -> list[RichMessage]:
    """Render one reader's watched changes as rich messages with their buttons.

    Empty unless something happened that the reader may act on: seat counts that only
    drift are not worth a message.
    """
    del previous  # Every change already carries its previous values.
    courses = _digest_courses(filter_comparison(comparison, targets), current)
    kinds = {row.kind for course in courses for row in course.rows if row.kind}
    if not kinds:
        return []
    heading = change_heading(courses)
    offered = [c.code for c in courses if any(r.offers_seat for r in c.rows)]
    footer = (
        f"{_registered_line(current.semester, offered)}"
        f"{slot_note([course.code for course in courses]) if slot_note else ''}"
        f"<footer>{escape(current.semester)}. Seats as of "
        f"{tg_time(current.timestamp, 'r')}</footer>"
    )
    main_count = sum(course.rank < REST_RANK for course in courses)
    placed = [(course, index >= main_count) for index, course in enumerate(courses)]

    parts: list[list[tuple[CourseChanges, bool]]] = [[]]
    numbered = f"{heading} (99 of 99)"
    for item in placed:
        trial = [*parts[-1], item]
        if parts[-1] and too_big(_compose_part(numbered, trial, footer)):
            parts.append([item])
        else:
            parts[-1] = trial
        if too_big(_compose_part(numbered, parts[-1], footer)):
            raise ValueError("One course's changes don't fit in a rich message")

    markup = _alert_markup(
        current.semester,
        [course.code for course in courses],
        links,
        register=bool(offered),
    )
    # Rewriting an alert shows only seats, so it must have carried nothing else.
    offers: tuple[AlertSection, ...] = ()
    if offered and len(parts) == 1 and kinds <= SEAT_KINDS | {FILLED}:
        offers = tuple(
            AlertSection(
                course.code, row.section, current.timestamp, row.kind == OPEN_AGAIN
            )
            for course in courses
            for row in course.rows
            if row.kind in SEAT_KINDS
        )
    messages = []
    for index, part in enumerate(parts):
        title = (
            heading if len(parts) == 1 else f"{heading} ({index + 1} of {len(parts)})"
        )
        messages.append(
            RichMessage(
                _compose_part(title, part, footer),
                markup if index == len(parts) - 1 else None,
                silent=kinds == {FILLED},
                offers=offers,
            )
        )
    return messages


def _alert_markup(
    semester: str, codes: list[str], links: BotLinks, *, register: bool
) -> InlineKeyboardMarkup:
    buttons = [pin_watches_button()]
    if len(codes) == 1:
        buttons.append(links.open_course(semester, codes[0]))
    rows = [buttons]
    if register:
        rows.insert(0, [InlineKeyboardButton("Register", url=REGISTER_URL)])
    return InlineKeyboardMarkup(rows)


def _link_button(text: str, data: str) -> str:
    """A button that looks like a link in the text."""
    return (
        f'<tg-button type="callback_data" style="link" data="{data}">'
        f"{escape(text)}</tg-button>"
    )


def _registered_line(semester: str, codes: Sequence[str]) -> str:
    """Rarely needed, so a line of text instead of a full-width button."""
    if not 0 < len(codes) <= MAX_REGISTERED_COURSES:
        return ""

    def link(text: str, code: str) -> str:
        target = SubscriptionTarget(semester, code)
        return _link_button(text, target_callback(REGISTERED, target))

    if len(codes) == 1:
        return f"<p>{link("I'm registered", codes[0])}</p>"
    return f"<p>I'm registered in {', '.join(link(code, code) for code in codes)}</p>"


def filled_sections(
    comparison: EnrollmentComparison,
    current: EnrollmentSnapshot,
    targets: list[SubscriptionTarget],
) -> tuple[set[tuple[str, str]], bool]:
    """The watched sections that just filled, and whether that is the only news."""
    rows = [
        (course.code, row)
        for course in _digest_courses(filter_comparison(comparison, targets), current)
        for row in course.rows
        if row.kind
    ]
    filled = {(code, row.section) for code, row in rows if row.kind == FILLED}
    return filled, bool(filled) and len(filled) == len(rows)


def _open_for(offer: AlertSection, now: str) -> str:
    """How long a seat was there, between the two checks that saw it."""
    seconds = (
        datetime.fromisoformat(now) - datetime.fromisoformat(offer.seen_at)
    ).total_seconds()
    minutes = max(1, round(seconds / 60))
    return f"about {minutes} minute{'s' * (minutes != 1)}"


def render_rewritten_alert(
    offers: Sequence[AlertSection], current: EnrollmentSnapshot, links: BotLinks
) -> RichMessage:
    """An alert after some of its sections filled: what is left of the offer now."""
    rows: list[tuple[str, ...]] = []
    full = []
    codes = list(dict.fromkeys(offer.course_code for offer in offers))
    for code in codes:
        course = current.courses.get(code)
        rows.append((f"<b>{_title(course) if course else escape(code)}</b>",))
        for offer in (o for o in offers if o.course_code == code):
            section = course.sections.get(offer.section_code) if course else None
            if section is None:
                full.append(offer)
                rows.append((escape(offer.section_code), "", "Not listed"))
                continue
            if section.capacity <= 0 or is_full(section.enrollment, section.capacity):
                full.append(offer)
            rows.append(
                (
                    section_cell(section.section_id, section.instructor),
                    _taken(section),
                    seats_left(section.enrollment, section.capacity),
                )
            )
    intro = ""
    if len(offers) == 1:
        [offer] = offers
        label = f"{offer.course_code} {offer.section_code}"
        heading = f"{label} is full{' again' * offer.reopened}"
        if offer.reopened:
            intro = f"<p>It was open for {_open_for(offer, current.timestamp)}.</p>"
    elif len(full) == len(offers):
        heading = "These sections are full now"
    else:
        heading = f"{len(full)} of {len(offers)} sections are full now"
    html = (
        f"<h4>{escape(heading)}</h4>{intro}"
        + table(("Section", "Taken", "Left"), rows)
        + _registered_line(current.semester, codes)
        + f"<footer>{escape(current.semester)}. Seats as of "
        f"{tg_time(current.timestamp, 'r')}</footer>"
    )
    return RichMessage(
        html,
        _alert_markup(current.semester, codes, links, register=len(full) < len(offers)),
        offers=tuple(offer for offer in offers if offer not in full),
    )


def registered_question(target: SubscriptionTarget) -> RichMessage:
    return RichMessage(
        f"<h4>Stop watching {escape(target.course_code)}?</h4>"
        "<p>You won't get any more messages about it.</p>",
        InlineKeyboardMarkup(
            [
                [
                    styled_button(
                        "Stop watching",
                        target_callback(REGISTERED_YES, target),
                        "primary",
                    ),
                    InlineKeyboardButton(
                        "Keep watching",
                        callback_data=target_callback(REGISTERED_NO, target),
                    ),
                ]
            ]
        ),
    )


def _compose_part(heading: str, part, footer: str) -> str:
    return _compose(
        heading,
        [course for course, hidden in part if not hidden],
        [course for course, hidden in part if hidden],
        footer,
    )
