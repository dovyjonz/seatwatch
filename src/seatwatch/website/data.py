"""Data access layer for querying enrollment data from the database."""

import logging
from collections.abc import Sequence
from datetime import datetime, timedelta
from itertools import pairwise
from typing import Any, NamedTuple

from seatwatch.availability import is_full, seat_fill
from seatwatch.config import get_timezone
from seatwatch.data.checkpointed_state import CheckpointedStateStore
from seatwatch.data.database_manager import DatabaseManager
from seatwatch.data.instructor_normalization import instructor_identity

from .config import KEY_MAP, get_milestones

logger = logging.getLogger(__name__)

WEBSITE_HISTORY_BUFFER_HOURS = 24


def _parse_registrar_timestamp(value: str) -> datetime:
    """Parse an ISO timestamp into the configured registrar timezone."""
    parsed = datetime.fromisoformat(value)
    timezone = get_timezone()
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone)
    return parsed.astimezone(timezone)


def _minify_keys(obj: Any) -> Any:
    """Recursively replace verbose keys with short versions for smaller JSON output."""
    if isinstance(obj, dict):
        return {KEY_MAP.get(k, k): _minify_keys(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [_minify_keys(item) for item in obj]
    return obj


def _history_indices_in_milestone_window(
    snapshots: list[dict[str, Any]],
    milestones: list[dict[str, str]],
    buffer_hours: int = 1,
) -> set[int] | None:
    """Return snapshot indices inside the milestone window, or None if unfiltered."""
    if not milestones or not snapshots:
        return None

    milestone_times = []
    for m in milestones:
        try:
            time_str = m.get("time", "")
            if time_str:
                milestone_times.append(_parse_registrar_timestamp(time_str))
        except (ValueError, TypeError):
            continue

    if not milestone_times:
        return None

    window_start = min(milestone_times) - timedelta(hours=buffer_hours)
    window_end = max(milestone_times) + timedelta(hours=buffer_hours)
    keep: set[int] = set()
    for idx, snapshot in enumerate(snapshots):
        try:
            ts = _parse_registrar_timestamp(snapshot.get("timestamp", ""))
        except (ValueError, TypeError):
            continue
        if window_start <= ts <= window_end:
            keep.add(idx)

    return keep


def _history_indices_for_website(
    snapshots: list[dict[str, Any]],
    milestones: list[dict[str, str]],
    buffer_hours: int = WEBSITE_HISTORY_BUFFER_HOURS,
) -> set[int] | None:
    """Keep only real observations inside the buffered milestone window."""
    return _history_indices_in_milestone_window(
        snapshots,
        milestones,
        buffer_hours=buffer_hours,
    )


# A run is ``(first, last, enrollment, capacity)``: a section was present at every
# history position in ``first..last`` with constant enrollment and capacity.
_Run = tuple[int, int, int, int]
_AVERAGE_FILL_TOLERANCE = 1e-9


class _SectionRunState(NamedTuple):
    enrollment: int
    capacity: int
    section_type: str
    department: str


class _SectionRun(NamedTuple):
    first: int
    last: int
    state: _SectionRunState


def _chart_runs(runs: Sequence[_SectionRun], first: int, last: int) -> list[_Run]:
    return (
        [
            (
                max(run.first, first),
                min(run.last, last),
                run.state.enrollment,
                run.state.capacity,
            )
            for run in runs
            if run.first <= last and run.last >= first
        ]
        if first <= last
        else []
    )


def _compact_section_history(
    runs: Sequence[_Run], snapshot_indices: Sequence[int]
) -> list[dict[str, Any]]:
    """
    Keep endpoints plus every enrollment/capacity change and its previous point.

    ``runs`` are a section's chronological runs and ``snapshot_indices`` maps a
    history position to its snapshot index.
    """
    if not runs:
        return []

    keep = {
        runs[0][0]: (runs[0][2], runs[0][3]),
        runs[-1][1]: (runs[-1][2], runs[-1][3]),
    }
    for previous, run in pairwise(runs):
        if previous[2:] != run[2:]:
            keep[previous[1]] = (previous[2], previous[3])
            keep[run[0]] = (run[2], run[3])

    return [
        {
            "snapshotIdx": snapshot_indices[position],
            "fill": seat_fill(enrollment, capacity),
            "enrollment": enrollment,
            "capacity": capacity,
        }
        for position, (enrollment, capacity) in sorted(keep.items())
    ]


def _compact_average_history(
    section_runs: Sequence[Sequence[_Run]],
    snapshot_indices: Sequence[int],
) -> list[dict[str, Any]]:
    """
    Build the course-level average fill history from its sections' runs.

    The average only changes where some section starts, stops, or changes a run,
    so it is evaluated once per segment between those boundaries. Keeps endpoints
    plus points where the average changes and the point before each change.
    """
    boundaries = sorted(
        {run[0] for runs in section_runs for run in runs}
        | {run[1] + 1 for runs in section_runs for run in runs}
    )
    cursors = [0] * len(section_runs)
    segments: list[tuple[int, int, float]] = []
    for start, stop in pairwise(boundaries):
        fills: list[float] = []
        for index, runs in enumerate(section_runs):
            cursor = cursors[index]
            while cursor < len(runs) and runs[cursor][1] < start:
                cursor += 1
            cursors[index] = cursor
            # Sections without seats count in no fill, as in averageFill.
            if cursor < len(runs) and runs[cursor][0] <= start and runs[cursor][3] > 0:
                fills.append(runs[cursor][2] / runs[cursor][3])
        if fills:
            segments.append((start, stop - 1, sum(fills) / len(fills)))

    if not segments:
        return []

    keep = {segments[0][0]: segments[0][2], segments[-1][1]: segments[-1][2]}
    for previous, segment in pairwise(segments):
        if abs(segment[2] - previous[2]) > _AVERAGE_FILL_TOLERANCE:
            keep[previous[1]] = previous[2]
            keep[segment[0]] = segment[2]

    return [
        {"snapshotIdx": snapshot_indices[position], "fill": fill}
        for position, fill in sorted(keep.items())
    ]


def _instructor_changed(old: str | None, new: str | None) -> bool:
    """Compare raw strings first so identical names are never tokenized."""
    return old != new and instructor_identity(old) != instructor_identity(new)


_SectionState = tuple[str, int, int, str]


def _append_change_events(
    events_by_course: dict[str, list[dict[str, Any]]],
    timestamp: str,
    *,
    courses: dict[str, Any],
    sections: dict[tuple[str, str], _SectionState],
    changed_courses: dict[str, bool],
    changed_sections: dict[tuple[str, str], _SectionState | None],
) -> None:
    """
    Append structural events for what changed since the previous observation.

    ``changed_courses`` maps each touched course to whether it was present before
    and ``changed_sections`` maps each touched section to its previous state, so
    only touched entries are compared.

    Tracked events: course_added/removed, section_added/removed,
    capacity_changed, instructor_changed.
    """
    for course_code in sorted(changed_courses):
        if course_code in courses and not changed_courses[course_code]:
            events_by_course.setdefault(course_code, []).append(
                {"eventType": "course_added", "snapshotTimestamp": timestamp}
            )
    for course_code in sorted(changed_courses):
        if course_code not in courses and changed_courses[course_code]:
            events_by_course.setdefault(course_code, []).append(
                {"eventType": "course_removed", "snapshotTimestamp": timestamp}
            )

    section_codes_by_course: dict[str, list[str]] = {}
    for course_code, section_code in changed_sections:
        section_codes_by_course.setdefault(course_code, []).append(section_code)

    for course_code in sorted(section_codes_by_course):
        present = course_code in courses
        if not (present and changed_courses.get(course_code, present)):
            continue
        added: list[str] = []
        removed: list[str] = []
        shared: list[str] = []
        for section_code in section_codes_by_course[course_code]:
            old = changed_sections[(course_code, section_code)]
            new = sections.get((course_code, section_code))
            if old is None and new is not None:
                added.append(section_code)
            elif old is not None and new is None:
                removed.append(section_code)
            elif old is not None and new is not None:
                shared.append(section_code)

        events: list[dict[str, Any]] = []
        for section_code in sorted(added):
            events.append(
                {
                    "eventType": "section_added",
                    "sectionCode": section_code,
                    "snapshotTimestamp": timestamp,
                }
            )
        for section_code in sorted(removed):
            events.append(
                {
                    "eventType": "section_removed",
                    "sectionCode": section_code,
                    "snapshotTimestamp": timestamp,
                }
            )
        for section_code in sorted(shared):
            old = changed_sections[(course_code, section_code)]
            new = sections[(course_code, section_code)]
            if old is None:
                continue
            if old[2] != new[2]:
                events.append(
                    {
                        "eventType": "capacity_changed",
                        "sectionCode": section_code,
                        "oldValue": str(old[2]),
                        "newValue": str(new[2]),
                        "snapshotTimestamp": timestamp,
                    }
                )
            if _instructor_changed(old[3], new[3]):
                events.append(
                    {
                        "eventType": "instructor_changed",
                        "sectionCode": section_code,
                        "oldValue": old[3] or "TBA",
                        "newValue": new[3] or "TBA",
                        "snapshotTimestamp": timestamp,
                    }
                )
        if events:
            events_by_course.setdefault(course_code, []).extend(events)


def _checkpointed_semester_data(
    semester: str,
    db: DatabaseManager,
    *,
    minify: bool,
    archive_window: bool,
) -> dict[str, Any]:
    """
    Build the production payload by folding stored change events over one state.

    No full snapshot is reconstructed. The initial checkpoint state is mutated by
    each observation's events, and only the sections and courses an interval
    touched are compared, so the cost follows the number of changes rather than
    snapshots times sections. Sections always belong to a present course because
    the store writes them from a snapshot's courses.
    """
    store = CheckpointedStateStore(db.db_path, initialize=False)
    with db.get_connection() as connection:
        metadata: list[dict[str, Any]] = [
            {
                "id": int(row[0]),
                "timestamp": str(row[1]),
                "overallFill": float(row[2]),
                "lastSeenAt": str(row[3]),
            }
            for row in connection.execute(
                """
                SELECT snapshot_id, observed_at, overall_fill, last_seen_at
                FROM state_snapshot ORDER BY sequence_no
                """
            )
        ]
        section_ids = {
            (str(row[0]), str(row[1])): int(row[2])
            for row in connection.execute(
                """
                SELECT c.course_code, s.section_code, s.section_id
                FROM section_catalog s
                JOIN course_catalog c ON c.course_id = s.course_id
                """
            )
        }

    milestones = get_milestones(semester)
    data: dict[str, Any] = {
        "semester": semester,
        "archived": archive_window,
        "lastReportTime": None,
        "snapshots": metadata,
        "courses": {},
    }
    if not metadata:
        logger.warning("No snapshots found semester=%s", semester)
        return _minify_keys(data) if minify else data

    history_indices = _history_indices_for_website(
        metadata,
        milestones,
        buffer_hours=WEBSITE_HISTORY_BUFFER_HOURS,
    )
    snapshot_indices = range(len(metadata))
    chart_first = (
        min(history_indices, default=len(metadata))
        if history_indices is not None
        else 0
    )
    chart_last = (
        max(history_indices, default=-1)
        if history_indices is not None
        else snapshot_indices[-1]
    )
    # An archived term's first in-window observation is its raw-event baseline.
    event_first, event_last = (
        (chart_first, chart_last) if archive_window else (0, snapshot_indices[-1])
    )

    replay = store.read_state_replay()
    courses = replay.courses
    sections = replay.sections
    events_by_course: dict[str, list[dict[str, Any]]] = {}
    open_runs: dict[tuple[str, str], tuple[int, _SectionRunState]] = {}
    runs: dict[str, dict[str, list[_SectionRun]]] = {}

    def close_run(key: tuple[str, str], last: int) -> None:
        first, state = open_runs.pop(key)
        course_code, section_code = key
        runs.setdefault(course_code, {}).setdefault(section_code, []).append(
            _SectionRun(first, last, state)
        )

    def department_for(code: str) -> str:
        return courses[code][1] or (code.split()[0] if code else "")

    for index, snapshot in enumerate(metadata):
        snapshot_id = snapshot["id"]
        changed_courses: dict[str, bool] = {}
        changed_sections: dict[tuple[str, str], _SectionState | None] = {}
        moved_departments = set()
        if index > 0:
            for row in replay.course_events.get(snapshot_id, ()):
                code = row["course_code"]
                changed_courses.setdefault(code, code in courses)
                if row["event_kind"] == "REMOVE":
                    courses.pop(code, None)
                else:
                    old_department = department_for(code) if code in courses else None
                    courses[code] = (row["new_title"] or "", row["new_department"])
                    if old_department is not None and old_department != department_for(
                        code
                    ):
                        moved_departments.add(code)
            for row in replay.section_events.get(snapshot_id, ()):
                key = (row["course_code"], row["section_code"])
                changed_sections.setdefault(key, sections.get(key))
                if row["event_kind"] == "REMOVE":
                    sections.pop(key, None)
                else:
                    sections[key] = (
                        row["new_section_type"],
                        row["new_enrollment_count"],
                        row["new_capacity_count"],
                        row["new_instructor"],
                    )

        touched = set(changed_sections) if index else set(sections)
        if moved_departments:
            touched.update(key for key in sections if key[0] in moved_departments)
        for key in touched:
            section = sections.get(key)
            state = (
                _SectionRunState(
                    section[1], section[2], section[0], department_for(key[0])
                )
                if section is not None
                else None
            )
            opened = open_runs.get(key)
            if opened is not None:
                if opened[1] == state:
                    continue
                close_run(key, index - 1)
            if state is not None:
                open_runs[key] = (index, state)

        if index > 0:
            _append_change_events(
                events_by_course,
                snapshot["timestamp"],
                courses=courses,
                sections=sections,
                changed_courses=changed_courses,
                changed_sections=changed_sections,
            )
    for key in list(open_runs):
        close_run(key, snapshot_indices[-1])
    data["sectionRuns"] = runs
    data["changeEvents"] = events_by_course
    raw_event_times = {
        metadata[index]["timestamp"] for index in range(event_first + 1, event_last + 1)
    }

    data["lastReportTime"] = metadata[-1]["timestamp"]
    sections_by_course: dict[str, list[tuple[str, _SectionState]]] = {}
    for (course_code, section_code), state in sections.items():
        if course_code in courses:
            sections_by_course.setdefault(course_code, []).append((section_code, state))
    for course_code, (title, _) in courses.items():
        course_data = {
            "department": department_for(course_code),
            "title": title or "",
            "averageFill": 0.0,
            "sections": {},
        }
        chart_runs = []
        for section_code, state in sections_by_course.get(course_code, ()):
            section_type, enrollment, capacity, instructor = state
            section_runs = _chart_runs(
                runs[course_code][section_code], chart_first, chart_last
            )
            chart_runs.append(section_runs)
            course_data["sections"][section_code] = {
                "type": section_type or "",
                "instructor": instructor or "",
                "currentEnrollment": enrollment,
                "currentCapacity": capacity,
                "currentFill": seat_fill(enrollment, capacity),
                "sectionId": section_ids[(course_code, section_code)],
                "history": _compact_section_history(
                    section_runs,
                    snapshot_indices,
                ),
            }
        raw_events = [
            event
            for event in events_by_course.get(course_code, ())
            if event["snapshotTimestamp"] in raw_event_times
        ]
        if raw_events:
            course_data["events"] = raw_events
        course_sections = course_data["sections"]
        # Sections without seats count in neither fill nor fullness.
        with_seats = [
            section
            for section in course_sections.values()
            if section["currentCapacity"] > 0
        ]
        course_data["averageFill"] = (
            sum(section["currentFill"] for section in with_seats) / len(with_seats)
            if with_seats
            else 0.0
        )
        sections_by_type: dict[str, list[bool]] = {}
        for section in with_seats:
            sections_by_type.setdefault(section.get("type", ""), []).append(
                is_full(section["currentEnrollment"], section["currentCapacity"])
            )
        course_data["isFilled"] = any(
            fills and all(fills) for fills in sections_by_type.values()
        )
        course_data["averageHistory"] = _compact_average_history(
            chart_runs,
            snapshot_indices,
        )
        data["courses"][course_code] = course_data

    return _minify_keys(data) if minify else data


def get_semester_data(
    semester: str,
    *,
    minify: bool = True,
    database: DatabaseManager | None = None,
    archive_window: bool = False,
) -> dict[str, Any]:
    """
    Query the database for all course, section, and enrollment data.

    Args:
        semester: Semester name (e.g., "Spring 2026")
        minify: Whether to minify JSON keys for smaller output

    Returns:
        Dictionary with all data needed for the website.
    """
    db = database or DatabaseManager(semester=semester)
    return _checkpointed_semester_data(
        semester,
        db,
        minify=minify,
        archive_window=archive_window,
    )
