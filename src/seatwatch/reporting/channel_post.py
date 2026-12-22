"""Channel posts: one rich message per reported comparison, built from the comparison."""

from collections.abc import Callable
from dataclasses import dataclass
from html import escape

from ..availability import is_full
from ..models import (
    Course,
    CourseChangeDetail,
    EnrollmentComparison,
    EnrollmentSnapshot,
)
from ..registration import derive_priority_state, get_priority_milestones
from ..subscriptions.formatting import (
    COURSE_ADDED,
    COURSE_REMOVED,
    FILLED,
    OPEN_AGAIN,
    OPENED,
    SEATS,
    SECTION_ADDED,
    SECTION_REMOVED,
    ChangeRow,
    CourseChanges,
    change_heading,
    seats_left,
    section_cell,
    table,
    tg_time,
    too_big,
)
from ..utils import get_section_sort_key
from .report_formatter import ReportFormatter

CourseLink = Callable[[str], str | None]
HEADERS = ("Section", "Seats taken", "Left")
OPEN_COURSE_LIMIT = 5
# Same order as the heading: opened, open again, filled, added or removed, capacity.
RANK = {
    OPENED: 0,
    OPEN_AGAIN: 1,
    FILLED: 2,
    SECTION_ADDED: 3,
    SECTION_REMOVED: 3,
    COURSE_ADDED: 3,
    COURSE_REMOVED: 3,
    SEATS: 4,
}
REST_RANK = 5
SOUND = frozenset(RANK) - {SEATS}


@dataclass(frozen=True)
class ChannelPost:
    html: str
    silent: bool
    left_out: int = 0  # courses left out so the post fits one message


def fit(compose: Callable[[int], str], count: int) -> int:
    """The most items, up to ``count``, whose ``compose`` output fits one message."""
    low, high = 0, count
    while low < high:
        middle = (low + high + 1) // 2
        if too_big(compose(middle)):
            high = middle - 1
        else:
            low = middle
    return low


def _sections(count: int) -> str:
    return f"{count} section{'s' * (count != 1)}"


def _courses(count: int) -> str:
    return f"{count} more course{'s' * (count != 1)}"


def _left(enrollment: int, capacity: int) -> str:
    left = seats_left(enrollment, capacity)
    return f"<b>{left}</b>" if left == "Full" else left


def _row(rank_kind: str | None, sort_key: tuple, cells, label: str) -> ChangeRow:
    rank = RANK[rank_kind] if rank_kind else REST_RANK
    return ChangeRow(rank, rank_kind, sort_key, tuple(cells), label)


def _modified_row(code: str, change, course: Course) -> ChangeRow | None:
    section = course.sections.get(change.section_id)
    if section is None or not ReportFormatter.has_reportable_section_change(change):
        return None
    prev_cap, cap = change.previous_capacity or 0, section.capacity
    prev_en, enrolled = change.previous_enrollment or 0, section.enrollment
    kind = None
    if prev_cap <= 0 < cap:
        kind, taken = OPENED, f"{enrolled}/{cap}, opened"
    else:
        notes = []
        if enrolled != prev_en:
            notes.append(f"{enrolled - prev_en:+d}")
        if cap != prev_cap:
            notes.append(f"was {prev_cap} seats")
        taken = (
            f"{enrolled}/{cap} ({', '.join(notes)})" if notes else f"{enrolled}/{cap}"
        )
        if cap <= 0 < prev_cap:
            kind = SEATS
        elif is_full(prev_en, prev_cap) and not is_full(enrolled, cap):
            kind = OPEN_AGAIN
        elif is_full(enrolled, cap) and not is_full(prev_en, prev_cap):
            kind = FILLED
        elif cap != prev_cap:
            kind = SEATS
    return _row(
        kind,
        get_section_sort_key(section.section_id, section.section_type),
        (
            section_cell(section.section_id, section.instructor),
            taken,
            _left(enrolled, cap),
        ),
        f"{code} {section.section_id}",
    )


def _changed_rows(change: CourseChangeDetail, course: Course) -> list[ChangeRow]:
    code = change.course_code
    rows = [
        _row(
            SECTION_ADDED,
            get_section_sort_key(s.section_id, s.section_type),
            (
                section_cell(s.section_id, s.instructor),
                f"{s.enrollment}/{s.capacity}, new",
                _left(s.enrollment, s.capacity),
            ),
            f"{code} {s.section_id}",
        )
        for s in change.added_sections
    ]
    rows += [
        _row(
            SECTION_REMOVED,
            get_section_sort_key(s.section_id, s.section_type),
            (section_cell(s.section_id, s.instructor), "Removed", ""),
            f"{code} {s.section_id}",
        )
        for s in change.removed_sections
    ]
    rows += [
        row
        for modified in change.modified_sections
        if (row := _modified_row(code, modified, course))
    ]
    return sorted(rows, key=lambda row: (row.rank, row.sort_key))


