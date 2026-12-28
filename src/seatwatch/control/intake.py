"""Record registrar announcements and add their hidden milestones.

Used by the Gmail poller and by the operator's Add flow. A milestone kind with
an effective time from an hour past to 120 days ahead gets a runtime milestone
at once; the operator can cancel it from the note. The note is stored with the
announcement, and the bot sends any note not yet sent. A new priority email also
asks the scheduler to refresh the priority list, instead of waiting for the hourly check.

Nothing unreadable is dropped silently: the note says what is missing or quotes the row, and
names what came from the enrollment data. A row whose course is clear is stored without its
section type ("6") or section (""), so the channel post still names the course.
"""

import datetime as dt
import logging
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace
from typing import Literal
from zoneinfo import ZoneInfo

from .announcements import (
    MILESTONE_KINDS,
    Parsed,
    Section,
    Unread,
    fill_in,
    kind_of,
    match_types,
    parse,
    work_out,
)
from .store import ControlStore

logger = logging.getLogger(__name__)

# A section as the email names it, and its name in the enrollment data.
Renamed = tuple[Section, str]

# Each section's capacity by course code, e.g. {"PER 101": {"1L": 24, "2L": 24}}.
Enrolled = Callable[[], Mapping[str, Mapping[str, int]]]

LABELS = {
    "capacity": "Capacity change",
    "new_sections": "New sections",
    "schedule": "Schedule change",
    "priority": "Priority change",
    "cancellation": "Section cancellation",
    "instructor": "Professor change",
    "postponed": "Registration postponed",
    "notice": "Registrar notice",
    "classroom": "Classroom change",
    "key_dates": "New key dates",
    "reply": "Registrar reply",
    "other": "Registrar email",
}
PAST_LIMIT = dt.timedelta(hours=1)
AHEAD_LIMIT = dt.timedelta(days=120)
EXCERPT_LENGTH = 300
TITLE_LENGTH = 200
NOTE_LIMIT = 4096  # Telegram's message limit
COURSES_SHOWN = 2
UNREAD_SHOWN = 8


@dataclass(frozen=True)
class Note:
    """The operator message for one new announcement."""

    text: str
    announcement_id: int
    cancellable: bool


def intake(
    store: ControlStore,
    *,
    message_id: str,
    subject: str,
    body: str,
    received_at: dt.datetime,
    now: dt.datetime,
    tz: ZoneInfo,
    source: Literal["manual", "email"] = "email",
    note_sent: bool = False,
    enrolled: Enrolled = dict,
) -> Note | None:
    """Record one announcement once; return its note, if it has one.

    ``note_sent``: the caller delivers the note itself (a reply to a paste).
    ``enrolled`` completes unclear rows, corrects section types and settles seat counts.
    """
    if store.has_announcement(message_id):
        return None
    excerpt = excerpt_of(body)
    try:
        parsed = parse(subject, body, received_at, tz)
    except Exception as error:  # one odd email must not hold up the next ones
        logger.warning("Could not read a registrar email: %s", type(error).__name__)
        parsed = Parsed(kind_of(subject, body), (), (), (Unread(excerpt),))
    filled: tuple[Section, ...] = ()
    renamed: tuple[Renamed, ...] = ()
    worked: dict[Section, int] = {}
    # A new section may rightly be missing from the data, so its type stays.
    check_types = bool(parsed.sections) and parsed.kind != "new_sections"
    if check_types or any(row.course for row in parsed.unread):
        try:
            known = enrolled()
        except Exception as error:  # the note still quotes the rows
            logger.warning("Enrollment data unavailable: %s", type(error).__name__)
        else:
            sections = parsed.sections
            if check_types:
                sections, renamed = match_types(sections, known)
            names = {old[:3]: new for old, new in renamed}
            filled, unread = fill_in(
                tuple(
                    replace(row, section=names.get((*row.course, row.section)))
                    if row.course
                    and row.section
                    and (*row.course, row.section) in names
                    else row
                    for row in parsed.unread
                ),
                known,
            )
            ahead = any(at > now for at in parsed.effective_times)
            worked, unread = work_out(unread, known, ahead=ahead)
            sections = tuple(
                (*section[:3], worked.get(section, section[3])) for section in sections
            )
            parsed = replace(parsed, sections=(*sections, *filled), unread=unread)
    # Rows that name their section are already listed.
    partial = tuple(
        (*row.course, row.section or "", row.cap)
        for row in parsed.unread
        if row.course and (not row.section or row.section.isdigit())
    )
    parsed = replace(parsed, sections=(*parsed.sections, *partial))
    added = milestone_times(parsed, now)
    checks = check_lines(parsed.unread, filled, renamed, worked)
    text = None
    if parsed.unread or (parsed.kind != "other" and received_at >= now - PAST_LIMIT):
        if added:
            text = note_text(parsed, added, checks)
        else:
            text = plain_text(parsed, subject, excerpt, now, checks)
    announcement_id = store.add_announcement(
        message_id=message_id,
        received_at=received_at,
        subject=subject,
        kind=parsed.kind,
        effective_times=parsed.effective_times,
        sections=parsed.sections,
        excerpt=excerpt,
        milestones=tuple((at, LABELS[parsed.kind], source) for at in added),
        note=text,
        cancellable=bool(added),
        note_sent=note_sent,
    )
    if (
        announcement_id is not None
        and parsed.kind == "priority"
        and received_at >= now - PAST_LIMIT
    ):
        # The email only says that the list changed; the list itself makes the post.
        store.add_request("priorities", at=now)
    if announcement_id is None or text is None:
        return None
    return Note(text, announcement_id, cancellable=bool(added))


