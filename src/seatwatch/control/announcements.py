"""Parse registrar schedule announcements (pure, no I/O).

``parse`` turns one email's subject and plain-text body into its kind, the
times it takes effect and the course sections it lists. Anything it cannot
read is dropped rather than guessed.
"""

import datetime as dt
import re
from dataclasses import dataclass
from zoneinfo import ZoneInfo

MILESTONE_KINDS = frozenset(
    {
        "capacity",
        "new_sections",
        "schedule",
        "priority",
        "cancellation",
        "instructor",
        "postponed",
        "notice",
    }
)
POSTPONED_LIMIT = 10

Section = tuple[str, str, str, int | None]

_TAG = re.compile(r"^\s*\[SCHEDULE ANNOUNCEMENT\]\s*", re.IGNORECASE)
_REPLY = re.compile(r"^\s*(?:re|fwd?)\s*:", re.IGNORECASE)
_BROADCAST_TAG = re.compile(
    r"^\s*\[(?:SCHEDULE ANNOUNCEMENT|IMP|IMPORTANT)\]", re.IGNORECASE
)
_ANY_REPLY = re.compile(r"\b(?:re|fwd?)\s*:", re.IGNORECASE)
GREETING = re.compile(r"^\s*dear (?:all )?students\b\s*[,.!:]?\s*", re.IGNORECASE)
_IMPORTANT = re.compile(r"\[(?:IMP|IMPORTANT)\]", re.IGNORECASE)
_TAGGED_KINDS = (
    ("CAPACITY", "capacity"),
    ("NEW COURSES", "new_sections"),
    ("NEW SECTIONS", "new_sections"),
    ("SCHEDULE CHANGE", "schedule"),
    ("PRIORITY", "priority"),
    ("CANCELLATION", "cancellation"),
    ("INSTRUCTOR", "instructor"),
    ("CLASSROOM", "classroom"),
    ("POSTPONE", "postponed"),
)
_KEY_DATES = re.compile(
    r"registration dates|key dates|registration priorities available", re.IGNORECASE
)
# Some priority emails have no tag: "Restoration of SOM in the Third Priority
# Registration for ECON 101 and ECON 102".
_PRIORITY = re.compile(r"\bpriorit(?:y|ies)\b", re.IGNORECASE)
_COURSE = re.compile(r"\b[A-Z]{2,6}\s+\d{3}[A-Za-z]?\b")

_MONTHS = {
    name: number
    for number, names in enumerate(
        (
            ("january", "jan"),
            ("february", "feb"),
            ("march", "mar"),
            ("april", "apr"),
            ("may",),
            ("june", "jun"),
            ("july", "jul"),
            ("august", "aug"),
            ("september", "sep", "sept"),
            ("october", "oct"),
            ("november", "nov"),
            ("december", "dec"),
        ),
        start=1,
    )
    for name in names
}
_MONTH = "|".join(sorted(_MONTHS, key=len, reverse=True))
_TIME = re.compile(
    r"(?<![\d.:])(?P<hour>\d{1,2})[.:](?P<minute>\d{2})(?!\d)"
    r"(?:\s*(?P<half>[AP]M)\b)?",
    re.IGNORECASE,
)
_DATE = (
    rf"(?P<month>{_MONTH})\.?\s+(?P<day>\d{{1,2}})(?:st|nd|rd|th)?\b"
    r"(?:,?\s+(?P<year>\d{4}))?"
)
_DATE_AFTER = re.compile(
    rf"^\s*,?\s*(?:on\s+)?(?:[a-z]+day,?\s+)?{_DATE}", re.IGNORECASE
)
_DATE_BEFORE = re.compile(rf"{_DATE}\s*,?\s*(?:at\s+)?$", re.IGNORECASE)
_PAREN_TIME = re.compile(r"\(\s*\d{1,2}[.:]\d{2}\s*(?:[AP]M)?\s*\)", re.IGNORECASE)
_SUBJECT_FROM = re.compile(r"\bEFFECTIVE\s+FROM\b(?P<rest>.*)", re.IGNORECASE)
_SUBJECT_NOW = re.compile(r"\bEFFECTIVE\s+IMMEDIATELY\b", re.IGNORECASE)
_BODY_FROM = re.compile(r"\beffective\s+from\b(?P<rest>.{0,80})", re.IGNORECASE)
_BODY_NOW = re.compile(r"\beffective\s+immediately\b", re.IGNORECASE)

_ROW = re.compile(
    r"^(?:\d+\s+)?[A-Z][A-Za-z]{1,5}\s+[A-Z][A-Za-z]{1,4}\s+"
    r"(?P<abbr>[A-Za-z]{2,6})\s+(?P<number>\d{3}[A-Za-z]?(?:-\d+)?)\s+(?P<rest>.+)$"
)
_SECTION = re.compile(r"^\d{1,2}[A-Z]{1,3}[a-z]?$")


@dataclass(frozen=True)
class Parsed:
    kind: str
    effective_times: tuple[dt.datetime, ...]
    sections: tuple[Section, ...]


