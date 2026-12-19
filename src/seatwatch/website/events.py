"""Classify registrar changes for the static read model."""

import re
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import date, timedelta
from itertools import pairwise
from typing import Any

from ..availability import is_full
from ..data.instructor_normalization import instructor_identity, normalize_instructors
from .aggregates import _recap_milestones, _section_at
from .data import _parse_registrar_timestamp, _SectionRun

CHANGE_KINDS = frozenset(
    {
        "filled",
        "capRaised",
        "capCut",
        "capReverted",
        "added",
        "removed",
        "moved",
        "replaced",
        "typeChanged",
        "profAssigned",
        "profReplaced",
        "profNowTBA",
        "coTeacher",
    }
)
RECENT_EVENT_LIMIT = 150

TimedChange = tuple[str, dict[str, Any]]


def _section_code_parts(code: str) -> tuple[int, str]:
    match = re.fullmatch(r"([0-9]+)(.*)", code)
    return (int(match[1]), match[2]) if match else (-1, code)


def _paired_sections(
    removed: dict[str, tuple[str, int]], added: dict[str, tuple[str, int]]
) -> list[dict[str, Any]]:
    changes: list[dict[str, Any]] = []

    def order(code: str) -> tuple[int, str, str]:
        return (*_section_code_parts(code), code)

    # Same-type moves take priority over matching a number across two types.
    for match_type in (True, False):
        for section in sorted(added, key=order):
            section_type, capacity = added[section]
            number, _ = _section_code_parts(section)
            for previous in sorted(removed, key=order):
                previous_type, old_capacity = removed[previous]
                if match_type:
                    if section_type != previous_type:
                        continue
                    kind = "moved" if capacity == old_capacity else "replaced"
                else:
                    if number < 0 or number != _section_code_parts(previous)[0]:
                        continue
                    kind = "typeChanged"
                change = {"section": section, "kind": kind, "related": previous}
                if kind == "replaced":
                    change["value"] = capacity - old_capacity
                changes.append(change)
                del added[section], removed[previous]
                break
    for sections, kind, sign in ((removed, "removed", -1), (added, "added", 1)):
        changes.extend(
            {"section": section, "kind": kind, "value": sign * sections[section][1]}
            for section in sorted(sections, key=order)
        )
    return changes


def _instructor_change(old: str, new: str) -> str | None:
    old_identity, new_identity = instructor_identity(old), instructor_identity(new)
    if old_identity == new_identity:
        return None
    if not old_identity:
        return "profAssigned"
    if not new_identity:
        return "profNowTBA"
    old_names = {
        instructor_identity(name) for name in normalize_instructors([old]).split(", ")
    }
    new_names = {
        instructor_identity(name) for name in normalize_instructors([new]).split(", ")
    }
    return "coTeacher" if old_names & new_names else "profReplaced"


def _reverted_capacity(changes: list[TimedChange]) -> list[TimedChange]:
    pending: dict[str, int] = {}
    result: list[TimedChange | None] = []
    for timestamp, change in changes:
        section, kind = change["section"], change["kind"]
        if kind in {"added", "removed", "moved", "replaced", "typeChanged"}:
            pending.pop(section, None)
            if "related" in change:
                pending.pop(change["related"], None)
        if kind in {"capRaised", "capCut"}:
            prior = pending.pop(section, None)
            if prior is not None and (earlier := result[prior]) is not None:
                earlier_at, previous = earlier
                if (
                    _parse_registrar_timestamp(earlier_at).date()
                    == _parse_registrar_timestamp(timestamp).date()
                    and previous["old"] == change["new"]
                    and previous["new"] == change["old"]
                ):
                    result[prior] = None
                    change = {
                        "section": section,
                        "kind": "capReverted",
                        "value": previous["value"],
                        "old": previous["old"],
                        "new": change["new"],
                    }
            if change["kind"] != "capReverted":
                pending[section] = len(result)
        result.append((timestamp, change))
    return [change for change in result if change is not None]


