"""Shared current-course registration availability semantics."""

from __future__ import annotations

import re
from collections import defaultdict
from typing import Any, TypedDict

COMPACT_TYPE_NAMES = {
    "L": "Lecture",
    "S": "Seminar",
    "R": "Recitation",
    "D": "Discussion",
    "B": "Lab",
    "Lb": "Lab",
    "Int": "Internship",
    "P": "Project",
    "IS": "Independent study",
    "T": "Tutorial",
}
SECTION_TYPE_NAMES = {
    **{code.upper(): name for code, name in COMPACT_TYPE_NAMES.items()},
    "PLB": "Lab",
    "CHLB": "Chemistry lab",
    "CLB": "Computer lab",
    "WSH": "Workshop",
    "CLINPRACT": "Clinical practice",
    "ACTLEARN": "Active learning",
}


class _Totals(TypedDict):
    enrollment: int
    capacity: int
    available: int
    openSections: int
    sectionCount: int


class _TypeTotals(_Totals):
    type: str


def normalize_section_type(value: object) -> str:
    """Return the canonical public name for a registrar section type."""
    text = re.sub(r"\s+", " ", str(value or "Other").strip())
    return SECTION_TYPE_NAMES.get(text.upper(), text) or "Other"


def seat_fill(enrollment: int, capacity: int) -> float:
    """Share of seats taken. A section without seats has fill 0."""
    return enrollment / capacity if capacity > 0 else 0.0


def is_full(enrollment: int, capacity: int) -> bool:
    """Whether a section has seats and all of them are taken."""
    return capacity > 0 and enrollment >= capacity


NO_SEATS = "No seats"


def seat_word(enrollment: int, capacity: int) -> str:
    """Short section state for the bot's seat tables."""
    if capacity <= 0:
        return NO_SEATS
    return "FULL" if is_full(enrollment, capacity) else "open"


NO_SEATS_AVAILABILITY: dict[str, Any] = {
    "kind": "seats",
    "available": 0,
    "limitingTypes": [],
    "types": [],
    "sentence": f"{NO_SEATS}.",
    "breakdown": "",
    "status": "no-seats",
    "compact": NO_SEATS.upper(),
}
FULL_STATUSES = frozenset({"full", "required-type-full"})


def _plural_type(value: str, count: int) -> str:
    if count == 1 or value.endswith("s"):
        return value
    return f"{value}s"


def _capacity(section: dict[str, Any]) -> int:
    return int(section.get("currentCapacity", section.get("cc", 0)) or 0)


def calculate_availability(sections: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Calculate registration places across all required section types.

    Sections without seats are ignored, unless every section has none: then the
    course has no seats, which is neither full nor open.
    """
    with_seats = {
        code: section for code, section in sections.items() if _capacity(section) > 0
    }
    if sections and not with_seats:
        return {**NO_SEATS_AVAILABILITY}
    sections = with_seats
    totals: dict[str, _Totals] = defaultdict(
        lambda: {
            "enrollment": 0,
            "capacity": 0,
            "available": 0,
            "openSections": 0,
            "sectionCount": 0,
        }
    )
    compact_types: dict[str, str] = {}
    for section in sections.values():
        raw_type = str(section.get("type", section.get("t")) or "Other")
        raw_label = re.sub(r"\s+", " ", raw_type.strip()) or "Other"
        section_type = normalize_section_type(raw_label)
        # Keep the existing registrar abbreviations in channel headings.
        compact_types[section_type] = COMPACT_TYPE_NAMES.get(raw_label, raw_label)
        enrollment = int(section.get("currentEnrollment", section.get("ce", 0)) or 0)
        capacity = _capacity(section)
        remaining = max(capacity - enrollment, 0)
        values = totals[section_type]
        values["enrollment"] += enrollment
        values["capacity"] += capacity
        values["available"] += remaining
        values["sectionCount"] += 1
        values["openSections"] += int(remaining > 0)

    ordered: list[_TypeTotals] = [
        {"type": section_type, **values}
        for section_type, values in sorted(totals.items(), key=lambda item: item[0])
    ]
    if not ordered:
        return {
            "kind": "seats",
            "available": 0,
            "limitingTypes": [],
            "types": [],
            "sentence": "No current sections.",
            "breakdown": "",
            "status": "empty",
            "compact": "NO SECTIONS",
        }

    available = min(item["available"] for item in ordered)
    limiting = [item["type"] for item in ordered if item["available"] == available]
    if len(ordered) == 1:
        item = ordered[0]
        noun = "seat" if available == 1 else "seats"
        sentence = (
            f"{available} {noun} open; "
            f"{item['enrollment']}/{item['capacity']} enrolled."
        )
        kind = "seats"
        status = "full" if available == 0 else "open"
        compact = "FULL" if available == 0 else "OPEN"
    else:
        noun = "place" if available == 1 else "places"
        limiting_text = " and ".join(value.lower() for value in limiting)
        every_type = len(limiting) == len(ordered)
        if available == 0:
            if len(limiting) == 1:
                subject = f"all {limiting[0]} sections are"
                compact = f"{compact_types[limiting[0]].upper()} FULL"
            elif len(limiting) == 2:
                subject = f"all {limiting[0]} and {limiting[1]} sections are"
                compact = (
                    " + ".join(sorted(compact_types[value] for value in limiting))
                    + " FULL"
                )
            else:
                subject = f"all required {'/'.join(limiting)} sections are"
                compact = "MULTIPLE TYPES FULL"
            sentence = (
                "No registration places left."
                if every_type
                else f"No registration places - {subject} full."
            )
            status = "required-type-full"
        else:
            sentence = f"{available} registration {noun} available."
            if not every_type:
                sentence += f" Limited by {limiting_text}."
            status = "open"
            compact = "OPEN"
        kind = "registration-places"

    breakdown = ", ".join(
        f"{_plural_type(item['type'], item['sectionCount'])} "
        f"{item['openSections']}/{item['sectionCount']} open"
        for item in ordered
    )
    if breakdown:
        breakdown += "."
    return {
        "kind": kind,
        "available": available,
        "limitingTypes": limiting,
        "types": ordered,
        "sentence": sentence,
        "breakdown": breakdown,
        "status": status,
        "compact": compact,
    }
