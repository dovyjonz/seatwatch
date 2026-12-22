"""Immutable static-data publication with an atomic semester pointer."""

from __future__ import annotations

import hashlib
import json
import os
from bisect import bisect_right
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from math import copysign, isfinite
from numbers import Real
from pathlib import Path
from typing import Any

from ..availability import FULL_STATUSES, calculate_availability, is_full
from ..data.instructor_normalization import clean_instructor_text, instructor_identity
from ..forecast.read import (
    FORECAST_SCHEMA_VERSION,
    LIVE_SCHEMA_VERSION,
    validate_forecast,
    validate_live_forecast,
)
from ..priorities.parse import PriorityDocument
from .aggregates import _recap_milestones, _section_at, build_summary_aggregates
from .course_index import build_course_index
from .data import _parse_registrar_timestamp
from .events import (
    CHANGE_KINDS,
    RECENT_EVENT_LIMIT,
    TimedChange,
    classify_course_events,
    net_fills,
    summarise_events,
)
from .priorities import PRIORITIES_SCHEMA_VERSION, build_public_priorities
from .tags import TAGS_SCHEMA_VERSION, build_public_tags

PublicationHook = Callable[[str, str], None]

MANIFEST_VERSION = 3
OPTIONAL_BLOB_KEYS = ("forecast", "forecastLive", "priorities", "tags")
DATA_MODEL_VERSION_V3 = 3
SUMMARY_SCHEMA_VERSION = 3
DEPARTMENT_SCHEMA_VERSION = 4
COURSE_INDEX_SCHEMA_VERSION = 2
# Republish existing terms when compatible changes add fields to these schemas.
PUBLICATION_REVISION = 6
EMPTY_GENERATED_AT = "1970-01-01T00:00:00+00:00"

_MISSING = object()
_SUMMARY_FIELDS = {
    "schemaVersion",
    "kind",
    "semester",
    "lastReportTime",
    "snapshotCount",
    "currentSnapshot",
    "milestones",
    "courses",
    "asOf",
    "openSlotIndex",
    "termEnd",
    "sectionTypeNames",
    "registrarFiles",
    "totals",
    "semesterHistory",
    "slotRecap",
    "dayWindow",
    "departments",
    "timestamps",
    "previousSeenAt",
    "recentEvents",
    "seatMovements",
}
_CHANGE_FIELDS = {
    "t",
    "course",
    "section",
    "kind",
    "value",
    "over",
    "related",
    "old",
    "new",
}
# Summary rows carry availability only for these. Keep in sync with manifestData.mjs.
SUMMARY_AVAILABILITY_STATUSES = FULL_STATUSES | {"no-seats"}
# Wire order for summary.courses rows. Keep in sync with manifestData.mjs.
_SUMMARY_COURSE_FIELDS = (
    "department",
    "title",
    "instructors",
    "averageFill",
    "isFilled",
    "sectionCount",
    "fullSectionCount",
    "enrolled",
    "capacity",
    "left",
    "limitingType",
    "atSlotStart",
    "fullBy",
    "availability",
)


@dataclass(frozen=True)
class PublicationResult:
    status: str
    pointer_path: Path
    manifest_path: Path
    build_id: str
    blobs_written: int


