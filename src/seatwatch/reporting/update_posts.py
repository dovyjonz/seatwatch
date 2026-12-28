"""Channel posts about priorities, forecasts, professors and registration dates.

Pure rendering: each function compares the last announced state with the current one
and returns a post, or None when a reader would see no difference. They follow the
seat posts: a heading, course rows with a watch link, the rest folded, a footer.
"""

from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from datetime import datetime
from html import escape
from string import ascii_letters
from typing import Any
from zoneinfo import ZoneInfo

from ..availability import is_full
from ..control.announcements import GREETING, is_public
from ..control.intake import LABELS, short_time
from ..control.store import Announcement
from ..data.instructor_normalization import clean_instructor_text, instructor_identity
from ..forecast import SLOTS
from ..forecast.read import slot_probability
from ..models import EnrollmentSnapshot
from ..priorities.rules import Rule
from ..subscriptions.formatting import professor_name, section_cell, table, tg_time
from ..subscriptions.models import SubscriptionTarget
from ..utils import get_section_sort_key
from .channel_post import (
    OPEN_COURSE_LIMIT,
    ChannelPost,
    CourseLink,
    cohort_prefix,
    course_title,
    fit,
    seats_footer,
)

# A smaller move in the chance of being full is not worth a row.
MIN_CHANCE_CHANGE = 10
REQUISITES = (
    ("prereq", "Prerequisites"),
    ("coreq", "Corequisites"),
    ("antireq", "Antirequisites"),
)

# {course: {section: {slot: chance of being full, 0 to 1}}}
Chances = dict[str, dict[str, dict[str, float]]]
# {course: {section: professor as the registrar writes it}}
Professors = dict[str, dict[str, str]]


Targets = Collection[SubscriptionTarget]


def _parts(code: str) -> set[str]:
    """The codes of a cross-listed course, which the registrar's sources mix."""
    return {part.strip() for part in code.split("/")}


def _watched(targets: Targets | None, code: str, section_id: str | None = None) -> bool:
    """Whether a reader watches a section, or anything in a course without one.

    A bare number, from an email without the section type, fits every type.
    """
    return targets is None or any(
        _parts(target.course_code) & _parts(code)
        and (
            target.is_course
            or not section_id
            or target.section_code == section_id
            or (
                section_id.isdigit()
                and (target.section_code or "").rstrip(ascii_letters) == section_id
            )
        )
        for target in targets
    )


def _unbroken(slot: str) -> str:
    """A slot that stays on one line: phones break "P1 Y2" in a narrow column."""
    return escape(slot).replace(" ", "\N{NO-BREAK SPACE}")


def _courses(count: int, more: bool = False) -> str:
    return f"{count} {'more ' * more}course{'s' * (count != 1)}"


def _post[T](
    heading: str,
    items: Sequence[T],
    body: Callable[[Sequence[T]], str],
    *,
    noun: str,
    footer: str,
    silent: bool = False,
    intro: str = "",
) -> ChannelPost:
    """The first courses open, the rest folded, and as many as fit one message."""

    def compose(kept: int) -> str:
        html = f"<h4>{escape(heading)}</h4>{intro}"
        if shown := items[: min(kept, OPEN_COURSE_LIMIT)]:
            html += body(shown)
        if folded := items[OPEN_COURSE_LIMIT:kept]:
            html += (
                f"<details><summary>{noun} in {_courses(len(folded), more=True)}"
                f"</summary>{body(folded)}</details>"
            )
        if left_out := len(items) - kept:
            html += f"<p>{noun} in {_courses(left_out, more=True)} left out.</p>"
        return html + footer

    kept = fit(compose, len(items))
    return ChannelPost(compose(kept), silent, len(items) - kept)


def _section_table(
    headers: Sequence[str], courses: Sequence[list[tuple[str, ...]]], right_from: int
) -> str:
    rows = [row for course in courses for row in course]
    return table(headers, rows, group_tag="th", right_from=right_from)


