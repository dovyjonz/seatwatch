"""Section features at registration start and exact research fill labels."""

from __future__ import annotations

from datetime import datetime, timedelta
from importlib import import_module
from math import nan
from typing import TYPE_CHECKING, Any

from seatwatch.config import get_timezone
from seatwatch.data.instructor_normalization import (
    clean_instructor_text,
    instructor_identity,
)
from seatwatch.registration import get_priority_milestones

from .past_slots import SPRING_2025_SLOTS
from .timeline import merge_xls, timeline

if TYPE_CHECKING:
    from pathlib import Path

    DataFrame = Any

OPENING = "P1 Y4+"
SLOTS = ("P1 Y3", "P1 Y2", "P1 Y1", "P2 Y4+", "P2 Y3", "P2 Y2", "P2 Y1", "P3")
TARGETS = tuple(f"full_{slot}" for slot in SLOTS)
HISTORY_LABELS = (*TARGETS, "cap_grew", "reopened")


def slot_times(term: str) -> dict[str, datetime]:
    timezone = get_timezone()
    slots = {}
    for item in get_priority_milestones(term):
        if item["label"].startswith("_"):
            continue
        slot = f"P{item['priority']}"
        if item["label"] != "ALL":
            slot += f" {item['label']}"
        slots[slot] = (
            datetime.fromisoformat(item["time"])
            .astimezone(timezone)
            .replace(tzinfo=None)
        )
    if not slots and term == "Spring 2025":
        slots = {slot: datetime.fromisoformat(when) for when, slot in SPRING_2025_SLOTS}
    if tuple(sorted(slots, key=slots.__getitem__)) != (OPENING, *SLOTS):
        raise ValueError(
            f"{term}: expected the full regular-term registration schedule"
        )
    return slots


def term_sections(
    database: Path, term: str, *, xls_index: Path | None = None, current: bool = False
) -> DataFrame:
    pd = import_module("pandas")

    rows = timeline(database)
    if xls_index is not None:
        rows = merge_xls(rows, xls_index)
    if current:
        latest = rows.groupby("section_id").tail(1)
        rows = rows[
            rows.section_id.isin(
                latest.loc[~latest.removed & latest.cap.gt(0), "section_id"]
            )
        ]
    # As in term_sections in the research, zero-capacity and removal rows do
    # not participate in the at-or-before lookup.
    rows = rows.loc[~rows.removed & rows.cap.gt(0)].sort_values("t", kind="stable")
    if rows.empty:
        raise ValueError(f"{term}: no sections with positive capacity")
    windows = slot_times(term)
    opening = windows[OPENING]
    last = rows.t.max()
    cutoff = opening - timedelta(minutes=1)
    end = windows["P3"] + timedelta(days=10)
    result = []
    for _, section in rows.groupby("section_id"):
        times = section.t
        pre = times.searchsorted(cutoff, side="left")
        start = section.iloc[max(0, pre - 1)]
        row = {
            "course": start.course,
            "sec": start.sec,
            "typ": start.typ,
            "prof": instructor_identity(start.instructor),
            "instructor": clean_instructor_text(start.instructor),
            "cap0": int(start.cap),
            "late_added": pre == 0,
            "pre_cap_change": start.cap / section.cap.iloc[0] - 1,
            "cap_grew": nan,
            "reopened": nan,
        }
        for slot in SLOTS:
            at = times.searchsorted(windows[slot], side="right")
            full = at > 0 and section.enr.iloc[at - 1] >= section.cap.iloc[at - 1]
            row[f"full_{slot}"] = nan if windows[slot] > last else float(full)
            fill = section.enr.iloc[at - 1] / section.cap.iloc[at - 1] if at else 0
            row[f"fill_{slot}"] = nan if windows[slot] > last else min(fill, 1.5)
        if end <= last:
            at_end = times.searchsorted(end, side="right")
            if at_end:
                row["cap_grew"] = float(section.cap.iloc[at_end - 1] > row["cap0"])
            if row["full_P2 Y4+"] == 1:
                at_round_two = times.searchsorted(windows["P2 Y4+"], side="right")
                later = section.iloc[at_round_two:at_end]
                row["reopened"] = float(
                    (
                        (later.enr < later.cap)
                        & (later.cap <= section.cap.iloc[at_round_two - 1])
                    ).any()
                )
        result.append(row)
    frame = pd.DataFrame(result).assign(term=term)
    frame["dept"] = frame.course.str.split().str[0]
    frame["level"] = pd.to_numeric(
        frame.course.str.extract(r"(\d)")[0], errors="coerce"
    )
    frame["key"] = frame.course.str.split("/").str[0].str.strip()
    return frame