def parse(subject: str, body: str, received_at: dt.datetime, tz: ZoneInfo) -> Parsed:
    """Read one announcement; times are aware, in the registrar timezone."""
    received = received_at.astimezone(tz)
    kind = kind_of(subject, body)
    text = _clean(body)
    if kind == "postponed":
        # A short postponement may give its time only in the subject.
        times = _times(text, received, POSTPONED_LIMIT) or _times(
            _clean(f"{subject} {body}"), received, POSTPONED_LIMIT
        )
    elif kind == "notice":
        times = _times(text, received, 1)
    else:
        times = _effective_time(subject, text, received)
    listed = kind in MILESTONE_KINDS or kind == "classroom"
    sections = _sections(body, kind) if listed else ()
    return Parsed(kind=kind, effective_times=times, sections=sections)


def kind_of(subject: str, body: str = "") -> str:
    if _REPLY.match(subject):
        return "reply"
    tagged = _TAG.match(subject)
    if tagged:
        rest = subject[tagged.end() :].upper()
        for marker, kind in _TAGGED_KINDS:
            if marker in rest:
                return kind
        return "notice"
    if "registration update" in subject.lower() or "postpone" in body.lower():
        return "postponed"
    if _KEY_DATES.search(subject):
        return "key_dates"
    if _IMPORTANT.search(subject):
        return "notice"
    if _PRIORITY.search(subject) and _COURSE.search(subject):
        return "priority"
    return "other"


def is_public(subject: str, body: str) -> bool:
    """Whether an email was written to all students, so it may be shown to anyone.

    It needs the registrar's own tag at the start of the subject and a greeting to
    students in general. Anything else, and any reply, may be personal.
    """
    return bool(
        _BROADCAST_TAG.match(subject)
        and not _ANY_REPLY.search(subject)
        and GREETING.match(body.replace("*", ""))
    )


def _clean(text: str) -> str:
    """Drop bold markers and parenthesised repeats of a time; join lines."""
    text = _PAREN_TIME.sub(" ", text.replace("*", " "))
    return re.sub(r"\s+", " ", text).strip()


def _effective_time(
    subject: str, text: str, received: dt.datetime
) -> tuple[dt.datetime, ...]:
    # An "effective from" time needs its date: a misspelt month must not
    # become the received date. The body may still give it.
    if (found := _SUBJECT_FROM.search(subject)) and (
        times := _times(_clean(found["rest"]), received, 1, date_required=True)
    ):
        return times
    if _SUBJECT_NOW.search(subject):
        return (received,)
    if found := _BODY_FROM.search(text):
        return _times(found["rest"], received, 1, date_required=True)
    if _BODY_NOW.search(text):
        return (received,)
    return ()


def _times(
    text: str, received: dt.datetime, limit: int, *, date_required: bool = False
) -> tuple[dt.datetime, ...]:
    """Up to ``limit`` distinct times, each with the date next to it.

    Without a date next to it a time is on the received date, or skipped when
    ``date_required``.
    """
    found: list[dt.datetime] = []
    for match in _TIME.finditer(text):
        hour, minute = int(match["hour"]), int(match["minute"])
        half = (match["half"] or "").upper()
        if half == "PM" and hour < 12:
            hour += 12
        elif half == "AM" and hour == 12:
            hour = 0
        if hour > 23 or minute > 59:
            continue
        date = _date_near(text, match, received, date_required)
        if date is None:
            continue
        at = dt.datetime.combine(date, dt.time(hour, minute), tzinfo=received.tzinfo)
        if at not in found:
            found.append(at)
        if len(found) == limit:
            break
    return tuple(found)


def _date_near(
    text: str, match: re.Match[str], received: dt.datetime, required: bool
) -> dt.date | None:
    date = _DATE_AFTER.match(text[match.end() : match.end() + 40])
    if date is None:
        date = _DATE_BEFORE.search(text[max(0, match.start() - 40) : match.start()])
    if date is None:
        return None if required else received.date()
    year = int(date["year"]) if date["year"] else received.year
    try:
        return dt.date(year, _MONTHS[date["month"].lower()], int(date["day"]))
    except ValueError:
        return None


def _sections(body: str, kind: str) -> tuple[Section, ...]:
    rows: list[Section] = []
    for line in body.splitlines():
        row = _ROW.match(line.replace("*", "").strip())
        if row is None:
            continue
        tokens = row["rest"].split()
        # A capacity row ends "<section> <cap>" or "<section>"; a title may
        # hold a section-shaped word such as "3D", so read from the end.
        if kind == "capacity":
            if len(tokens) >= 3 and tokens[-1].isdigit() and _SECTION.match(tokens[-2]):
                rows.append((row["abbr"], row["number"], tokens[-2], int(tokens[-1])))
            elif len(tokens) >= 2 and _SECTION.match(tokens[-1]):
                rows.append((row["abbr"], row["number"], tokens[-1], None))
            continue
        # Otherwise the section is the first one after at least one title word.
        for index in range(1, len(tokens)):
            if _SECTION.match(tokens[index]):
                rows.append((row["abbr"], row["number"], tokens[index], None))
                break
    return tuple(rows)