# Priority list


def _cohorts(rules: Iterable[tuple]) -> str:
    """Rules as text, grouped by year: "Y3, Y4 SCAI, SSH; undeclared SSH"."""
    by_year: dict[int, set[str]] = {}
    for school, major, year, undeclared in rules:
        name = f"undeclared {school}" if undeclared else major or school
        by_year.setdefault(year or 0, set()).add(name or "all students")
    years_by_names: dict[tuple[str, ...], list[str]] = {}
    for year, names in sorted(by_year.items(), key=lambda item: item[0] or 9):
        label = f"Y{year}{'+' * (year == 5)}" if year else ""
        years_by_names.setdefault(tuple(sorted(names, key=str.casefold)), []).append(
            label
        )
    return "; ".join(
        f"{', '.join(filter(None, years))} {', '.join(names)}".strip()
        if all(years)
        else ", ".join(names)
        for names, years in years_by_names.items()
    )


def _rounds(course: Mapping[str, Any] | None) -> list[set[tuple]]:
    """Rules by round; the list's fourth tier shares round three."""
    rounds: list[set[tuple]] = [set(), set(), set()]
    tiers: list[list[Rule]] = course["tiers"] if course else []
    for index, tier in enumerate(tiers):
        rounds[min(index, 2)] |= {
            (rule["school"], rule["major"], rule["year"], rule["undeclared"])
            for rule in tier
        }
    return rounds


def _priority_lines(
    old: Mapping[str, Any] | None, new: Mapping[str, Any]
) -> tuple[int, list[str]]:
    """The size of a course's change and its lines of text."""
    size, lines = 0, []
    # Equal source text means only our parser changed, not the registrar's list.
    if old is None or old["rawTiers"] != new["rawTiers"]:
        for number, (before, after) in enumerate(
            zip(_rounds(old), _rounds(new), strict=True), start=1
        ):
            added, removed = after - before, before - after
            size += len(added) + len(removed)
            if added:
                lines.append(escape(f"P{number} added: {_cohorts(added)}"))
            if removed:
                lines.append(escape(f"P{number} removed: {_cohorts(removed)}"))
        if new["permission"] != bool(old and old["permission"]):
            size += 1
            text = "Now needs" if new["permission"] else "No longer needs"
            lines.append(f"{text} permission")
    if old is not None:
        for key, name in REQUISITES:
            if old[key] != new[key]:
                verb = (
                    "added"
                    if not old[key]
                    else "removed"
                    if not new[key]
                    else "changed"
                )
                size += 1
                lines.append(f"{name} {verb}")
    return size, lines


