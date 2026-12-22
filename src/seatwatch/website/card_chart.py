"""Reconstruct preview series using the dashboard's section activity rules."""

from bisect import bisect_right
from collections import defaultdict
from datetime import datetime
from math import ceil
from typing import Any

from ..availability import COMPACT_TYPE_NAMES


def _intervals(code, history, events, length):
    transitions = sorted(
        (e["timestampIdx"], e["eventType"])
        for e in events
        if e.get("sectionCode") == code
        and e.get("eventType") in {"section_added", "section_removed"}
        and "timestampIdx" in e
    )
    start = min((p["timestampIdx"] for p in history), default=None)
    if transitions and start is not None and start > transitions[0][0]:
        start = None
    spans = []
    for i, event in transitions:
        if event == "section_added":
            if start is None:
                start = i
        elif start is not None:
            spans.append({"start": start, "end": i})
            start = None
    if start is not None:
        spans.append({"start": start, "end": length})
    return spans


def _time_scale(times, slots):
    anchors = sorted(set(slots))
    if len(anchors) < 2:
        return lambda t: t
    positions = [i * 100 for i in range(len(anchors))]
    if min(times) < anchors[0]:
        anchors.insert(0, min(times))
        positions.insert(0, -2)
    if max(times) > anchors[-1]:
        anchors.append(max(times))
        positions.append(positions[-1] + 2)

    def position(t):
        i = bisect_right(anchors, t) - 1
        if i == len(anchors) - 1:
            return positions[i]
        fraction = (t - anchors[i]) / (anchors[i + 1] - anchors[i])
        return positions[i] + fraction * (positions[i + 1] - positions[i])

    return position


def _type(value):
    compact = " ".join((value or "Other").split())
    return COMPACT_TYPE_NAMES.get(compact, compact).replace(
        "Independent study", "Independent Study"
    )


def section_types(course):
    sections = course.get("sections", {})
    return {
        code: _type(sections.get(code, {}).get("type"))
        for code in sorted(sections.keys() | course.get("sectionHistory", {}).keys())
    }


def chart(state: dict) -> dict[str, Any] | None:
    course = state.get("course")
    if not course or not state.get("timestamps"):
        return None
    times = [datetime.fromisoformat(t).timestamp() * 1000 for t in state["timestamps"]]
    slots = [
        datetime.fromisoformat(m["time"]).timestamp() * 1000
        for m in state.get("milestones", [])
    ]
    types = section_types(course)
    single = len(types) == 1
    changes = defaultdict(list)
    fills = {p["timestampIdx"]: p["fill"] for p in course.get("averageHistory", [])}
    sections = []
    intervals = []
    domain = set(fills)
    for code, kind in types.items():
        history = course.get("sectionHistory", {}).get(code, [])
        indices = [p["timestampIdx"] for p in history]
        domain.update(indices)
        spans = _intervals(code, history, course.get("events", []), len(times))
        opening = next((p["capacity"] for p in history if p["capacity"] > 0), 0)
        sections.append((kind, indices, history, spans, opening))
        if single:
            intervals = spans
            fills = {p["timestampIdx"]: p["fill"] for p in history}
        previous = None
        for i, p in zip(indices, history, strict=True):
            if not single and not any(s["start"] <= i < s["end"] for s in spans):
                continue
            capacity = p["capacity"]
            if previous is not None and capacity != previous:
                changes[i].append(
                    dict(sectionCode=code, previousCapacity=previous, capacity=capacity)
                )
            previous = capacity
    indices = sorted(i for i in fills.keys() | changes.keys() if 0 <= i < len(times))
    if len(indices) < 2:
        return None
    domain_times = times[min(domain) :]
    position = _time_scale(domain_times, slots)
    points = []
    for i in indices:
        # The type with the fewest available places constrains registration.
        totals = defaultdict(lambda: [0, 0, 0, 0])
        for kind, history_indices, history, spans, opening in sections:
            if not single and not any(s["start"] <= i < s["end"] for s in spans):
                continue
            j = bisect_right(history_indices, i) - 1
            if j < 0:
                continue
            p = history[j]
            row = totals[kind]
            row[0] += max(0, p["capacity"] - p["enrollment"])
            row[1] += p["enrollment"]
            row[2] += p["capacity"]
            row[3] += opening
        if totals:
            limiting = min(totals, key=lambda k: (totals[k][0], k.casefold()))
            _, taken, capacity, base = totals[limiting]
            taken = (
                taken / base * 100
                if base
                else int(fills.get(i, 0) * 100 + 0.5)
                if single
                else 0
            )
            capacity = capacity / base * 100 if base else 100 if single else 0
        else:
            taken, capacity = int(fills[i] * 100 + 0.5), 100
        points.append(
            dict(
                snapshotIdx=i,
                x=position(times[i]),
                taken=taken,
                capacity=capacity,
                capacityChanges=changes[i],
            )
        )
    scale = [position(t) for t in [*domain_times, *slots]]
    peak = max(max(p["taken"], p["capacity"]) for p in points)
    return dict(
        points=points,
        intervals=intervals,
        slots=list(map(position, slots)),
        xMin=min(scale),
        xMax=max(scale),
        yMax=max(105, ceil((peak + 5) / 5) * 5),
    )
