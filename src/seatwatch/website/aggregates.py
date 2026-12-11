"""Build summary seat totals from the folded section histories."""

from bisect import bisect_left, bisect_right
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import accumulate
from operator import itemgetter
from typing import Any

from seatwatch.availability import (
    SECTION_TYPE_NAMES,
    calculate_availability,
    normalize_section_type,
)

from .data import (
    WEBSITE_HISTORY_BUFFER_HOURS,
    _parse_registrar_timestamp,
    _SectionRun,
    _SectionRunState,
)

_SPARK_POINTS = 24


@dataclass(frozen=True, slots=True)
class _Seats:
    enrolled: int = 0
    capacity: int = 0
    sections: int = 0
    full_sections: int = 0

    @classmethod
    def section(cls, enrolled: int, capacity: int) -> "_Seats":
        return cls(enrolled, capacity, 1, int(enrolled >= capacity))

    def __add__(self, other: "_Seats") -> "_Seats":
        return _Seats(
            self.enrolled + other.enrolled,
            self.capacity + other.capacity,
            self.sections + other.sections,
            self.full_sections + other.full_sections,
        )

    def __sub__(self, other: "_Seats") -> "_Seats":
        return _Seats(
            self.enrolled - other.enrolled,
            self.capacity - other.capacity,
            self.sections - other.sections,
            self.full_sections - other.full_sections,
        )

    def counts(self) -> dict[str, int]:
        return {"enrolled": self.enrolled, "capacity": self.capacity}

    def totals(self) -> dict[str, int]:
        return {
            **self.counts(),
            "sections": self.sections,
            "fullSections": self.full_sections,
        }


type _Timeline = list[tuple[datetime, _Seats]]


def _at(timeline: _Timeline, when: datetime) -> _Seats:
    index = bisect_right(timeline, when, key=itemgetter(0)) - 1
    return timeline[index][1] if index >= 0 else _Seats()


def _timeline(deltas: dict[datetime, _Seats]) -> _Timeline:
    times = sorted(deltas)
    return list(zip(times, accumulate(deltas[time] for time in times), strict=True))


def _section_at(history: list[_SectionRun], snapshot: int) -> _SectionRunState | None:
    index = bisect_right(history, snapshot, key=lambda run: run.first) - 1
    if index >= 0 and snapshot <= history[index].last:
        return history[index].state
    return None


def _course_totals(
    course: dict[str, Any],
    runs: dict[str, list[_SectionRun]],
    slot_start: int,
    slot_ends: list[int],
) -> dict[str, Any]:
    availability = course["availability"]
    limiting_type = next(iter(availability["limitingTypes"]), None)
    limiting = next(
        (item for item in availability["types"] if item["type"] == limiting_type), {}
    )
    full_by = -1
    for index, end in enumerate(slot_ends):
        sections = {}
        for code, run in runs.items():
            state = _section_at(run, end)
            if state is not None:
                sections[code] = {
                    "type": state.section_type,
                    "currentEnrollment": state.enrollment,
                    "currentCapacity": state.capacity,
                }
        if sections and calculate_availability(sections)["available"] == 0:
            full_by = index
            break
    return {
        "enrolled": limiting.get("enrollment", 0),
        "capacity": limiting.get("capacity", 0),
        "left": availability["available"],
        "limitingType": limiting_type,
        "atSlotStart": (
            sum(
                state.enrollment
                for run in runs.values()
                if (state := _section_at(run, slot_start)) is not None
                and normalize_section_type(state.section_type) == limiting_type
            )
            if slot_start >= 0 and limiting_type is not None
            else None
        ),
        "fullBy": full_by,
    }


def _slot_recap(
    semester: _Timeline,
    slots: list[datetime],
    observed_slot_ends: list[datetime],
    filled: list[int],
    observations: list[datetime],
) -> list[dict[str, Any]]:
    if not observations:
        return []
    first_observation = observations[0]
    recap = []
    for index, end in enumerate(observed_slot_ends):
        start = slots[index]
        split = min(start + timedelta(minutes=5), end)
        first_in_window = bisect_left(observations, start)
        first_five = (
            _at(semester, split).enrolled - _at(semester, start).enrolled
            if first_observation <= start
            and first_in_window < len(observations)
            and observations[first_in_window] <= split
            else None
        )
        rest_start = max(split, first_observation)
        rest = (
            _at(semester, end).enrolled - _at(semester, rest_start).enrolled
            if rest_start <= end
            else 0
        )
        recap.append(
            {
                "slotIndex": index,
                "takenFirst5m": first_five,
                "takenRest": rest,
                "filled": filled[index],
            }
        )
    return recap


def _spark_times(
    slots: list[datetime],
    term_end: datetime | None,
    day_start: datetime | None,
    as_of: datetime | None,
    archived: bool,
) -> list[datetime] | None:
    if archived or (as_of is not None and term_end is not None and as_of >= term_end):
        return [*slots[1:], term_end] if slots and term_end is not None else []
    if day_start is None or as_of is None:
        return None
    start = min(day_start, as_of)
    return [
        start + (as_of - start) * index / (_SPARK_POINTS - 1)
        for index in range(_SPARK_POINTS)
    ]


def _spark(timeline: _Timeline, times: list[datetime] | None) -> list[int]:
    if times is None:
        return [0] * _SPARK_POINTS
    samples = [_at(timeline, time) for time in times]
    return [
        round(100 * seats.enrolled / seats.capacity) if seats.capacity else 0
        for seats in samples
    ]