def render_priority_post(
    old: Mapping[str, Any],
    new: Mapping[str, Any],
    *,
    semester: str,
    found_at: str | None,
    course_link: CourseLink | None = None,
    targets: Targets | None = None,
    reader_slot: Callable[[Mapping[str, Any], str], str | None] | None = None,
) -> ChannelPost | None:
    """Every course whose priorities or requisites changed, largest change first.

    ``reader_slot`` words a reader's slot for a course in a list, as HTML, or None
    when it is unknown. The copy then makes a sound only if a slot changed.
    """
    before, after = old, new
    moved = reader_slot is None
    changes: list[tuple[int, str, str]] = []
    old = {code: course for code, course in old.items() if _watched(targets, code)}
    new = {code: course for code, course in new.items() if _watched(targets, code)}

    def add(size: int, code: str, title: str, lines: list[str], linked: bool) -> None:
        nonlocal moved
        if reader_slot is not None:
            was, now = reader_slot(before, code), reader_slot(after, code)
            if was is None or now is None or was != now:
                moved = True
            if now is not None and was == now:
                lines = [f"Your slot is still {now}", *lines]
            elif now is not None:
                start = f"was {was}, now " if was is not None else ""
                lines = [f"Your slot: {start}{now}", *lines]
        # Lines, not a table: cohort lists are long and have to wrap on a phone.
        url = course_link(code) if course_link and linked else None
        name = f'<a href="{escape(url)}">{escape(code)}</a>' if url else escape(code)
        head = f"<b>{f'{name} {escape(title)}'.strip()}</b>"
        changes.append((size, code, f"<p>{'<br>'.join([head, *lines])}</p>"))

    for code in old.keys() - new.keys():
        add(1, code, old[code]["title"], ["Removed from the list"], False)
    for code, course in new.items():
        size, lines = _priority_lines(old.get(code), course)
        if code not in old:
            size, lines = size + 1, ["Added to the list", *lines]
        if lines:
            add(size, code, course["title"], lines, True)
    if not changes:
        return None
    changes.sort(key=lambda change: (-change[0], change[1]))
    where = changes[0][1] if len(changes) == 1 else _courses(len(changes))
    footer = ""
    if found_at:
        cohort = cohort_prefix(semester, found_at)
        footer = f"<footer>{cohort}Found {tg_time(found_at)}</footer>"
    return _post(
        f"Priority list changed for {where}",
        changes,
        lambda part: "".join(html for _, _, html in part),
        noun="Priority changes",
        footer=footer,
        silent=not moved,
    )


# Forecast


def forecast_chances(forecast: Mapping[str, Any]) -> Chances:
    """The chance that each section is full at each slot, live values first."""
    return {
        code: {
            section_id: {
                slot: p
                for slot in SLOTS
                if (p := slot_probability(section, slot)) is not None
            }
            for section_id, section in course["sections"].items()
        }
        for code, course in forecast["courses"].items()
    }


def _percent(p: float) -> int:
    return round(p * 100)


def render_forecast_post(
    old: Chances,
    forecast: Mapping[str, Any],
    *,
    upcoming: list[str],
    current: EnrollmentSnapshot,
    course_link: CourseLink | None = None,
    targets: Targets | None = None,
    reader_slots: Callable[[str], Collection[str]] | None = None,
    hint: str = "",
) -> ChannelPost | None:
    """Sections whose chance of being full moved most, at slots still to open.

    Sections without free seats now are left out: seat posts already say so.
    With ``targets`` only watched sections count, and no change means no post.
    ``reader_slots`` gives the slots a reader may use for a course; others don't count.
    ``hint`` is a line for the reader above the footer.
    """
    if not upcoming:
        return None
    changes: list[tuple[int, str, list[tuple[str, ...]]]] = []
    for code, sections in forecast_chances(forecast).items():
        course = current.courses.get(code)
        if course is None:
            continue
        slots = upcoming
        if reader_slots is not None:
            own = reader_slots(code)
            slots = [slot for slot in upcoming if slot in own]
        if not slots:
            continue
        moves: list[tuple[int, tuple, tuple[str, ...]]] = []
        for section_id, chances in sections.items():
            before = old.get(code, {}).get(section_id)
            section = course.sections.get(section_id)
            if (
                not _watched(targets, code, section_id)
                or before is None
                or section is None
                or section.capacity <= 0
                or is_full(section.enrollment, section.capacity)
            ):
                continue
            # The slot with the largest move; the earliest of equals.
            slot = max(
                slots,
                key=lambda s: abs(_percent(chances[s]) - _percent(before[s])),
            )
            was, now = _percent(before[slot]), _percent(chances[slot])
            if abs(now - was) >= MIN_CHANCE_CHANGE:
                cells = (
                    section_cell(section_id, section.instructor),
                    _unbroken(slot),
                    f"{was}%",
                    f"<b>{now}%</b>",
                )
                key = get_section_sort_key(section_id, section.section_type)
                moves.append((abs(now - was), key, cells))
        if moves:
            moves.sort(key=lambda move: (-move[0], move[1]))
            rows = [(course_title(course, course_link),), *(m[2] for m in moves)]
            changes.append((moves[0][0], code, rows))
    if targets is not None and not changes:
        return None
    changes.sort(key=lambda change: (-change[0], change[1]))

    as_of = forecast.get("asOf")
    footer = (
        f"{cohort_prefix(current.semester, as_of['snapshotAt'])}"
        f"Seats as of {tg_time(as_of['snapshotAt'])}"
        if as_of
        else f"Made {tg_time(forecast['builtAt'])}"
    )
    return _post(
        f"Forecast updated after {as_of['slot']} opened"
        if as_of
        else "New registration forecast",
        changes,
        lambda part: _section_table(
            ("Section", "Slot", "Was", "Now"), [rows for _, _, rows in part], 2
        ),
        noun="Forecast changes",
        footer=(f"<p>{escape(hint)}</p>" if hint else "")
        + f"<footer>{footer}</footer>",
        silent=True,
        intro="<p>Estimated chance that a section is full when a slot opens.</p>"
        if changes
        else "<p>No open section's chance of being full changed by "
        f"{MIN_CHANCE_CHANGE} points or more.</p>",
    )