def classify_course_events(
    course: str,
    events: list[tuple[str | None, dict[str, Any]]],
    runs: dict[str, list[_SectionRun]],
    snapshot_indices: dict[str, int],
    sections: dict[str, Any],
) -> list[TimedChange]:
    """Use the full replay to evaluate seat counts at structural changes."""
    by_time = defaultdict(list)
    for timestamp, event in events:
        if timestamp is not None:
            by_time[timestamp].append(event)

    changes: list[TimedChange] = []
    for timestamp, batch in by_time.items():
        index = snapshot_indices.get(timestamp)
        added: dict[str, tuple[str, int]] = {}
        removed: dict[str, tuple[str, int]] = {}
        for event in batch:
            event_type = event.get("eventType")
            if event_type in {"course_added", "course_removed"}:
                before = event_type == "course_removed"
                if index is not None:
                    target = removed if before else added
                    for section, history in runs.items():
                        state = _section_at(history, index - 1 if before else index)
                        if state is not None:
                            target[section] = (state.section_type, state.capacity)
                continue

            section = event.get("sectionCode")
            if not isinstance(section, str) or not section:
                continue
            history = runs.get(section, [])
            before = _section_at(history, index - 1) if index is not None else None
            after = _section_at(history, index) if index is not None else None
            if event_type == "section_added":
                current = sections.get(section, {})
                added[section] = (
                    (after.section_type, after.capacity)
                    if after
                    else (
                        current.get("type", _section_code_parts(section)[1]),
                        current.get("currentCapacity", 0),
                    )
                )
            elif event_type == "section_removed":
                removed[section] = (
                    (before.section_type, before.capacity)
                    if before
                    else (_section_code_parts(section)[1], 0)
                )
            elif event_type == "capacity_changed":
                try:
                    old, new = int(event.get("oldValue")), int(event.get("newValue"))
                except (TypeError, ValueError):
                    continue
                if old == new:
                    continue
                if new < old:
                    capacity_change = {"kind": "capCut"}
                    if after and after.enrollment > new:
                        capacity_change["over"] = after.enrollment - new
                else:
                    capacity_change = {"kind": "capRaised"}
                changes.append(
                    (
                        timestamp,
                        {
                            "section": section,
                            "value": new - old,
                            "old": old,
                            "new": new,
                            **capacity_change,
                        },
                    )
                )
            elif event_type == "instructor_changed":
                old, new = event.get("oldValue") or "", event.get("newValue") or ""
                kind = _instructor_change(old, new)
                if kind is not None:
                    changes.append(
                        (
                            timestamp,
                            {
                                "section": section,
                                "kind": kind,
                                "old": old,
                                "new": new,
                            },
                        )
                    )
        changes.extend(
            (timestamp, change) for change in _paired_sections(removed, added)
        )

    changes.sort(key=lambda item: _parse_registrar_timestamp(item[0]))
    return [
        (timestamp, {"course": course, **change})
        for timestamp, change in _reverted_capacity(changes)
    ]


def net_fills(
    course: str,
    runs: dict[str, list[_SectionRun]],
    snapshot_timestamps: list[str],
    snapshot_slots: list[int],
    slot_starts: list[int],
) -> list[TimedChange]:
    """Record fills that last through the slot window."""
    changes: list[TimedChange] = []
    for section, history in sorted(runs.items()):
        last_fills: dict[int, str] = {}
        for previous, run in pairwise(history):
            slot = snapshot_slots[run.first]
            old, new = previous.state, run.state
            if previous.last + 1 != run.first:
                last_fills.pop(slot, None)
                continue
            before = max(0, old.capacity - old.enrollment)
            after = max(0, new.capacity - new.enrollment)
            if old.capacity != new.capacity:
                if before > 0 and after == 0:
                    last_fills.pop(slot, None)
                continue
            if before > 0 and after == 0:
                last_fills[slot] = snapshot_timestamps[run.first]

        for slot, timestamp in last_fills.items():
            end = bisect_right(snapshot_slots, slot) - 1
            opening = _section_at(history, slot_starts[slot] if slot >= 0 else 0)
            closing = _section_at(history, end)
            if (
                opening is not None
                and opening.enrollment < opening.capacity
                and closing is not None
                and is_full(closing.enrollment, closing.capacity)
            ):
                changes.append(
                    (
                        timestamp,
                        {"course": course, "section": section, "kind": "filled"},
                    )
                )

    return changes


