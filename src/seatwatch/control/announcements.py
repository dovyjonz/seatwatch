"""Parse registrar schedule announcements (pure, no I/O).

``parse`` turns one email's subject and plain-text body into its kind, the
times it takes effect and the course sections it lists. A row it cannot read is
kept as unread rather than guessed; the enrollment data may complete it (``fill_in``,
``match_types``, ``work_out``).
"""

import datetime as dt
import re
from collections.abc import Collection, Mapping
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

# A row starts a line with "[<n>] <school> <level> <ABBR> <number>", sometimes
# without the school and level. A long cell wraps, so the row runs on to the next.
_ROW = re.compile(
    r"^[ \t]*(?:\d+[ \t]+)?(?:"
    r"[A-Z][A-Za-z]{1,5}[ \t]+(?P<level>[A-Z][A-Za-z]{1,5})[ \t]+"
    r"(?P<abbr>[A-Za-z]{2,7})\s*(?P<number>\d{2,3}(?:[A-Za-z]|[ \t]L(?=\s))?(?:[-.]\d+)?)"
    r"|(?P<bare_abbr>[A-Z]{2,7})[ \t]+(?P<bare_number>\d{3}[A-Za-z]?(?:-\d+)?)"
    r")(?=[\s/]|$)",
    re.MULTILINE,
)
# An undergraduate row whose course code _ROW can't read. A wrapped list of priority
# groups can also start a line with "1 Year UG SoE".
_ODD_ROW = re.compile(
    r"^[ \t]*(?:\d+[ \t]+)?(?!Year\b)[A-Z][A-Za-z]{1,5}[ \t]+(?:UG|NUFYP)\b",
    re.MULTILINE,
)
_TABLE_END = re.compile(
    r"We highly encourage\b"  # can run on from the last row: "raise to 45We highly"
    r"|^[ \t]*(?:Please plan|Thank you|Kind regards)\b"
    r"|^On .{5,120}? wrote:",
    re.IGNORECASE | re.MULTILINE | re.DOTALL,
)
# Section types as the registrar's enrollment files spell them; emails vary the case.
# "CL" and "Th" have only been seen in emails.
_SECTION_TYPES: dict[str, str] = {
    name.lower(): name
    for name in (
        *("L", "S", "R", "T", "P", "Lb", "PLb", "ChLb", "CLb", "Int", "IS"),
        *("Wsh", "CP", "ClinPract", "OCA", "ActLearn", "CL", "Th"),
    )
} | {
    # Other names seen in emails.
    "chemlab": "ChLb",
    "phlb": "PLb",
    "lab": "Lb",
    "seminar": "S",
    "tutorial": "T",
}
_TYPE = "|".join(sorted(_SECTION_TYPES, key=len, reverse=True))
# Words before a new cap: "1L decrease to 50". Not "raise by 5", which isn't the cap.
_CAP_TO = r"(?:(?:(?i:raised?|increased?|decreased?|reduced?)\s+)?(?i:to)\s+)?"
# "1L" or "1 L", but not "19th", nor "1 T 10:00" or "1 T 2 PM", where T is Tuesday,
# nor "Foundation Math 1 Seminar 9".
_SECTION = re.compile(
    rf"(?<!\S)(?P<index>\d{{1,2}})(?!th)(?:(?P<type>(?i:{_TYPE}))"
    rf"|\s(?=[A-Z])(?!(?i:seminar|tutorial)\s+\d)(?P<spaced>(?i:{_TYPE}))"
    r"(?!\s+\d{1,2}(?:[:.]\d{2}|\s*[AP]M)))"
    rf"(?:\s+{_CAP_TO}(?P<cap>\d+)(?!\S))?(?!\S)"
)
# "R5" for 5R.
_REVERSED_SECTION = re.compile(
    rf"(?<!\S)(?P<type>(?i:{_TYPE}))(?P<index>\d{{1,2}})"
    rf"(?:\s+{_CAP_TO}(?P<cap>\d+)(?!\S))?(?!\S)"
)
# A section written without its type: "2 23" at the end of a capacity row, otherwise
# the only number before the times and rooms.
_BARE_CAPACITY = re.compile(
    rf"\s(?P<index>\d{{1,2}})\s+{_CAP_TO}(?P<cap>\d+)(?:\s+[A-Za-z]+)?$"
)
# "1L increase 13" or "1L raise by 5": the change, or perhaps the new cap.
_CHANGE = re.compile(
    r"\s+(?:(?P<up>raised?|increased?)|decreased?|reduced?)\s+(?P<by>by\s+)?"
    r"(?P<seats>\d+)(?!\S)",
    re.IGNORECASE,
)
# "2W" counts as untyped: the data has it as 2Wsh for LING 371 but 1W as 1P for BBA 499.
_BARE_NUMBER = re.compile(r"(?<!\S)\d{1,2}(?=W?(?!\S))")
_NUMBERED = re.compile(r"(?<!\S)\d{1,2}(?![\d.:])")
_TIMES_AND_ROOMS = re.compile(
    r"\b(?:(?i:online|distant|TBA|TBC)\b|[MTWRF]{1,5}\s+\d)|\d[:.]\d\d"
)
# Kinds whose email is a table of sections.
_TABLE_KINDS = frozenset(
    {
        "capacity",
        "new_sections",
        "schedule",
        "cancellation",
        "instructor",
        "classroom",
    }
)
_UNREAD_LENGTH = 300