# Professors


def section_professors(current: EnrollmentSnapshot) -> Professors:
    return {
        code: {
            section_id: section.instructor or ""
            for section_id, section in course.sections.items()
        }
        for code, course in current.courses.items()
    }


def _professors(was: str, now: str) -> tuple[str, str]:
    """Surnames, or full names when the surnames are the same."""
    short = professor_name(was), professor_name(now)
    if short[0] == short[1]:
        short = clean_instructor_text(was), clean_instructor_text(now)
    before, after = (escape(name or "Not assigned") for name in short)
    return before, f"<b>{after}</b>"


def render_professors_post(
    old: Professors,
    current: EnrollmentSnapshot,
    course_link: CourseLink | None = None,
    targets: Targets | None = None,
    slot_note: Callable[[list[str]], str] | None = None,
) -> ChannelPost | None:
    """Sections whose professor changed. New sections are in the seat posts."""
    changes: list[list[tuple[str, ...]]] = []
    labels: list[str] = []
    codes: list[str] = []
    for code, course in sorted(current.courses.items()):
        rows = []
        for section in sorted(
            course.sections.values(),
            key=lambda s: get_section_sort_key(s.section_id, s.section_type),
        ):
            was = old.get(code, {}).get(section.section_id)
            now = section.instructor or ""
            if not _watched(targets, code, section.section_id):
                continue
            if was is None or instructor_identity(was) == instructor_identity(now):
                continue
            rows.append((escape(section.section_id), *_professors(was, now)))
            labels.append(f"{code} {section.section_id}")
        if rows:
            changes.append([(course_title(course, course_link),), *rows])
            codes.append(code)
    if not changes:
        return None
    return _post(
        f"Professor changed in {labels[0]}"
        if len(labels) == 1
        else f"Professors changed in {len(labels)} sections",
        changes,
        lambda part: _section_table(("Section", "Was", "Now"), part, 3),
        noun="Professor changes",
        footer=(slot_note(codes) if slot_note else "") + seats_footer(current),
    )


# Registration dates


def render_dates_post(
    old: Mapping[str, str],
    new: Mapping[str, str],
    *,
    semester: str,
    concerns: Callable[[str], bool] | None = None,
) -> ChannelPost | None:
    """Slots and deadlines whose time changed. Values are aware ISO times.

    ``concerns`` leaves out dates that don't affect the reader.
    """
    if old == new:
        return None

    def moment(times: Mapping[str, str], name: str) -> datetime:
        return datetime.fromisoformat(times[name])

    names = sorted(
        (
            name
            for name in old.keys() | new.keys()
            if old.get(name) != new.get(name) and (concerns is None or concerns(name))
        ),
        key=lambda name: moment(new if name in new else old, name),
    )
    if not names:
        return None
    rows = [
        (
            _unbroken(name),
            tg_time(old[name]) if name in old else "Not set",
            f"<b>{tg_time(new[name])}</b>" if name in new else "Removed",
        )
        for name in names
    ]
    heading = f"{escape(semester)} registration dates changed"
    html = f"<h4>{heading}</h4>" + table(("Date", "Was", "Now"), rows)
    return ChannelPost(html, silent=False)