def in_window(at: dt.datetime, now: dt.datetime) -> bool:
    """A milestone time the operator may add: an hour past to 120 days ahead."""
    return now - PAST_LIMIT <= at <= now + AHEAD_LIMIT


def milestone_times(parsed: Parsed, now: dt.datetime) -> tuple[dt.datetime, ...]:
    if parsed.kind not in MILESTONE_KINDS:
        return ()
    return tuple(at for at in parsed.effective_times if in_window(at, now))


def short_time(at: dt.datetime) -> str:
    """``16:00, Wed 26 Aug``."""
    return f"{at:%H:%M}, {at:%a} {at.day} {at:%b}"


def note_text(
    parsed: Parsed,
    times: tuple[dt.datetime, ...],
    checks: list[str],
) -> str:
    when = "; ".join(short_time(at) for at in times)
    lines = [f"{LABELS[parsed.kind]} from {when}"]
    if parsed.sections:
        lines.append(sections_text(parsed.sections))
    if len(times) == 1:
        lines.append("Hidden milestone added: checks speed up around it.")
    else:
        lines.append("Hidden milestones added: checks speed up around them.")
    if parsed.kind == "postponed":
        lines.append("The site shows the old slot times until settings.toml changes.")
    lines += checks
    return _fit("\n".join(lines))


def check_lines(
    unread: tuple[Unread, ...],
    filled: tuple[Section, ...],
    renamed: tuple[Renamed, ...],
    worked: Mapping[Section, int],
) -> list[str]:
    """What the operator should compare with the email."""
    lines = []
    if filled:
        names = ", ".join(f"{abbr} {number} {name}" for abbr, number, name, _ in filled)
        lines.append(f"The email leaves out part of these sections: {names}.")
        lines.append("SeatWatch took them from the enrollment data. Check the email.")
    if renamed:
        names = ", ".join(
            f"{abbr} {number} {name} is {new}"
            for (abbr, number, name, _), new in renamed
        )
        lines.append(f"The enrollment data has other section types: {names}.")
        lines.append("SeatWatch used those. Check the email.")
    if worked:
        totals = ", ".join(
            f"{abbr} {number} {name} to {cap}"
            for (abbr, number, name, _), cap in worked.items()
        )
        lines.append(f"Worked out from the current seat counts: {totals}.")
    for heading, rows in (
        (
            "The email doesn't say:",
            [
                f"{' '.join((*row.course, row.section or '')).strip()}: {_missing(row)}"
                for row in unread
                if row.course
            ],
        ),
        (
            "SeatWatch couldn't read this. Check the email:",
            [row.text for row in unread if row.course is None],
        ),
    ):
        if rows:
            lines += [heading, *rows[:UNREAD_SHOWN]]
        if len(rows) > UNREAD_SHOWN:
            lines.append(f"and {len(rows) - UNREAD_SHOWN} more")
    return lines


def _missing(row: Unread) -> str:
    if row.section is None:
        return "which section"
    if row.section.isdigit():
        return "the section type"
    if row.change is None:
        return "the new seat count"
    change = "increase" if row.change.seats > 0 else "decrease"
    seats = abs(row.change.seats)
    if row.change.by:
        return f"the new total, only the {change} of {seats}"
    return f"whether {seats} is the new total or the {change}"


def _fit(text: str) -> str:
    if len(text) <= NOTE_LIMIT:
        return text
    return text[: NOTE_LIMIT - 1].rstrip() + "…"


def plain_text(
    parsed: Parsed,
    subject: str,
    excerpt: str,
    now: dt.datetime,
    checks: list[str],
) -> str:
    title = subject.strip()
    if len(title) > TITLE_LENGTH:
        title = title[: TITLE_LENGTH - 1].rstrip() + "…"
    lines = [f"{LABELS[parsed.kind]}: {title}" if title else LABELS[parsed.kind]]
    if parsed.kind in MILESTONE_KINDS and parsed.effective_times:
        at = parsed.effective_times[0]
        when = short_time(at)
        if at > now:
            lines.append(
                f"It takes effect at {when}, more than 120 days ahead, "
                "so no milestone was added."
            )
        else:
            lines.append(f"It took effect at {when}, so no milestone was added.")
    elif parsed.kind in MILESTONE_KINDS:
        lines.append("No effective time found, so no milestone was added.")
    lines += checks
    if excerpt and not parsed.unread:
        lines.append(excerpt)
    return _fit("\n".join(lines))


def sections_text(sections: tuple[Section, ...]) -> str:
    """``ECON 211 1L, 1T; NUSM 401 1L and 4 more``, grouped by course."""
    courses: dict[str, list[str]] = {}
    for abbr, number, section, _cap in sections:
        courses.setdefault(f"{abbr} {number}", []).append(section)
    shown = [
        f"{course} {', '.join(filter(None, names))}".strip()
        for course, names in list(courses.items())[:COURSES_SHOWN]
    ]
    text = "; ".join(shown)
    if len(courses) > COURSES_SHOWN:
        text += f" and {len(courses) - COURSES_SHOWN} more"
    return text


def excerpt_of(body: str) -> str:
    text = re.sub(r"\s+", " ", body.replace("*", " ")).strip()
    if len(text) <= EXCERPT_LENGTH:
        return text
    return text[: EXCERPT_LENGTH - 1].rstrip() + "…"