@dataclass(frozen=True)
class Change:
    """Seats added, or removed when negative.

    Without ``by`` ("increase 13") the number may instead be the new cap.
    """

    seats: int
    by: bool


@dataclass(frozen=True)
class Unread:
    """Part of an email that is not clear, with what could be read.

    ``section`` is a full id such as 1L when only the new cap is unclear, or a bare
    number when the row leaves out the type. ``fillable``: the enrollment data may
    complete the section, by its number or, without one, as the course's only section.
    """

    text: str
    course: tuple[str, str] | None = None
    section: str | None = None
    cap: int | None = None
    fillable: bool = False
    change: Change | None = None


@dataclass(frozen=True)
class Parsed:
    kind: str
    effective_times: tuple[dt.datetime, ...]
    sections: tuple[Section, ...]
    unread: tuple[Unread, ...] = ()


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
    sections, unread = _sections(body, kind) if listed else ((), ())
    return Parsed(kind, times, sections, unread if kind in _TABLE_KINDS else ())


def fill_in(
    unread: tuple[Unread, ...], enrolled: Mapping[str, Collection[str]]
) -> tuple[tuple[Section, ...], tuple[Unread, ...]]:
    """Complete rows that fit exactly one of the course's enrolled sections.

    Returns the sections found and the rows still unread.
    """
    found: list[Section] = []
    left: list[Unread] = []
    for row in unread:
        if row.course is None or not row.fillable:
            left.append(row)
            continue
        fits = [
            section
            for section in enrolled.get(" ".join(row.course), ())
            if row.section is None or _index(section) == row.section
        ]
        if len(fits) == 1:
            found.append((*row.course, fits[0], row.cap))
        else:
            left.append(row)
    return tuple(found), tuple(left)


def match_types(
    sections: tuple[Section, ...], enrolled: Mapping[str, Collection[str]]
) -> tuple[tuple[Section, ...], tuple[tuple[Section, str], ...]]:
    """Rename sections the email gives another type than the enrollment data.

    The registrar may cancel "1L" when the course only has 1S. A section is renamed when
    exactly one enrolled section has its number, that one is of a similar type (a lab
    missing from the data is not the lecture) and the email doesn't list it too.
    Returns all sections and, for each renamed one, the email's section and the new name.
    """
    listed = {section[:3] for section in sections}
    result: list[Section] = []
    renamed: list[tuple[Section, str]] = []
    for section in sections:
        abbr, number, name, cap = section
        known = enrolled.get(f"{abbr} {number}", ())
        fits = [other for other in known if _index(other) == _index(name)]
        if (
            name not in known
            and len(fits) == 1
            and _family(fits[0]) == _family(name)
            and (abbr, number, fits[0]) not in listed
        ):
            renamed.append((section, fits[0]))
            section = (abbr, number, fits[0], cap)
        result.append(section)
    return tuple(result), tuple(renamed)


def work_out(
    unread: tuple[Unread, ...],
    enrolled: Mapping[str, Mapping[str, int]],
    *,
    ahead: bool,
) -> tuple[dict[Section, int], tuple[Unread, ...]]:
    """New caps that the current ones settle, by section, and the rows still unread.

    "Increase 13" can only mean 53 when the section has 40 seats. When the change is
    not ``ahead``, the data may already include it, so only a rise from 0 is certain.
    """
    caps: dict[Section, int] = {}
    left: list[Unread] = []
    for row in unread:
        if row.course is None or row.section is None or row.change is None:
            left.append(row)
            continue
        now = enrolled.get(" ".join(row.course), {}).get(row.section)
        fits: set[int] = set()
        if now is not None and (ahead or now == 0):
            seats = row.change.seats
            fits.add(now + seats)
            if not row.change.by and (abs(seats) > now) == (seats > 0):
                fits.add(abs(seats))
        if len(fits) == 1 and min(fits) >= 0:
            caps[(*row.course, row.section, None)] = fits.pop()
        else:
            left.append(row)
    return caps, tuple(left)