def _canonical_bytes(value: Any) -> bytes:
    return (
        json.dumps(
            value,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
        + b"\n"
    )


def _sha256(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def _write_once(path: Path, payload: bytes) -> bool:
    """Write immutable content, rejecting a hash-address collision."""
    if path.exists():
        if path.read_bytes() != payload:
            raise ValueError(f"immutable artifact conflicts with existing file: {path}")
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as output:
        output.write(payload)
        output.flush()
        os.fsync(output.fileno())
    return True


def _replace_json(path: Path, value: Any) -> None:
    payload = _canonical_bytes(value)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.tmp")
    with temporary.open("wb") as output:
        output.write(payload)
        output.flush()
        os.fsync(output.fileno())
    os.replace(temporary, path)


def write_if_changed(path: Path, content: str | bytes) -> bool:
    """Write a generated file only when its bytes differ, keeping its mtime otherwise.

    Returns whether the file was written. Unchanged pages keep their mtime so
    nothing downstream (uploads, backups, caches keyed on mtime) sees churn.
    """
    payload = content.encode("utf-8") if isinstance(content, str) else content
    try:
        if path.stat().st_size == len(payload) and path.read_bytes() == payload:
            return False
    except FileNotFoundError:
        path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.tmp")
    temporary.write_bytes(payload)
    os.replace(temporary, path)
    return True


def _read_json(path: Path) -> dict[str, Any]:
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise TypeError(f"expected an object in {path}")
    return value


def _value(mapping: dict[str, Any], *keys: str, default: Any = None) -> Any:
    """Return the first present key, supporting verbose and minified input."""
    for key in keys:
        if key in mapping:
            return mapping[key]
    return default


def _mapping(value: Any, context: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise TypeError(f"{context} must be an object")
    return value


def _list(value: Any, context: str) -> list[Any]:
    if not isinstance(value, list):
        raise TypeError(f"{context} must be an array")
    return value


def _number(value: Any, context: str, *, default: float = 0.0) -> float | int:
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, Real):
        raise TypeError(f"{context} must be a number")
    return value


def _integer(value: Any, context: str, *, default: int = 0) -> int:
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise TypeError(f"{context} must be an integer")
    return value


def _text(value: Any, context: str, *, default: str = "") -> str:
    if value is None:
        return default
    if not isinstance(value, str):
        raise TypeError(f"{context} must be a string")
    return value


def _copy_json_value(value: Any) -> Any:
    """Copy JSON-compatible input without relying on source insertion order."""
    return json.loads(_canonical_bytes(value))


def _snapshot_timestamp(snapshot: dict[str, Any], context: str) -> str:
    timestamp = _value(snapshot, "timestamp", "ts")
    return _text(timestamp, f"{context}.timestamp")


def _source_snapshots(data: dict[str, Any]) -> list[Any]:
    return _list(_value(data, "snapshots", "sn", default=[]), "data.snapshots")


def _source_snapshot_timestamps(data: dict[str, Any]) -> list[str]:
    snapshots = _source_snapshots(data)
    return [
        _snapshot_timestamp(
            _mapping(snapshot, f"data.snapshots[{index}]"), f"data.snapshots[{index}]"
        )
        for index, snapshot in enumerate(snapshots)
    ]


def _resolve_timestamp(
    value: dict[str, Any],
    snapshot_timestamps: list[str],
    context: str,
    *,
    required: bool,
) -> str | None:
    """Resolve a snapshot index or direct timestamp to a string."""
    index = _value(value, "timestampIdx", "snapshotIdx", "i", default=_MISSING)
    if index is not _MISSING:
        if isinstance(index, bool) or not isinstance(index, int):
            raise TypeError(f"{context}.timestampIdx must be an integer")
        if index < 0 or index >= len(snapshot_timestamps):
            raise ValueError(f"{context}.timestampIdx is outside the snapshot table")
        return snapshot_timestamps[index]

    timestamp = _value(
        value,
        "timestamp",
        "snapshotTimestamp",
        "ts",
        "st",
        default=_MISSING,
    )
    if timestamp is not _MISSING:
        return _text(timestamp, f"{context}.timestamp")
    if required:
        raise ValueError(f"{context} has no timestamp reference")
    return None


def _normalise_snapshot(
    snapshot: dict[str, Any], context: str, *, require_timestamp: bool = True
) -> dict[str, Any]:
    """Normalize a snapshot identity used by v3 summaries and manifests."""
    snapshot_id = _value(snapshot, "id", "snapshotId", default=_MISSING)
    if snapshot_id is _MISSING:
        raise ValueError(f"{context}.id is required")
    if isinstance(snapshot_id, bool) or not isinstance(snapshot_id, int):
        raise TypeError(f"{context}.id must be an integer")
    observed_at = _value(snapshot, "observedAt", "timestamp", "ts")
    if require_timestamp:
        observed_at = _text(observed_at, f"{context}.observedAt")
    elif observed_at is not None:
        observed_at = _text(observed_at, f"{context}.observedAt")
    overall_fill = _number(
        _value(snapshot, "overallFill", "of"),
        f"{context}.overallFill",
    )
    return {
        "id": snapshot_id,
        "observedAt": observed_at,
        "overallFill": overall_fill,
    }


def _latest_snapshot(data: dict[str, Any]) -> dict[str, Any] | None:
    snapshots = _list(_value(data, "snapshots", "sn", default=[]), "data.snapshots")
    if not snapshots:
        return None
    candidates = [
        _mapping(snapshot, f"data.snapshots[{index}]")
        for index, snapshot in enumerate(snapshots)
    ]
    candidates.sort(
        key=lambda snapshot: (
            _parse_registrar_timestamp(_snapshot_timestamp(snapshot, "data.snapshots")),
            _value(snapshot, "id", "snapshotId", default=-1),
        )
    )
    return _normalise_snapshot(candidates[-1], "data.currentSnapshot")


def _normalise_milestones(milestones: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(
        (
            {key: value for key, value in milestone.items() if key != "color"}
            for milestone in milestones
        ),
        key=lambda milestone: _parse_registrar_timestamp(milestone["time"]),
    )


def _normalise_history_point(
    point: dict[str, Any],
    snapshot_timestamps: list[str],
    context: str,
    *,
    section: bool,
) -> tuple[str, dict[str, Any]]:
    timestamp = _resolve_timestamp(
        point,
        snapshot_timestamps,
        context,
        required=True,
    )
    if timestamp is None:
        raise ValueError(f"{context} has no timestamp reference")
    payload: dict[str, Any] = {
        "fill": _number(_value(point, "fill", "f"), f"{context}.fill"),
    }
    if section:
        payload["enrollment"] = _integer(
            _value(point, "enrollment", "e"),
            f"{context}.enrollment",
        )
        payload["capacity"] = _integer(
            _value(point, "capacity", "c"),
            f"{context}.capacity",
        )
    return timestamp, payload


def _compact_timestamped_points(
    points: list[tuple[str, dict[str, Any]]],
) -> list[tuple[str, dict[str, Any]]]:
    """Sort points and retain run endpoints for stable chart boundaries."""
    ordered = sorted(
        points,
        key=lambda item: (item[0], _canonical_bytes(item[1])),
    )
    if len(ordered) <= 1:
        return ordered

    compacted: list[tuple[str, dict[str, Any]]] = []
    run_first = ordered[0]
    run_last = ordered[0]
    for point in ordered[1:]:
        if point[1] == run_first[1]:
            run_last = point
            continue

        compacted.append(run_first)
        if run_last != run_first:
            compacted.append(run_last)
        run_first = point
        run_last = point

    compacted.append(run_first)
    if run_last != run_first:
        compacted.append(run_last)
    return compacted


def _normalise_event(
    event: dict[str, Any],
    snapshot_timestamps: list[str],
    context: str,
) -> tuple[str | None, dict[str, Any]]:
    timestamp = _resolve_timestamp(
        event,
        snapshot_timestamps,
        context,
        required=False,
    )
    key_map = {
        "eventType": "eventType",
        "et": "eventType",
        "sectionCode": "sectionCode",
        "sc": "sectionCode",
        "oldValue": "oldValue",
        "ov": "oldValue",
        "newValue": "newValue",
        "nv": "newValue",
    }
    ignored = {
        "timestampIdx",
        "snapshotIdx",
        "i",
        "timestamp",
        "snapshotTimestamp",
        "ts",
        "st",
    }
    result: dict[str, Any] = {}
    for key, value in event.items():
        if key in ignored:
            continue
        result[key_map.get(key, key)] = _copy_json_value(value)
    return timestamp, result


def _normalise_section(
    section: dict[str, Any],
    context: str,
) -> dict[str, Any]:
    return {
        "sectionId": _value(section, "sectionId", "sid"),
        "type": _text(_value(section, "type", "t"), f"{context}.type"),
        "instructor": _text(
            _value(section, "instructor", "in"),
            f"{context}.instructor",
        ),
        "currentEnrollment": _integer(
            _value(section, "currentEnrollment", "ce"),
            f"{context}.currentEnrollment",
        ),
        "currentCapacity": _integer(
            _value(section, "currentCapacity", "cc"),
            f"{context}.currentCapacity",
        ),
        "currentFill": _number(
            _value(section, "currentFill", "cf"),
            f"{context}.currentFill",
        ),
    }


def _normalise_course(
    code: str,
    course: dict[str, Any],
    snapshot_timestamps: list[str],
) -> tuple[dict[str, Any], list[str]]:
    context = f"course {code}"
    department = _text(
        _value(course, "department", "d"),
        f"{context}.department",
        default=code.split()[0] if code else "Other",
    )
    title = _text(_value(course, "title", "ti"), f"{context}.title")
    section_values = _mapping(
        _value(course, "sections", "s", default={}),
        f"{context}.sections",
    )

    current_sections: dict[str, dict[str, Any]] = {}
    section_histories: dict[str, list[tuple[str, dict[str, Any]]]] = {}
    all_section_fills: list[float | int] = []
    for section_code, raw_section in sorted(
        section_values.items(), key=lambda item: str(item[0])
    ):
        section_code = _text(section_code, f"{context}.section key")
        section = _mapping(raw_section, f"{context}.sections.{section_code}")
        current = _normalise_section(section, f"{context}.sections.{section_code}")
        current_sections[section_code] = current
        if current["currentCapacity"] > 0:
            all_section_fills.append(current["currentFill"])
        history_values = _value(section, "history", "h", default=[])
        history = _list(
            history_values,
            f"{context}.sections.{section_code}.history",
        )
        section_histories[section_code] = [
            _normalise_history_point(
                _mapping(point, f"{context}.sections.{section_code}.history[{index}]"),
                snapshot_timestamps,
                f"{context}.sections.{section_code}.history[{index}]",
                section=True,
            )
            for index, point in enumerate(history)
        ]

    average_history_values = _value(
        course,
        "averageHistory",
        "ah",
        default=None,
    )
    if average_history_values is not None:
        average_history = [
            _normalise_history_point(
                _mapping(point, f"{context}.averageHistory[{index}]"),
                snapshot_timestamps,
                f"{context}.averageHistory[{index}]",
                section=False,
            )
            for index, point in enumerate(
                _list(average_history_values, f"{context}.averageHistory")
            )
        ]
    else:
        fills_by_timestamp: defaultdict[str, list[float | int]] = defaultdict(list)
        for points in section_histories.values():
            for timestamp, point in points:
                fills_by_timestamp[timestamp].append(point["fill"])
        average_history = [
            (timestamp, {"fill": sum(fills) / len(fills)})
            for timestamp, fills in sorted(fills_by_timestamp.items())
        ]

    event_values = _value(course, "events", "ev", default=[])
    events = [
        _normalise_event(
            _mapping(event, f"{context}.events[{index}]"),
            snapshot_timestamps,
            f"{context}.events[{index}]",
        )
        for index, event in enumerate(_list(event_values, f"{context}.events"))
    ]

    average_history = _compact_timestamped_points(average_history)
    section_histories = {
        section_code: _compact_timestamped_points(points)
        for section_code, points in section_histories.items()
    }
    events.sort(key=lambda item: (item[0] or "", _canonical_bytes(item[1])))

    average_fill = _number(
        _value(course, "averageFill", "af"),
        f"{context}.averageFill",
        default=(
            sum(all_section_fills) / len(all_section_fills)
            if all_section_fills
            else 0.0
        ),
    )
    is_filled_value = _value(course, "isFilled", "if", default=None)
    if is_filled_value is None:
        sections_by_type: defaultdict[str, list[bool]] = defaultdict(list)
        for section in current_sections.values():
            if section["currentCapacity"] > 0:
                sections_by_type[section["type"]].append(
                    is_full(section["currentEnrollment"], section["currentCapacity"])
                )
        is_filled = any(fills and all(fills) for fills in sections_by_type.values())
    elif not isinstance(is_filled_value, bool):
        raise TypeError(f"{context}.isFilled must be a boolean")
    else:
        is_filled = is_filled_value

    timestamps = [timestamp for timestamp, _ in average_history]
    timestamps.extend(
        timestamp for points in section_histories.values() for timestamp, _ in points
    )
    timestamps.extend(timestamp for timestamp, _ in events if timestamp is not None)

    course_payload = {
        "code": code,
        "title": title,
        "department": department,
        "averageFill": average_fill,
        "isFilled": is_filled,
        "sections": current_sections,
        "averageHistory": average_history,
        "sectionHistory": section_histories,
        "events": events,
        "availability": calculate_availability(current_sections),
    }
    return course_payload, timestamps


def _materialise_course_history(
    course: dict[str, Any],
    timestamp_indices: dict[str, int],
) -> dict[str, Any]:
    def materialise_points(
        points: list[tuple[str, dict[str, Any]]],
    ) -> list[dict[str, Any]]:
        return [
            {"timestampIdx": timestamp_indices[timestamp], **payload}
            for timestamp, payload in points
        ]

    result = dict(course)
    result["averageHistory"] = materialise_points(course["averageHistory"])
    result["sectionHistory"] = {
        section_code: materialise_points(points)
        for section_code, points in sorted(course["sectionHistory"].items())
    }
    result["events"] = [
        {
            **event,
            **(
                {"timestampIdx": timestamp_indices[timestamp]}
                if timestamp is not None
                else {}
            ),
        }
        for timestamp, event in course["events"]
    ]
    return result


def _encode_department_history(payload: dict[str, Any]) -> dict[str, Any]:
    """Pack only the wire copies. The preview builder reads the expanded points."""

    def section_row(point: dict[str, Any]) -> list[Any]:
        enrollment, capacity, fill = (
            point["enrollment"],
            point["capacity"],
            point["fill"],
        )
        row = [point["timestampIdx"], enrollment, capacity]
        # Capacity 0 implies fill 0, so the wire row leaves it out.
        implied = enrollment / capacity if capacity else 0.0
        if fill != implied or copysign(1, fill) < 0:
            row.append(fill)
        return row

    return {
        **payload,
        "courses": {
            code: {
                **course,
                "averageHistory": [
                    [point["timestampIdx"], point["fill"]]
                    for point in course["averageHistory"]
                ],
                "sectionHistory": {
                    section: [section_row(point) for point in points]
                    for section, points in course["sectionHistory"].items()
                },
            }
            for code, course in payload["courses"].items()
        },
    }


def _validate_snapshot(value: Any, context: str, *, allow_none: bool = False) -> None:
    if value is None and allow_none:
        return
    snapshot = _mapping(value, context)
    _normalise_snapshot(snapshot, context)


def _require_fields(
    value: Any,
    context: str,
    expected: type,
    *fields: str,
    nullable: bool = False,
    minimum: int | None = None,
) -> None:
    record = _mapping(value, context)
    for field in fields:
        item = record.get(field, _MISSING)
        if nullable and item is None:
            continue
        if type(item) is not expected:
            raise TypeError(f"{context}.{field} must be {expected.__name__}")
        if minimum is not None and item < minimum:
            raise ValueError(f"{context}.{field} must be at least {minimum}")


def _opened_milestone_count(summary: dict[str, Any]) -> int:
    if summary["asOf"] is None:
        return 0
    observed = _parse_registrar_timestamp(summary["asOf"])
    return sum(
        _parse_registrar_timestamp(item["time"]) <= observed
        for item in summary["milestones"]
    )


def _validate_spark(value: Any, expected_count: int, context: str) -> None:
    spark = _list(value, context)
    if len(spark) != expected_count or any(
        type(point) is not int or point < 0 for point in spark
    ):
        raise ValueError(
            f"{context} must contain one non-negative integer per opened milestone"
        )


def _validate_summary_aggregates(summary: dict[str, Any], slot_count: int) -> None:
    _require_fields(summary, "summary", str, "asOf", "termEnd", nullable=True)
    _require_fields(summary, "summary", int, "openSlotIndex", nullable=True, minimum=0)
    if summary["openSlotIndex"] is not None and summary["openSlotIndex"] >= slot_count:
        raise ValueError("summary.openSlotIndex is outside the slot list")
    for name in _mapping(
        summary.get("sectionTypeNames"), "summary.sectionTypeNames"
    ).values():
        if not isinstance(name, str):
            raise TypeError("summary.sectionTypeNames values must be strings")

    if "registrarFiles" in summary:
        files = _mapping(summary["registrarFiles"], "summary.registrarFiles")
        if files.keys() != {"sections", "priorities"}:
            raise ValueError("summary.registrarFiles must name sections and priorities")
        for value in files.values():
            if not isinstance(value, str) or not value.startswith("https://"):
                raise TypeError("summary.registrarFiles values must be https addresses")

    seat_fields = ("enrolled", "capacity", "sections", "fullSections")
    _require_fields(
        summary.get("totals"),
        "summary.totals",
        int,
        *seat_fields,
        "courses",
        "coursesWithSeats",
        minimum=0,
    )
    _require_fields(
        summary.get("dayWindow"),
        "summary.dayWindow",
        str,
        "start",
        "end",
        nullable=True,
    )
    history = _mapping(summary.get("semesterHistory"), "summary.semesterHistory")
    timestamps = _list(history.get("timestamps"), "summary.semesterHistory.timestamps")
    if any(not isinstance(time, str) for time in timestamps):
        raise TypeError("summary.semesterHistory.timestamps must be strings")
    for run in _list(history.get("runs"), "summary.semesterHistory.runs"):
        if (
            not isinstance(run, list)
            or len(run) != 3
            or any(type(value) is not int or value < 0 for value in run)
            or run[0] >= len(timestamps)
        ):
            raise ValueError(
                "summary.semesterHistory.runs must contain [timestamp index, enrolled, capacity]"
            )

    recap_count = len(_recap_milestones(summary["milestones"]))
    for index, recap in enumerate(_list(summary.get("slotRecap"), "summary.slotRecap")):
        field = f"summary.slotRecap[{index}]"
        _require_fields(recap, field, int, "slotIndex", "filled", minimum=0)
        if recap["slotIndex"] >= recap_count:
            raise ValueError(f"{field}.slotIndex is outside the recap milestone list")
        _require_fields(recap, field, int, "taken")
        _require_fields(recap, field, int, "seatsLeftDelta", nullable=True)
        if len(recap) != 4:
            raise ValueError(
                f"{field} must contain slotIndex, taken, filled and seatsLeftDelta"
            )

    spark_count = _opened_milestone_count(summary)
    for code, department in _mapping(
        summary.get("departments"), "summary.departments"
    ).items():
        field = f"summary.departments.{code}"
        _require_fields(department, field, int, *seat_fields, minimum=0)
        _require_fields(
            department,
            field,
            int,
            "atDayStart",
            "atSlotStart",
            nullable=True,
            minimum=0,
        )
        _validate_spark(department.get("spark"), spark_count, f"{field}.spark")
        _require_fields(department, field, int, "seatsLeftDelta", nullable=True)


def _validate_summary_v3(summary: dict[str, Any], semester: str) -> None:
    if not isinstance(summary, dict):
        raise TypeError("semester summary must be an object")
    if summary.get("schemaVersion") != SUMMARY_SCHEMA_VERSION:
        raise ValueError("semester summary has an unsupported schemaVersion")
    if summary.get("kind") != "semester-summary":
        raise ValueError("semester summary has an unsupported kind")
    if summary.get("semester") != semester:
        raise ValueError("semester summary identity does not match the manifest")
    if unexpected := summary.keys() - _SUMMARY_FIELDS:
        raise ValueError(
            "semester summary has unsupported fields: " + ", ".join(sorted(unexpected))
        )
    last_report_time = summary.get("lastReportTime")
    if last_report_time is not None:
        _text(last_report_time, "summary.lastReportTime")
    snapshot_count = summary.get("snapshotCount")
    if (
        isinstance(snapshot_count, bool)
        or not isinstance(snapshot_count, int)
        or snapshot_count < 0
    ):
        raise ValueError("summary.snapshotCount must be a non-negative integer")
    _validate_snapshot(
        summary.get("currentSnapshot"), "summary.currentSnapshot", allow_none=True
    )
    milestones = _list(summary.get("milestones"), "summary.milestones")
    slot_count = 0
    for index, milestone in enumerate(milestones):
        field = f"summary.milestones[{index}]"
        _require_fields(milestone, field, str, "time", "label", "kind")
        if milestone["kind"] == "slot":
            _require_fields(milestone, field, str, "round", "group")
            slot_count += 1
        elif (
            milestone["kind"] != "deadline"
            or milestone.get("round", _MISSING) is not None
            or milestone.get("group", _MISSING) is not None
        ):
            raise ValueError(
                f"{field} must be a slot or a deadline with null round and group"
            )
        _require_fields(
            milestone, field, int, "fullSectionsAt", nullable=True, minimum=0
        )
        if milestone.get("totalsAt", _MISSING) is not None:
            _require_fields(
                milestone.get("totalsAt"),
                f"{field}.totalsAt",
                int,
                "enrolled",
                "capacity",
                minimum=0,
            )
    _validate_summary_aggregates(summary, slot_count)
    recent = _list(summary.get("recentEvents"), "summary.recentEvents")
    if len(recent) > RECENT_EVENT_LIMIT:
        raise ValueError("summary.recentEvents exceeds the event limit")
    timestamps = _list(summary.get("timestamps"), "summary.timestamps")
    if any(not isinstance(time, str) for time in timestamps):
        raise TypeError("summary.timestamps must contain strings")
    _validate_previous_seen(summary, "previousSeenAt", timestamps, "summary")
    _validate_changes(recent, len(timestamps), "summary.recentEvents")
    movements = _list(summary.get("seatMovements"), "summary.seatMovements")
    recap_count = len(_recap_milestones(milestones))
    for index, value in enumerate(movements):
        field = f"summary.seatMovements[{index}]"
        row = _list(value, field)
        if len(row) != 6:
            raise ValueError(f"{field} must be a six-field seat movement row")
        time, slot, course, section, delta, left = row
        if (
            not isinstance(course, str)
            or not course
            or not isinstance(section, str)
            or not section
            or type(time) is not int
            or not 0 <= time < len(timestamps)
            or type(slot) is not int
            or not -1 <= slot < recap_count
            or type(delta) is not int
            or not delta
            or type(left) is not int
            or left < 0
        ):
            raise ValueError(f"{field} contains an invalid seat movement")
    courses = _mapping(summary.get("courses"), "summary.courses")
    for code, value in courses.items():
        field = f"summary.courses.{code}"
        row = _list(value, field)
        if len(row) != len(_SUMMARY_COURSE_FIELDS):
            raise ValueError(
                f"{field} must contain {len(_SUMMARY_COURSE_FIELDS)} fields"
            )
        course = dict(zip(_SUMMARY_COURSE_FIELDS, row, strict=True))
        _require_fields(course, field, str, "department", "title")
        if not code or not course["department"]:
            raise ValueError(f"{field} requires a course code and department")
        for name in _list(course["instructors"], f"{field}.instructors"):
            if not isinstance(name, str):
                raise TypeError(f"{field}.instructors must contain strings")
        fill = course["averageFill"]
        if type(fill) not in (int, float) or not isfinite(fill):
            raise TypeError(f"{field}.averageFill must be a finite number")
        _require_fields(course, field, bool, "isFilled")
        _require_fields(
            course,
            field,
            int,
            "sectionCount",
            "fullSectionCount",
            "enrolled",
            "capacity",
            "left",
            minimum=0,
        )
        _require_fields(course, field, str, "limitingType", nullable=True)
        _require_fields(course, field, int, "atSlotStart", nullable=True, minimum=0)
        _require_fields(course, field, int, "fullBy", minimum=-1)
        if course["fullBy"] >= slot_count:
            raise ValueError(f"{field}.fullBy is outside the slot list")
        availability = course["availability"]
        if availability is not None:
            context = f"{field}.availability"
            _require_fields(availability, context, str, "status", "compact", "sentence")
            if availability["status"] not in SUMMARY_AVAILABILITY_STATUSES:
                raise ValueError(
                    f"{context}.status must describe a full course or no seats"
                )


def _validate_index(index: Any, timestamp_count: int, context: str) -> int:
    if isinstance(index, bool) or not isinstance(index, int):
        raise TypeError(f"{context}.timestampIdx must be an integer")
    if index < 0 or index >= timestamp_count:
        raise ValueError(f"{context}.timestampIdx is outside the department table")
    return index


def _validate_changes(value: Any, timestamp_count: int, context: str) -> None:
    for index, event in enumerate(_list(value, context)):
        field = f"{context}[{index}]"
        change = _mapping(event, field)
        if change.keys() - _CHANGE_FIELDS:
            raise ValueError(f"{field} has unsupported fields")
        _require_fields(change, field, str, "course", "section", "kind")
        if (
            not change["course"]
            or not change["section"]
            or change["kind"] not in CHANGE_KINDS
        ):
            raise ValueError(f"{field} has an invalid course, section, or kind")
        if type(change.get("t")) is not int or not 0 <= change["t"] < timestamp_count:
            raise ValueError(f"{field}.t is outside the timestamp table")
        for key in ("value", "over"):
            if key in change:
                _require_fields(change, field, int, key)
        if "related" in change:
            _require_fields(change, field, str, "related")
        for key in ("old", "new"):
            if key in change and type(change[key]) not in (str, int):
                raise TypeError(f"{field}.{key} must be a string or integer")


def _validate_history_row(
    value: Any, timestamp_count: int, context: str, *, section: bool
) -> int:
    row = _list(value, context)
    if len(row) not in ((3, 4) if section else (2,)):
        raise ValueError(f"{context} has an invalid history row length")
    index = _validate_index(row[0], timestamp_count, context)
    if section:
        if any(type(count) is not int or count < 0 for count in row[1:3]):
            raise ValueError(
                f"{context} enrollment and capacity must be non-negative integers"
            )
    if (not section or len(row) == 4) and (
        type(row[-1]) not in (int, float) or not isfinite(row[-1])
    ):
        raise ValueError(f"{context}.fill must be a finite number")
    return index


def _validate_department_v3(
    department_payload: dict[str, Any], semester: str, department: str
) -> None:
    if not isinstance(department_payload, dict):
        raise TypeError(f"department {department} must be an object")
    if department_payload.get("schemaVersion") != DEPARTMENT_SCHEMA_VERSION:
        raise ValueError(f"department {department} has an unsupported schemaVersion")
    if department_payload.get("kind") != "department-detail":
        raise ValueError(f"department {department} has an unsupported kind")
    if department_payload.get("semester") != semester:
        raise ValueError(
            f"department {department} semester does not match the manifest"
        )
    if department_payload.get("department") != department:
        raise ValueError(f"department payload identity does not match {department}")
    timestamps = _list(
        department_payload.get("timestamps"),
        f"department {department}.timestamps",
    )
    if any(not isinstance(timestamp, str) for timestamp in timestamps):
        raise TypeError(f"department {department}.timestamps must contain strings")
    if timestamps != sorted(set(timestamps)):
        raise ValueError(
            f"department {department}.timestamps must be sorted and unique"
        )
    extra = _list(
        department_payload.get("extraChangeTimestamps"),
        "department.extraChangeTimestamps",
    )
    if any(not isinstance(time, str) for time in extra):
        raise TypeError("department.extraChangeTimestamps must contain strings")
    _validate_previous_seen(
        department_payload, "previousSeenAt", timestamps, "department"
    )
    _validate_previous_seen(
        department_payload, "extraChangePreviousSeenAt", extra, "department"
    )
    if extra != sorted(set(extra) - set(timestamps)):
        raise ValueError("department.extraChangeTimestamps must be sorted and distinct")
    _validate_changes(
        department_payload.get("changes"),
        len(timestamps) + len(extra),
        "department.changes",
    )
    courses = _mapping(
        department_payload.get("courses"),
        f"department {department}.courses",
    )
    referenced: set[int] = set()
    for code, value in courses.items():
        course = _mapping(value, f"department {department}.courses.{code}")
        if course.get("code") != code:
            raise ValueError(f"department course key {code!r} does not match its code")
        if course.get("department") != department:
            raise ValueError(f"department course {code} has the wrong department")
        _text(course.get("title"), f"department {department}.courses.{code}.title")
        _number(
            course.get("averageFill"),
            f"department {department}.courses.{code}.averageFill",
        )
        if not isinstance(course.get("isFilled"), bool):
            raise TypeError(f"department course {code}.isFilled must be a boolean")
        sections = _mapping(
            course.get("sections"),
            f"department {department}.courses.{code}.sections",
        )
        for section_code, value in sections.items():
            section = _mapping(
                value,
                f"department {department}.courses.{code}.sections.{section_code}",
            )
            _text(section.get("type"), "section.type")
            _text(section.get("instructor"), "section.instructor")
            _integer(section.get("currentEnrollment"), "section.currentEnrollment")
            _integer(section.get("currentCapacity"), "section.currentCapacity")
            _number(section.get("currentFill"), "section.currentFill")
            if any(
                seats is not None and (type(seats) is not int or seats < 0)
                for seats in _list(section.get("slotSeats"), "section.slotSeats")
            ):
                raise ValueError("section.slotSeats must contain seat counts or null")

        average_history = _list(
            course.get("averageHistory"),
            f"department {department}.courses.{code}.averageHistory",
        )
        for index, point in enumerate(average_history):
            referenced.add(
                _validate_history_row(
                    point,
                    len(timestamps),
                    f"department {department}.courses.{code}.averageHistory[{index}]",
                    section=False,
                )
            )

        section_history = _mapping(
            course.get("sectionHistory"),
            f"department {department}.courses.{code}.sectionHistory",
        )
        for section_code, points in section_history.items():
            for index, point in enumerate(
                _list(
                    points,
                    f"department {department}.courses.{code}.sectionHistory.{section_code}",
                )
            ):
                referenced.add(
                    _validate_history_row(
                        point,
                        len(timestamps),
                        f"department {department}.courses.{code}.sectionHistory.{section_code}[{index}]",
                        section=True,
                    )
                )

        for index, event in enumerate(
            _list(
                course.get("events"),
                f"department {department}.courses.{code}.events",
            )
        ):
            event = _mapping(
                event,
                f"department {department}.courses.{code}.events[{index}]",
            )
            if "timestampIdx" in event:
                referenced.add(
                    _validate_index(
                        event["timestampIdx"],
                        len(timestamps),
                        f"department {department}.courses.{code}.events[{index}]",
                    )
                )
    if referenced != set(range(len(timestamps))):
        raise ValueError(
            f"department {department}.timestamps contains an unreferenced timestamp"
        )


def build_frontend_payloads_v3(
    *,
    data: dict[str, Any],
    milestones: list[dict[str, Any]],
    semester: str,
    registrar_files: dict[str, str] | None = None,
) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """Build the versioned summary and lazy department-detail payloads."""
    data = _mapping(data, "data")
    snapshot_timestamps = _source_snapshot_timestamps(data)
    latest_snapshot = _latest_snapshot(data)
    source_last_report = _value(data, "lastReportTime", "lrt")
    last_report_time = (
        _text(source_last_report, "data.lastReportTime")
        if source_last_report is not None
        else (latest_snapshot["observedAt"] if latest_snapshot else None)
    )

    source_courses = _mapping(
        _value(data, "courses", "cr", default={}),
        "data.courses",
    )
    summary_courses: dict[str, dict[str, Any]] = {}
    normalised_courses: dict[str, dict[str, Any]] = {}
    departments: dict[str, dict[str, Any]] = {}
    for raw_code, raw_course in sorted(
        source_courses.items(), key=lambda item: str(item[0])
    ):
        code = _text(raw_code, "data.courses key")
        course = _mapping(raw_course, f"data.courses.{code}")
        course_payload, timestamps = _normalise_course(
            code,
            course,
            snapshot_timestamps,
        )
        department = course_payload["department"]
        normalised_courses[code] = course_payload
        department_payload = departments.setdefault(
            department,
            {
                "schemaVersion": DEPARTMENT_SCHEMA_VERSION,
                "kind": "department-detail",
                "semester": semester,
                "department": department,
                "timestamps": [],
                "courses": {},
            },
        )
        department_payload["courses"][code] = course_payload
        department_payload["timestamps"].extend(timestamps)

        sections = course_payload["sections"]
        instructors = {
            instructor_identity(section["instructor"]): clean_instructor_text(
                section["instructor"]
            )
            for section in sections.values()
            if instructor_identity(section["instructor"])
        }
        availability = course_payload["availability"]
        summary_courses[code] = {
            "code": code,
            "department": department,
            "title": course_payload["title"],
            "instructors": sorted(instructors.values(), key=str.casefold),
            "averageFill": course_payload["averageFill"],
            "isFilled": course_payload["isFilled"],
            "sectionCount": len(sections),
            "fullSectionCount": sum(
                is_full(section["currentEnrollment"], section["currentCapacity"])
                for section in sections.values()
            ),
            "availability": (
                {key: availability[key] for key in ("status", "compact", "sentence")}
                if availability["status"] in SUMMARY_AVAILABILITY_STATUSES
                else None
            ),
        }

    summary_milestones = _normalise_milestones(milestones)
    slots = [
        _parse_registrar_timestamp(milestone["time"])
        for milestone in summary_milestones
        if milestone["kind"] == "slot"
    ]
    dates = [_parse_registrar_timestamp(time) for time in snapshot_timestamps]

    def observed_index(time):
        return bisect_right(dates, time) - 1 if dates and time <= dates[-1] else -1

    slot_starts = [observed_index(slot) for slot in slots]
    heatmap_starts = [
        observed_index(_parse_registrar_timestamp(milestone["time"]))
        for milestone in summary_milestones
        if milestone["kind"] == "slot" or milestone["label"] in {"Drop", "Close"}
    ]
    snapshot_slots = [bisect_right(slots, time) - 1 for time in dates]
    section_runs = data.get("sectionRuns", {})
    aggregates = build_summary_aggregates(
        courses=normalised_courses,
        summary_courses=summary_courses,
        milestones=summary_milestones,
        snapshot_timestamps=snapshot_timestamps,
        as_of_text=latest_snapshot["observedAt"] if latest_snapshot else None,
        section_runs=section_runs,
    )

    snapshot_indices = {time: index for index, time in enumerate(snapshot_timestamps)}
    previous_seen = {
        current: previous.get("lastSeenAt", time)
        for current, previous, time in zip(
            dates[1:],
            _source_snapshots(data)[:-1],
            snapshot_timestamps[:-1],
            strict=True,
        )
    }

    def previous_seen_at(timestamps: list[str]) -> list[str | None]:
        return [
            previous_seen.get(_parse_registrar_timestamp(time)) for time in timestamps
        ]

    all_events = data.get("changeEvents")
    changes_by_department: defaultdict[str, list[TimedChange]] = defaultdict(list)
    overview_changes: list[TimedChange] = []
    for code in sorted(normalised_courses.keys() | section_runs.keys()):
        course = normalised_courses.get(code)
        runs = section_runs.get(code, {})
        if all_events is None:
            events = course["events"] if course is not None else []
        else:
            events = [
                _normalise_event(
                    event, snapshot_timestamps, f"course {code} change event"
                )
                for event in all_events.get(code, ())
            ]
        classified = classify_course_events(
            code,
            events,
            runs,
            snapshot_indices,
            course["sections"] if course is not None else {},
        )
        fills = net_fills(code, runs, snapshot_timestamps, snapshot_slots, slot_starts)
        if classified or fills:
            department = (
                course["department"]
                if course is not None
                else max(
                    (history[-1] for history in runs.values()), key=lambda run: run.last
                ).state.department
            )
            changes_by_department[department].extend(classified + fills)
            overview_changes.extend(classified)

        if course is not None:
            for section, state in course["sections"].items():
                history = runs.get(section, [])
                state["slotSeats"] = [
                    max(0, observed.capacity - observed.enrollment)
                    if (observed := _section_at(history, index)) is not None
                    else None
                    for index in heatmap_starts
                ]

    for department_payload in departments.values():
        timestamps = sorted(set(department_payload["timestamps"]))
        department_payload["timestamps"] = timestamps
        department_payload["previousSeenAt"] = previous_seen_at(timestamps)
        timestamp_indices = {
            timestamp: index for index, timestamp in enumerate(timestamps)
        }
        department_payload["courses"] = {
            code: _materialise_course_history(course, timestamp_indices)
            for code, course in sorted(department_payload["courses"].items())
        }
        changes = changes_by_department.get(department_payload["department"], [])
        # Keep the original indexes for raw events and legacy history points.
        extra = sorted({time for time, _ in changes} - timestamp_indices.keys())
        change_indices = {
            **timestamp_indices,
            **{time: index for index, time in enumerate(extra, start=len(timestamps))},
        }
        department_payload["extraChangeTimestamps"] = extra
        department_payload["extraChangePreviousSeenAt"] = previous_seen_at(extra)
        department_payload["changes"] = [
            {"t": change_indices[time], **change}
            for time, change in sorted(
                changes, key=lambda item: _parse_registrar_timestamp(item[0])
            )
        ]

    activity = summarise_events(
        overview_changes,
        aggregates["dayWindow"],
        section_runs,
        snapshot_timestamps,
        summary_milestones,
        before_registration=bool(slots and dates and dates[-1] < slots[0]),
    )
    summary = {
        "schemaVersion": SUMMARY_SCHEMA_VERSION,
        "kind": "semester-summary",
        "semester": semester,
        "lastReportTime": last_report_time,
        "snapshotCount": len(snapshot_timestamps),
        "currentSnapshot": latest_snapshot,
        "milestones": summary_milestones,
        "courses": {code: summary_courses[code] for code in sorted(summary_courses)},
        **aggregates,
        **({"registrarFiles": registrar_files} if registrar_files else {}),
        **activity,
        "previousSeenAt": previous_seen_at(activity["timestamps"]),
    }
    # publish_semester validates both payloads before anything is written.
    return summary, departments


def _validate_previous_seen(
    data: dict[str, Any], field: str, timestamps: list[str], context: str
) -> None:
    times = _list(data.get(field), f"{context}.{field}")
    if len(times) != len(timestamps):
        raise ValueError(f"{context}.{field} must align with its timestamps")
    for time in times:
        if time is not None:
            _parse_registrar_timestamp(_text(time, f"{context}.{field}"))


def _validate_course_index(
    payload: dict[str, Any], semester: str, generated_at: str, spark_count: int
) -> None:
    if type(payload.get("schemaVersion")) is not int or (
        payload["schemaVersion"] != COURSE_INDEX_SCHEMA_VERSION
    ):
        raise ValueError("course index has an unsupported schemaVersion")
    if (
        payload.get("semester") != semester
        or payload.get("generatedAt") != generated_at
    ):
        raise ValueError("course index does not match the manifest")
    timestamps = _list(payload.get("timestamps"), "course index.timestamps")
    for timestamp in timestamps:
        _parse_registrar_timestamp(timestamp)
    for code, value in _mapping(payload.get("courses"), "course index.courses").items():
        context = f"course index.courses.{code}"
        row = _list(value, context)
        if not code or len(row) != 6:
            raise ValueError(f"{context} must be a six-field course row")
        sections, spark, deltas, chips, level, seats_left_delta = row
        for section in _list(sections, f"{context}.sections"):
            if (
                not isinstance(section, list)
                or len(section) != 4
                or not isinstance(section[0], str)
                or not section[0]
                or not isinstance(section[1], str)
                or any(type(count) is not int or count < 0 for count in section[2:])
            ):
                raise ValueError(f"{context}.sections contains an invalid section row")
        _validate_spark(spark, spark_count, f"{context}.spark")
        if any(
            type(delta) is not int or not delta
            for delta in _list(deltas, f"{context}.capDeltas")
        ):
            raise ValueError(f"{context}.capDeltas must contain nonzero integers")
        _validate_changes(chips, len(timestamps), f"{context}.chips")
        if len(chips) > 3 or any(change["course"] != code for change in chips):
            raise ValueError(
                f"{context}.chips must contain at most three events for {code}"
            )
        if type(level) is not int or level < 0 or level % 100:
            raise ValueError(f"{context}.level must be a non-negative multiple of 100")
        if seats_left_delta is not None and type(seats_left_delta) is not int:
            raise ValueError(f"{context}.seatsLeftDelta must be an integer or null")


def publish_semester(
    output_root: Path,
    *,
    semester_slug: str,
    semester: str,
    current_snapshot: dict[str, Any] | None,
    summary: dict[str, Any],
    departments: dict[str, dict[str, Any]],
    data: dict[str, Any],
    forecast: dict[str, Any] | None = None,
    forecast_live: dict[str, Any] | None = None,
    priorities: PriorityDocument | None = None,
    generated_at: str | None = None,
    hook: PublicationHook | None = None,
) -> PublicationResult:
    """Publish blobs and an immutable manifest, replacing the pointer last."""
    root = output_root.resolve()
    semester_root = root / "data" / semester_slug
    pointer_path = semester_root / "manifest.json"
    blobs_root = root / "data" / "blobs"
    manifests_root = semester_root / "manifests"

    if not isinstance(departments, dict):
        raise TypeError("departments must be an object")
    wire_summary = {
        **summary,
        "courses": {
            code: [course.get(field, _MISSING) for field in _SUMMARY_COURSE_FIELDS]
            for code, course in _mapping(
                summary.get("courses"), "summary.courses"
            ).items()
        },
    }
    _validate_summary_v3(wire_summary, semester)
    wire_departments = {
        department: _encode_department_history(payload)
        for department, payload in departments.items()
    }
    for department, payload in wire_departments.items():
        _validate_department_v3(payload, semester, department)

    if current_snapshot is None:
        normalised_snapshot = None
        effective_generated_at = generated_at or EMPTY_GENERATED_AT
    else:
        normalised_snapshot = _normalise_snapshot(
            _mapping(current_snapshot, "currentSnapshot"),
            "currentSnapshot",
        )
        effective_generated_at = generated_at or normalised_snapshot["observedAt"]
        if not isinstance(effective_generated_at, str) or not effective_generated_at:
            raise ValueError(
                "generated_at is required when currentSnapshot.observedAt is unavailable"
            )

    course_index = build_course_index(
        summary=summary,
        departments=departments,
        section_runs=data.get("sectionRuns", {}),
        snapshot_timestamps=_source_snapshot_timestamps(data),
        generated_at=effective_generated_at,
        schema_version=COURSE_INDEX_SCHEMA_VERSION,
    )
    _validate_course_index(
        course_index, semester, effective_generated_at, _opened_milestone_count(summary)
    )
    course_index_payload = _canonical_bytes(course_index)
    course_index_hash = _sha256(course_index_payload)
    summary_payload = _canonical_bytes(wire_summary)
    summary_hash = _sha256(summary_payload)
    department_payloads = {
        name: (_canonical_bytes(payload))
        for name, payload in sorted(wire_departments.items())
    }
    department_hashes = {
        name: _sha256(payload) for name, payload in department_payloads.items()
    }
    optional_payloads = {}
    if forecast is not None:
        optional_payloads["forecast"] = (
            FORECAST_SCHEMA_VERSION,
            _canonical_bytes(validate_forecast(forecast, semester)),
        )
        if forecast_live is not None:
            validated_live = validate_live_forecast(forecast_live, semester)
            if validated_live["forecastBuiltAt"] == forecast["builtAt"]:
                optional_payloads["forecastLive"] = (
                    LIVE_SCHEMA_VERSION,
                    _canonical_bytes(validated_live),
                )
    if priorities is not None:
        optional_payloads["priorities"] = (
            PRIORITIES_SCHEMA_VERSION,
            _canonical_bytes(build_public_priorities(priorities, semester)),
        )
        # Offline archive imports supply historical priorities only.
        if priorities["fetchedAt"] is not None:
            optional_payloads["tags"] = (
                TAGS_SCHEMA_VERSION,
                _canonical_bytes(build_public_tags(semester, wire_summary["courses"])),
            )
    optional_hashes = {
        key: _sha256(payload) for key, (_, payload) in optional_payloads.items()
    }
    identity = {
        "manifestVersion": MANIFEST_VERSION,
        "dataModelVersion": DATA_MODEL_VERSION_V3,
        "summarySchemaVersion": SUMMARY_SCHEMA_VERSION,
        "departmentSchemaVersion": DEPARTMENT_SCHEMA_VERSION,
        "semester": semester,
        "currentSnapshot": normalised_snapshot,
        "summary": summary_hash,
        "courseIndex": course_index_hash,
        "departments": department_hashes,
        **optional_hashes,
    }
    build_id = _sha256(_canonical_bytes(identity))[:24]
    current_ref = f"manifests/{build_id}.json"

    manifest = {
        "manifestVersion": MANIFEST_VERSION,
        "dataModelVersion": DATA_MODEL_VERSION_V3,
        "buildId": build_id,
        "semester": semester,
        "generatedAt": effective_generated_at,
        "currentSnapshot": normalised_snapshot,
        "summary": {
            "schemaVersion": SUMMARY_SCHEMA_VERSION,
            "url": f"../../blobs/{summary_hash}.json",
            "sha256": summary_hash,
            "bytes": len(summary_payload),
        },
        "courseIndex": {
            "schemaVersion": COURSE_INDEX_SCHEMA_VERSION,
            "url": f"../../blobs/{course_index_hash}.json",
            "sha256": course_index_hash,
            "bytes": len(course_index_payload),
        },
        "departments": {
            name: {
                "schemaVersion": DEPARTMENT_SCHEMA_VERSION,
                "url": f"../../blobs/{department_hashes[name]}.json",
                "sha256": department_hashes[name],
                "bytes": len(department_payloads[name]),
            }
            for name in department_payloads
        },
    }
    for key, (version, payload) in optional_payloads.items():
        digest = optional_hashes[key]
        manifest[key] = {
            "schemaVersion": version,
            "url": f"../../blobs/{digest}.json",
            "sha256": digest,
            "bytes": len(payload),
        }
    prior_pointer = _read_json(pointer_path) if pointer_path.exists() else None
    if prior_pointer and prior_pointer.get("manifestVersion") != MANIFEST_VERSION:
        prior_pointer = None
    if (
        prior_pointer
        and prior_pointer.get("current") == current_ref
        and prior_pointer.get("currentManifest") is not None
    ):
        return PublicationResult(
            status="unchanged",
            pointer_path=pointer_path,
            manifest_path=semester_root / current_ref,
            build_id=build_id,
            blobs_written=0,
        )

    if hook:
        hook("blobs", "before")
    blobs_written = int(
        _write_once(blobs_root / f"{summary_hash}.json", summary_payload)
    )
    blobs_written += int(
        _write_once(blobs_root / f"{course_index_hash}.json", course_index_payload)
    )
    for key, (_, payload) in optional_payloads.items():
        blobs_written += int(
            _write_once(blobs_root / f"{optional_hashes[key]}.json", payload)
        )
    for name, payload in department_payloads.items():
        blobs_written += int(
            _write_once(blobs_root / f"{department_hashes[name]}.json", payload)
        )
    if hook:
        hook("blobs", "after")

    manifest_path = manifests_root / f"{build_id}.json"
    if hook:
        hook("manifest", "before")
    _write_once(manifest_path, _canonical_bytes(manifest))
    if hook:
        hook("manifest", "after")

    previous = None
    if prior_pointer:
        prior_current = prior_pointer.get("current")
        previous = (
            prior_pointer.get("previous")
            if prior_current == current_ref
            else prior_current
        )
    pointer = {
        "manifestVersion": MANIFEST_VERSION,
        "current": current_ref,
        "previous": previous,
        # Inlined so the first render needs no second round trip; blob URLs
        # still resolve against the `current` manifest file.
        "currentManifest": manifest,
    }
    if hook:
        hook("pointer", "before")
    _replace_json(pointer_path, pointer)
    if hook:
        hook("pointer", "after")
    return PublicationResult(
        status="published",
        pointer_path=pointer_path,
        manifest_path=manifest_path,
        build_id=build_id,
        blobs_written=blobs_written,
    )