def course_title(course: Course, course_link: CourseLink | None) -> str:
    code = course.course_code
    url = course_link(code) if course_link else None
    linked = f'<a href="{escape(url)}">{escape(code)}</a>' if url else escape(code)
    title = escape(course.course_title or "")
    return f"{linked} {title}" if title else linked


def _change_courses(
    comparison: EnrollmentComparison,
    current: EnrollmentSnapshot,
    course_link: CourseLink | None,
) -> list[CourseChanges]:
    courses: list[CourseChanges] = []
    for course in comparison.new_courses:
        cells = ("", f"New, {_sections(len(course.sections))}", "")
        row = _row(COURSE_ADDED, (), cells, course.course_code)
        title = course_title(course, course_link)
        courses.append(CourseChanges(course.course_code, title, [row]))
    for course in comparison.removed_courses:
        # A removed course has nothing left to watch, so its code isn't a link.
        row = _row(COURSE_REMOVED, (), ("", "Removed", ""), course.course_code)
        courses.append(
            CourseChanges(course.course_code, course_title(course, None), [row])
        )
    for change in comparison.changed_courses:
        course = current.courses.get(change.course_code)
        if course and (rows := _changed_rows(change, course)):
            title = course_title(course, course_link)
            courses.append(CourseChanges(change.course_code, title, rows))
    courses.sort(key=lambda course: (course.rank, course.code))
    return courses


def cohort_prefix(semester: str, at: str) -> str:
    """The slot open at a moment, as footers start: "P1, Y4+. "."""
    priority = derive_priority_state(get_priority_milestones(semester), at=at)
    gate = priority["current"] if priority else None
    if not gate:
        return ""
    label = "all years" if gate["label"] == "ALL" else gate["label"]
    return escape(f"P{gate['priority']}, {label}. ")


def seats_footer(current: EnrollmentSnapshot) -> str:
    cohort = cohort_prefix(current.semester, current.timestamp)
    return f"<footer>{cohort}Seats as of {tg_time(current.timestamp)}</footer>"


def _rows(courses: list[CourseChanges]) -> list[tuple[str, ...]]:
    return [
        cells
        for course in courses
        for cells in [(course.title,), *(row.cells for row in course.rows)]
    ]


def _compose(
    heading: str,
    main: list[CourseChanges],
    folded: list[CourseChanges],
    left_out: int,
    footer: str,
) -> str:
    html = f"<h4>{escape(heading)}</h4>"
    if main:
        html += table(HEADERS, _rows(main), group_tag="th", right_from=2)
    if folded:
        html += (
            f"<details><summary>Seat changes in {_courses(len(folded))}</summary>"
            + table(HEADERS, _rows(folded), group_tag="th", right_from=2)
            + "</details>"
        )
    if left_out:
        html += f"<p>Seat changes in {_courses(left_out)} are on the site.</p>"
    return html + footer


def render_channel_post(
    comparison: EnrollmentComparison,
    current: EnrollmentSnapshot,
    course_link: CourseLink | None = None,
) -> ChannelPost:
    """One post for one comparison: important courses first, the rest folded.

    ``course_link`` maps a course code to its watch link, or None to leave it plain.
    """
    courses = _change_courses(comparison, current, course_link)
    if not courses:
        raise ValueError("A channel post needs at least one reportable change")
    heading = change_heading(courses)
    footer = seats_footer(current)
    silent = not any(row.kind in SOUND for c in courses for row in c.rows)
    fold = sum(course.rank == REST_RANK for course in courses) > OPEN_COURSE_LIMIT

    def compose(kept: int) -> str:
        shown = courses[:kept]
        main = [c for c in shown if not fold or c.rank < REST_RANK]
        folded = [c for c in shown if fold and c.rank == REST_RANK]
        return _compose(heading, main, folded, len(courses) - kept, footer)

    # Courses are ordered by importance, so leave out from the end until it fits.
    kept = fit(compose, len(courses))
    return ChannelPost(compose(kept), silent, len(courses) - kept)
