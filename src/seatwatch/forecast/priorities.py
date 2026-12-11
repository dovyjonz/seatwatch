"""Forecast features from the shared registrar priority parser."""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING

from seatwatch.priorities.parse import parse_pdf
from seatwatch.priorities.parse import parse_rows as parse_priority_rows

if TYPE_CHECKING:
    from collections.abc import Collection, Iterable, Mapping, Sequence
    from pathlib import Path

    from seatwatch.priorities.parse import Course
    from seatwatch.priorities.rules import Rule

_CODE = r"\b[A-Z]{2,5} [0-9]{3}[A-Z]?\b"
_PREREQUISITE = re.compile(r"\b[A-Z]{2,5} ([0-9]{3})")
_CATALOG_REFERENCE = re.compile(
    rf"(?P<code>{_CODE}(?:\s*/\s*{_CODE})*) (?:(?!{_CODE}).)*?"
    r"\((?P<id>[0-9]+)\)"
)


@dataclass
class CourseRules:
    tiers: tuple[list[Rule], list[Rule], list[Rule]]
    prereq: str
    coreq: str
    antireq: str
    has_prereq: bool
    has_coreq: bool
    has_antireq: bool
    n_prereq: int
    max_prereq_level: int
    permission: bool
    tiers_open: int
    p4_open: bool
    p1_n: int
    p1_school_only: bool


def _features(courses: Mapping[str, Course]) -> dict[str, CourseRules]:
    result = {}
    for code, course in courses.items():
        first, second, third, fourth = course["tiers"]
        raw_tiers = course["rawTiers"]
        prereq_levels = _PREREQUISITE.findall(course["prereq"])
        supplemental = [
            courses[part.strip()]["tiers"]
            for part in code.split("/")
            if part.strip() != code and part.strip() in courses
        ]
        # The v4 model feature counts printed fragments, including comma-bearing
        # names and permission text. Eligibility uses the shared parser's rules.
        p1_n = sum(bool(fragment.strip()) for fragment in raw_tiers[0].split(","))
        result[code] = CourseRules(
            tiers=(
                first + [rule for tiers in supplemental for rule in tiers[0]],
                second + [rule for tiers in supplemental for rule in tiers[1]],
                [*third, *fourth]
                + [
                    rule
                    for tiers in supplemental
                    for tier in tiers[2:]
                    for rule in tier
                ],
            ),
            prereq=course["prereq"],
            coreq=course["coreq"],
            antireq=course["antireq"],
            has_prereq=bool(course["prereq"]),
            has_coreq=bool(course["coreq"]),
            has_antireq=bool(course["antireq"]),
            n_prereq=len(prereq_levels),
            max_prereq_level=max((int(level[0]) for level in prereq_levels), default=0),
            permission=course["permission"],
            tiers_open=sum(map(bool, raw_tiers)),
            p4_open=bool(raw_tiers[3]),
            p1_n=p1_n,
            p1_school_only=bool(first)
            and all(
                rule["school"]
                and not rule["major"]
                and rule["year"] is None
                and not rule["undeclared"]
                for rule in first
            ),
        )
    return result


def parse_rows(
    rows: Iterable[Sequence[str | None]], *, known_majors: Collection[str] = ()
) -> dict[str, CourseRules]:
    """Extract forecast features from an already extracted registrar table."""
    return _features(parse_priority_rows(rows, known_majors=known_majors).courses)


def parse_priorities(
    pdf_path: Path, *, term: str | None = None, known_majors: Collection[str] = ()
) -> dict[str, CourseRules]:
    """Load forecast features by catalog code and validate the date if given a term."""
    parsed, created_at = parse_pdf(pdf_path, known_majors=known_majors)
    if term is not None:
        check_creation_date(term, created_at)
    return _features(parsed.courses)


def check_creation_date(term: str, created_at: str | None) -> None:
    """Print the point-in-time check and reject a PDF created at or after opening."""
    from seatwatch.config import get_timezone
    from seatwatch.registration import get_priority_milestones

    from .past_slots import SPRING_2025_SLOTS

    slots = [
        datetime.fromisoformat(slot["time"])
        for slot in get_priority_milestones(term)
        if not slot["label"].startswith("_")
    ]
    if not slots and term == "Spring 2025":
        slots = [datetime.fromisoformat(when) for when, _ in SPRING_2025_SLOTS]
    if not slots:
        raise ValueError(f"{term}: no registration slots configured")
    timezone = get_timezone()
    first = min(slots)
    first = (
        first.astimezone(timezone) if first.tzinfo else first.replace(tzinfo=timezone)
    )
    created = datetime.fromisoformat(created_at) if created_at else None
    if created is not None:
        created = (
            created.astimezone(timezone)
            if created.tzinfo
            else created.replace(tzinfo=timezone)
        )
    print(f"{term}: CreationDate {created}, first slot {first}")
    if created is None:
        raise ValueError(f"{term}: priority PDF has no readable CreationDate")
    if created >= first and term != "Spring 2026":
        raise ValueError(f"{term}: priority PDF was created at or after the first slot")


def catalog_id_groups(
    documents: Iterable[Mapping[str, CourseRules]], *, offered: Collection[str] = ()
) -> dict[int, list[str]]:
    """Collect catalog IDs with multiple codes, listing offered groups and codes first."""
    codes_by_id: dict[int, set[str]] = defaultdict(set)
    for document in documents:
        for course in document.values():
            for text in (course.prereq, course.coreq, course.antireq):
                for match in _CATALOG_REFERENCE.finditer(text):
                    code = "/".join(part.strip() for part in match["code"].split("/"))
                    codes_by_id[int(match["id"])].add(code)
    groups = {
        catalog_id: sorted(codes, key=lambda code: (code not in offered, code))
        for catalog_id, codes in codes_by_id.items()
        if len(codes) > 1
    }
    return dict(
        sorted(groups.items(), key=lambda entry: (entry[1][0] not in offered, entry[0]))
    )