def _index(section: str) -> str:
    return re.sub(r"\D.*", "", section)


def _family(section: str) -> str:
    """The types the registrar mixes up: labs, or a course's main sections."""
    kind = section.lstrip("0123456789")
    if kind in {"T", "R"}:
        return kind
    return "lab" if kind in {"Lb", "PLb", "ChLb", "CLb"} else "main"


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
    # become the received date. The body may still give it, also when the subject
    # keeps the date of an older email.
    times: tuple[dt.datetime, ...] = ()
    if found := _SUBJECT_FROM.search(subject):
        times = _times(_clean(found["rest"]), received, 1, date_required=True)
    if times and times[0].date() >= received.date():
        return times
    if _SUBJECT_NOW.search(subject):
        return (received,)
    if found := _BODY_FROM.search(text):
        return _times(found["rest"], received, 1, date_required=True) or times
    if _BODY_NOW.search(text):
        return (received,)
    return times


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


def _sections(body: str, kind: str) -> tuple[tuple[Section, ...], tuple[Unread, ...]]:
    text = body.replace("*", "").replace("\r", "").replace("\N{NO-BREAK SPACE}", " ")
    if end := _TABLE_END.search(text):
        text = text[: end.start()]
    rows = {row.start(): row for row in _ROW.finditer(text)}
    starts = sorted({*rows, *(odd.start() for odd in _ODD_ROW.finditer(text))})
    if not starts:
        return (), (Unread(_short(text)),)
    sections: list[Section] = []
    unread: list[Unread] = []
    for start, end_at in zip(starts, [*starts[1:], len(text)], strict=True):
        whole = _short(text[start:end_at])
        row = rows.get(start)
        if row is None:
            unread.append(Unread(whole))
            continue
        course = (
            row["abbr"] or row["bare_abbr"],
            re.sub(r"\s", "", row["number"] or row["bare_number"]),
        )
        found = list(_SECTION.finditer(text, row.end(), end_at))
        if not found:
            times = _TIMES_AND_ROOMS.search(text, row.end(), end_at)
            found = list(
                _REVERSED_SECTION.finditer(
                    text, row.end(), times.start() if times else end_at
                )
            )
        if not found:
            # SeatWatch has no enrollment data for graduate courses.
            if row["level"] is None or row["level"].upper() in {"UG", "NUFYP"}:
                rest = " ".join(text[row.end() : end_at].split())
                unread.append(_unread(whole, course, rest, kind))
            continue
        # The section follows the title. Only a cap comes after it in a capacity row.
        section = found[-1] if kind == "capacity" else found[0]
        written = section["type"] or section["spaced"]
        name = _SECTION_TYPES[written.lower()]
        cap = section["cap"] if kind == "capacity" else None
        if kind == "capacity" and cap is None:
            unread.append(
                Unread(
                    whole,
                    course,
                    f"{section['index']}{name}",
                    change=_change(text, section.end(), end_at),
                )
            )
        sections.append(
            (*course, f"{section['index']}{name}", int(cap) if cap else None)
        )
    return tuple(sections), tuple(unread)


def _change(text: str, start: int, end: int) -> Change | None:
    found = _CHANGE.match(text, start, end)
    if found is None:
        return None
    seats = int(found["seats"])
    return Change(seats if found["up"] else -seats, bool(found["by"]))


def _unread(whole: str, course: tuple[str, str], rest: str, kind: str) -> Unread:
    """A row without a readable section, with what the enrollment data can complete."""
    if kind == "capacity":
        bare = _BARE_CAPACITY.search(rest)
        if bare is None or _NUMBERED.search(rest[: bare.start()]):
            return Unread(whole, course)
        return Unread(whole, course, bare["index"], int(bare["cap"]), fillable=True)
    if times := _TIMES_AND_ROOMS.search(rest):
        rest = rest[: times.start()]
    numbered = _NUMBERED.findall(rest)
    if not numbered:
        return Unread(whole, course, fillable=True)
    bare = _BARE_NUMBER.findall(rest)
    if len(numbered) == len(bare) == 1:
        return Unread(whole, course, bare[0], fillable=True)
    return Unread(whole, course)


def _short(text: str) -> str:
    text = " ".join(text.split())
    if len(text) <= _UNREAD_LENGTH:
        return text
    return text[: _UNREAD_LENGTH - 1].rstrip() + "…"
