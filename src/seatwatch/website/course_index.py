"""Build the compact Courses and Watching read model from section runs and changes."""

import re
from bisect import bisect_left, bisect_right
from itertools import pairwise
from typing import Any

from ..availability import calculate_availability
from .aggregates import _section_at, _spark_times
from .data import _parse_registrar_timestamp, _SectionRun

_CHIP_LIMIT = 3


def _chip_priority(change: dict[str, Any]) -> int:
    kind = change["kind"]
    if kind == "removed":
        return 0
    if kind.startswith("prof") or kind == "coTeacher":
        return 1
    return 3 if kind == "reopened" else 2


def _taken_percent(sections: dict[str, Any]) -> int:
    availability = calculate_availability(sections)
    limiting_type = next(iter(availability["limitingTypes"]), None)
    for totals in availability["types"]:
        if totals["type"] == limiting_type and totals["capacity"]:
            return round(100 * totals["enrollment"] / totals["capacity"])
    return 0


def _historical_sections(
    runs: dict[str, list[_SectionRun]], index: int
) -> dict[str, Any]:
    return {
        code: {
            "type": state.section_type,
            "currentEnrollment": state.enrollment,
            "currentCapacity": state.capacity,
        }
        for code, history in runs.items()
        if (state := _section_at(history, index)) is not None
    }


def build_course_index(
    *,
    summary: dict[str, Any],
    departments: dict[str, dict[str, Any]],
    section_runs: dict[str, dict[str, list[_SectionRun]]],
    snapshot_timestamps: list[str],
    generated_at: str,
    schema_version: int,
    archived: bool,
) -> dict[str, Any]:
    """Emit rows in sections, spark, capDeltas, chips, level order."""
    parse = _parse_registrar_timestamp
    as_of = parse(summary["asOf"]) if summary["asOf"] else None
    window = summary["dayWindow"]
    day_start = parse(window["start"]) if window["start"] else None
    term_end = parse(summary["termEnd"]) if summary["termEnd"] else None
    slots = [
        parse(item["time"]) for item in summary["milestones"] if item["kind"] == "slot"
    ]
    open_index = summary["openSlotIndex"]
    open_start = slots[open_index] if open_index is not None else None

    samples = _spark_times(slots, term_end, day_start, as_of, archived)
    dates = [parse(timestamp) for timestamp in snapshot_timestamps]
    indices = [bisect_right(dates, time) - 1 for time in samples or ()]
    day_first = bisect_left(dates, day_start) if day_start is not None else len(dates)

    courses = {}
    chip_times = {}
    for department in departments.values():
        timestamps = department["timestamps"] + department["extraChangeTimestamps"]
        changes_by_course: dict[str, list[tuple[str, dict[str, Any]]]] = {}
        if open_start is not None and as_of is not None:
            times = [parse(timestamp) for timestamp in timestamps]
            for change in reversed(department["changes"]):
                if change["kind"] == "filled":
                    continue
                timestamp_index = change["t"]
                if open_start <= times[timestamp_index] <= as_of:
                    changes_by_course.setdefault(change["course"], []).append(
                        (times[timestamp_index].isoformat(), change)
                    )

        for code, course in department["courses"].items():
            sections = course["sections"]
            runs = section_runs.get(code, {})
            spark = [
                _taken_percent(
                    sections if time == as_of else _historical_sections(runs, index)
                )
                for time, index in zip(samples or (), indices, strict=True)
            ]
            if samples is None:
                spark = [0] * 24
            deltas = sorted(
                (run.first, section, run.state.capacity - previous.state.capacity)
                for section, history in runs.items()
                for previous, run in pairwise(history)
                if previous.last + 1 == run.first
                and previous.state.capacity != run.state.capacity
                and run.first >= day_first
                and as_of is not None
                and dates[run.first] <= as_of
            )
            chips = []
            for timestamp, change in sorted(
                changes_by_course.get(code, []),
                key=lambda item: _chip_priority(item[1]),
            )[:_CHIP_LIMIT]:
                chip_times.setdefault(timestamp, len(chip_times))
                chips.append(
                    {
                        **{
                            k: v
                            for k, v in change.items()
                            if k not in ("firstT", "slotIndex")
                        },
                        "t": chip_times[timestamp],
                    }
                )

            number = re.search(r"\s(\d{3})", code)
            level = int(number[1]) // 100 * 100 if number else 0
            courses[code] = [
                [
                    [
                        section,
                        state["type"],
                        state["currentEnrollment"],
                        state["currentCapacity"],
                    ]
                    for section, state in sections.items()
                ],
                spark,
                [delta for _, _, delta in deltas],
                chips,
                level,
            ]

    return {
        "schemaVersion": schema_version,
        "semester": summary["semester"],
        "generatedAt": generated_at,
        "timestamps": list(chip_times),
        "courses": courses,
    }