def _recent_seat_movements(
    section_runs: dict[str, dict[str, list[_SectionRun]]],
    snapshot_timestamps: list[str],
    milestones: list[dict[str, Any]],
    day_window: dict[str, str | None],
    *,
    by_day: bool = False,
) -> list[tuple[str, tuple[int, str, str, int, int]]]:
    """Net observed changes while a section exists, before filtering to today."""
    start_text, end_text = day_window["start"], day_window["end"]
    if start_text is None or end_text is None:
        return []
    start, end = map(_parse_registrar_timestamp, (start_text, end_text))
    slots = [
        _parse_registrar_timestamp(item["time"])
        for item in _recap_milestones(milestones)
    ]
    dates = [_parse_registrar_timestamp(time) for time in snapshot_timestamps]
    slot_by_observation = [bisect_left(slots, time) - 1 for time in dates]
    first_slot = bisect_left(slots, start) - 1
    first = bisect_right(dates, slots[first_slot]) if first_slot >= 0 else 1
    stop = bisect_right(dates, end)
    changes = []
    for course, runs in section_runs.items():
        for section, history in runs.items():
            totals: dict[tuple[int, date | None], tuple[int, int, int]] = {}
            index = bisect_left(history, first, key=lambda run: run.first)
            for offset in range(max(1, index), len(history)):
                previous, run = history[offset - 1], history[offset]
                if run.first >= stop:
                    break
                if previous.last + 1 != run.first:
                    continue
                old, new = previous.state, run.state
                before = max(0, old.capacity - old.enrollment)
                after = max(0, new.capacity - new.enrollment)
                if after == before:
                    continue
                slot = slot_by_observation[run.first]
                key = (slot, dates[run.first].date() if by_day else None)
                total, _, _ = totals.get(key, (0, 0, 0))
                totals[key] = (total + after - before, run.first, after)
            for (slot, _), (delta, last, left) in totals.items():
                if not delta or dates[last] < start:
                    continue
                changes.append(
                    (dates[last].isoformat(), (slot, course, section, delta, left))
                )
    return sorted(changes, key=lambda item: item[0], reverse=True)


def summarise_events(
    changes: list[TimedChange],
    day_window: dict[str, str | None],
    section_runs: dict[str, dict[str, list[_SectionRun]]],
    snapshot_timestamps: list[str],
    milestones: list[dict[str, Any]],
    *,
    before_registration: bool = False,
) -> dict[str, Any]:
    """Index recent events against the summary's shared timestamps."""
    timed_changes = [
        (_parse_registrar_timestamp(time), change) for time, change in changes
    ]
    if before_registration:
        first = _parse_registrar_timestamp(snapshot_timestamps[0])
        last = _parse_registrar_timestamp(snapshot_timestamps[-1])
        day_window["start"] = first.isoformat()
        day_window["end"] = last.isoformat()
    movements = _recent_seat_movements(
        section_runs,
        snapshot_timestamps,
        milestones,
        day_window,
        by_day=before_registration,
    )
    if before_registration:
        timed_changes = [
            (when, change)
            for when, change in timed_changes
            if first < when <= last and change["kind"] != "filled"
        ]
        latest = max(
            [
                *(when for when, _ in timed_changes),
                *(_parse_registrar_timestamp(time) for time, _ in movements),
            ],
            default=last,
        )
        midnight = latest.replace(hour=0, minute=0, second=0, microsecond=0)
        day_window["start"] = midnight.isoformat()
        day_window["end"] = (midnight + timedelta(days=1)).isoformat()
        movements = [
            (time, move)
            for time, move in movements
            if _parse_registrar_timestamp(time).date() == latest.date()
        ]

    recent: list[tuple[str, dict[str, Any]]] = []
    if day_window["start"] is not None and day_window["end"] is not None:
        start, end = map(
            _parse_registrar_timestamp, (day_window["start"], day_window["end"])
        )
        day_changes = []
        for when, change in timed_changes:
            if start <= when <= end and (not before_registration or when < end):
                day_changes.append((when, change))
        recent = [
            (when.isoformat(), change)
            for when, change in sorted(
                day_changes, key=lambda item: item[0], reverse=True
            )[:RECENT_EVENT_LIMIT]
        ]

    timestamps = sorted({time for time, _ in recent} | {time for time, _ in movements})
    indices = {time: index for index, time in enumerate(timestamps)}
    return {
        "timestamps": timestamps,
        "recentEvents": [{"t": indices[time], **change} for time, change in recent],
        "seatMovements": [[indices[time], *change] for time, change in movements],
    }