def build_summary_aggregates(
    *,
    courses: dict[str, dict[str, Any]],
    summary_courses: dict[str, dict[str, Any]],
    milestones: list[dict[str, Any]],
    snapshot_timestamps: list[str],
    as_of_text: str | None,
    section_runs: dict[str, dict[str, list[_SectionRun]]],
    archived: bool,
) -> dict[str, Any]:
    """Aggregate the change points once, then look up the milestone and spark values."""
    milestone_times = [_parse_registrar_timestamp(item["time"]) for item in milestones]
    slots = [
        time
        for time, item in zip(milestone_times, milestones, strict=True)
        if item["kind"] == "slot"
    ]
    deadlines = [
        time
        for time, item in zip(milestone_times, milestones, strict=True)
        if item["kind"] == "deadline"
    ]
    term_end = None
    if deadlines:
        term_end = deadlines[-1] + timedelta(days=1)
    elif slots:
        term_end = slots[-1] + timedelta(days=7)

    dates = [_parse_registrar_timestamp(text) for text in snapshot_timestamps]
    history_times = dates
    if milestone_times:
        buffer = timedelta(hours=WEBSITE_HISTORY_BUFFER_HOURS)
        first, last = milestone_times[0] - buffer, milestone_times[-1] + buffer
        history_times = [time for time in dates if first <= time <= last]
    as_of = _parse_registrar_timestamp(as_of_text) if as_of_text is not None else None
    first_observation = dates[0] if dates else None
    opened = bisect_right(slots, as_of) if as_of is not None else 0
    open_slot_start = slots[opened - 1] if opened else None

    def covered(when: datetime) -> bool:
        return (
            first_observation is not None
            and as_of is not None
            and first_observation <= when <= as_of
        )

    def iso(time: datetime | None) -> str | None:
        return time.isoformat() if time is not None else None

    day_start = None
    if as_of is not None:
        first_slot_today = next(
            (slot for slot in slots if slot.date() == as_of.date()), None
        )
        day_start = (
            first_slot_today - timedelta(hours=1)
            if first_slot_today is not None
            else as_of.replace(hour=8, minute=0, second=0, microsecond=0)
        )

    recap_ends = [*slots[1:opened], as_of] if opened and as_of is not None else []
    full_by_ends = slots[1:] + ([term_end] if term_end is not None else [])
    slot_start_index = (
        bisect_right(dates, open_slot_start) - 1 if open_slot_start is not None else -1
    )
    slot_end_indices = [bisect_right(dates, end) - 1 for end in full_by_ends[:opened]]
    filled = [0] * opened
    semester_deltas: defaultdict[datetime, _Seats] = defaultdict(_Seats)
    department_deltas: defaultdict[str, defaultdict[datetime, _Seats]] = defaultdict(
        lambda: defaultdict(_Seats)
    )
    for histories in section_runs.values():
        for history in histories.values():
            filled_slots = set()
            previous = None
            for run in history:
                state = run.state
                time = dates[run.first]
                seats = _Seats.section(state.enrollment, state.capacity)
                deltas = department_deltas[state.department]
                deltas[time] += seats
                semester_deltas[time] += seats
                if run.last + 1 < len(dates):
                    stop = dates[run.last + 1]
                    deltas[stop] -= seats
                    semester_deltas[stop] -= seats
                if (
                    previous is not None
                    and previous.last + 1 == run.first
                    and previous.state.enrollment < previous.state.capacity
                    and seats.full_sections
                ):
                    index = bisect_left(slots, time) - 1
                    if 0 <= index < opened:
                        filled_slots.add(index)
                previous = run
            for index in filled_slots:
                filled[index] += 1

    department_current: defaultdict[str, _Seats] = defaultdict(_Seats)
    for code, course in courses.items():
        current = _Seats()
        for section in course["sections"].values():
            current += _Seats.section(
                section["currentEnrollment"], section["currentCapacity"]
            )
        department_current[course["department"]] += current
        summary_courses[code].update(
            _course_totals(
                course,
                section_runs.get(code, {}),
                slot_start_index,
                slot_end_indices,
            )
        )

    semester = _timeline(semester_deltas)
    for time, item in zip(milestone_times, milestones, strict=True):
        seats = _at(semester, time) if covered(time) else None
        item["totalsAt"] = seats.counts() if seats is not None else None
        item["fullSectionsAt"] = seats.full_sections if seats is not None else None

    history_timestamps = []
    history_runs = []
    last_counts = None
    for time in history_times:
        seats = _at(semester, time)
        counts = (seats.enrolled, seats.capacity)
        if counts != last_counts:
            history_runs.append([len(history_timestamps), *counts])
            history_timestamps.append(time.isoformat())
            last_counts = counts

    sample_times = _spark_times(slots, term_end, day_start, as_of, archived)
    departments = {}
    for code, current in department_current.items():
        timeline = _timeline(department_deltas[code])
        departments[code] = {
            **current.totals(),
            "atDayStart": _at(timeline, day_start).enrolled
            if day_start is not None and covered(day_start)
            else None,
            "atSlotStart": _at(timeline, open_slot_start).enrolled
            if open_slot_start is not None and covered(open_slot_start)
            else None,
            "spark": _spark(timeline, sample_times),
        }

    latest_seats = sum(department_current.values(), _Seats())
    return {
        "asOf": as_of_text,
        "openSlotIndex": opened - 1 if opened else None,
        "termEnd": iso(term_end),
        "sectionTypeNames": dict(SECTION_TYPE_NAMES),
        "totals": {
            **latest_seats.totals(),
            "courses": len(summary_courses),
            "coursesWithSeats": sum(
                course["left"] > 0 for course in summary_courses.values()
            ),
        },
        "semesterHistory": {"timestamps": history_timestamps, "runs": history_runs},
        "slotRecap": _slot_recap(semester, slots, recap_ends, filled, dates),
        "dayWindow": {"start": iso(day_start), "end": iso(as_of)},
        "departments": departments,
    }
