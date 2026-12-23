"""Record registrar announcements and add their hidden milestones.

Used by the Gmail poller and by the operator's Add flow. A milestone kind with
an effective time from an hour past to 120 days ahead gets a runtime milestone
at once; the operator can cancel it from the note. The note is stored with the
announcement, and the bot sends any note not yet sent. A new priority email also
asks the scheduler to refresh the priority list, instead of waiting for the hourly check.
"""

import datetime as dt
import re
from dataclasses import dataclass
from typing import Literal
from zoneinfo import ZoneInfo

from .announcements import MILESTONE_KINDS, Parsed, Section, parse
from .store import ControlStore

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
) -> Note | None:
    """Record one announcement once; return its note, if it has one.

    ``note_sent``: the caller delivers the note itself (a reply to a paste).
    """
    if store.has_announcement(message_id):
        return None
    parsed = parse(subject, body, received_at, tz)
    excerpt = excerpt_of(body)
    added = milestone_times(parsed, now)
    text = None
    if parsed.kind != "other" and received_at >= now - PAST_LIMIT:
        if added:
            text = note_text(parsed, added)
        else:
            text = plain_text(parsed, subject, excerpt, now)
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


def note_text(parsed: Parsed, times: tuple[dt.datetime, ...]) -> str:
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
    return _fit("\n".join(lines))


def _fit(text: str) -> str:
    if len(text) <= NOTE_LIMIT:
        return text
    return text[: NOTE_LIMIT - 1].rstrip() + "…"


def plain_text(parsed: Parsed, subject: str, excerpt: str, now: dt.datetime) -> str:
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
    if excerpt:
        lines.append(excerpt)
    return _fit("\n".join(lines))


def sections_text(sections: tuple[Section, ...]) -> str:
    """``ECON 211 1L, 1T; NUSM 401 1L and 4 more``, grouped by course."""
    courses: dict[str, list[str]] = {}
    for abbr, number, section, _cap in sections:
        courses.setdefault(f"{abbr} {number}", []).append(section)
    shown = [
        f"{course} {', '.join(names)}"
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