# Registrar emails


def render_email_post(
    email: Announcement,
    *,
    tz: ZoneInfo,
    current: EnrollmentSnapshot | None,
    course_link: CourseLink | None = None,
    targets: Targets | None = None,
    slot_note: Callable[[list[str]], str] | None = None,
) -> ChannelPost | None:
    """A registrar email sent to all students: what changes, from when, and where.

    With ``targets`` only emails about watched sections count, and a postponement,
    which concerns everyone.
    """
    if not is_public(email.subject, email.excerpt):
        return None
    listed = {
        part: course
        for code, course in (current.courses if current else {}).items()
        for part in _parts(code)
    }

    def in_force(code: str, section_id: str, seats: int | None) -> bool:
        """A new seat count the registrar's file already shows."""
        course = listed.get(code)
        section = course.sections.get(section_id) if course else None
        return section is not None and seats == section.capacity

    if email.sections and all(
        in_force(f"{abbr} {number}", section, seats)
        for abbr, number, section, seats in email.sections
    ):
        return None
    sections = [
        (f"{abbr} {number}", section, seats)
        for abbr, number, section, seats in email.sections
        if _watched(targets, f"{abbr} {number}", section)
    ]
    if targets is not None and not sections and email.kind != "postponed":
        return None
    courses: dict[str, list[tuple[str, ...]]] = {}
    for code, section_id, seats in sections:
        course = listed.get(code)
        if code not in courses:
            title = course_title(course, course_link) if course else escape(code)
            courses[code] = [(title,)]
        section = course.sections.get(section_id) if course else None
        name = section_cell(section_id, section.instructor if section else None)
        clear = not (section_id == "" or section_id.isdigit())
        if not clear:
            name = f"Section {section_id}" if section_id else "Section not clear"
        if email.kind == "capacity":
            was = str(section.capacity) if section else ""
            row = (name, was, f"<b>{seats}</b>" if seats is not None else "see email")
        else:
            row = (name if clear else f"{name}, see the registrar's email",)
        courses[code].append(row)

    heading = LABELS[email.kind]
    # A postponement or notice can mean several things by its time, so quote it.
    if email.effective_times and email.kind not in ("postponed", "notice"):
        times = [short_time(at.astimezone(tz)) for at in email.effective_times]
        heading += f" from {'; '.join(times)}"
    intro = ""
    if not sections:
        # Nothing readable in a table, so quote the email itself.
        intro = f"<p><b>{escape(email.subject.strip())}</b></p>"
        text, greeted = GREETING.subn("", email.excerpt)
        if greeted and text:
            intro += f"<p>{escape(text)}</p>"
    elif email.kind in ("schedule", "classroom"):
        what = "times" if email.kind == "schedule" else "rooms"
        intro = f"<p>The new {what} are in the registrar's email.</p>"

    def body(part: Sequence[list[tuple[str, ...]]]) -> str:
        if email.kind == "capacity":
            return _section_table(("Section", "Seats now", "New"), part, 1)
        return "".join(
            f"<p><b>{title}</b><br>{'<br>'.join(row[0] for row in rows)}</p>"
            for (title,), *rows in part
        )

    return _post(
        heading,
        list(courses.values()),
        body,
        noun="Changes",
        footer=(slot_note(list(courses)) if slot_note else "")
        + f"<footer>Registrar email, {tg_time(email.received_at.astimezone(tz))}</footer>",
        intro=intro,
    )
