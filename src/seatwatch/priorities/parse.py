"""Read the registrar's twelve-column course requirements table."""

from collections import defaultdict
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from io import BytesIO
from pathlib import Path
from typing import TypedDict

from ..handbooks.loader import school_by_major
from .rules import (
    CourseRules,
    Rule,
    is_permission,
    known_major,
    normalize_rule,
    split_items,
)


class Credits(TypedDict):
    us: float | None
    ects: float | None


class Course(CourseRules):
    title: str
    credits: Credits
    prereq: str
    coreq: str
    antireq: str
    rawTiers: list[str]


class PriorityDocument(TypedDict):
    schemaVersion: int
    semester: str
    fetchedAt: str | None
    pdfCreatedAt: str | None
    programs: dict[str, list[str]]
    courses: dict[str, Course]


@dataclass
class ParsedPriorities:
    programs: dict[str, list[str]]
    courses: dict[str, Course]
    unknown_majors: list[str]


def _credit(text: str) -> float | None:
    return float(text) if text else None


def parse_rows(
    rows: Iterable[Sequence[str | None]], *, known_majors: Collection[str] = ()
) -> ParsedPriorities:
    """Parse extracted table rows without reading a PDF or writing any files."""
    course_rows = [
        [" ".join((cell or "").split()) for cell in row]
        for row in rows
        if len(row) == 12 and (row[0] or "").strip().isdigit() and row[1]
    ]
    cells = dict.fromkeys(cell for row in course_rows for cell in row[8:])
    # Find year-form names before splitting bare majors. The first pass uses
    # explicit item starters and aliases. The second also uses PDF names.
    pdf_majors = {
        rule["major"]
        for cell in cells
        for item in split_items(cell, known_majors)
        if (rule := normalize_rule(item)) and rule["year"] is not None and rule["major"]
    }
    major_names_for_splitting = pdf_majors.union(known_majors)
    items_by_cell = {
        cell: split_items(cell, major_names_for_splitting) for cell in cells
    }
    rules = {
        item: normalize_rule(item) for items in items_by_cell.values() for item in items
    }
    schools_by_major: dict[str, set[str]] = defaultdict(set)
    programs: dict[str, set[str]] = defaultdict(lambda: {"Undeclared"})
    major_names = {}
    for rule in rules.values():
        if rule is None or not (school := rule["school"]):
            continue
        if major := rule["major"]:
            name = major_names.setdefault(major.casefold(), major)
            schools_by_major[major.casefold()].add(school)
            programs[school].add(name)
        elif rule["year"] is not None or rule["undeclared"]:
            programs.setdefault(school, {"Undeclared"})

    scoped_rules: dict[str, list[Rule]] = {}
    unknown_majors = set()
    for item, rule in rules.items():
        if rule is None:
            scoped_rules[item] = []
            continue
        scoped_rules[item] = [rule]
        if major := rule["major"]:
            key = major.casefold()
            rule["major"] = major_names.get(key, major)
            if rule["school"] is not None:
                continue
            if schools := schools_by_major.get(key):
                scoped_rules[item] = [
                    {**rule, "school": school} for school in sorted(schools)
                ]
            elif not known_major(major):
                unknown_majors.add(major)

    # The PDF can name a major only without its school, such as Chemistry. Profiles
    # still need it listed, so take the school from the handbooks.
    handbook_schools = school_by_major()
    for rule in rules.values():
        if (
            rule
            and (major := rule["major"])
            and major.casefold() not in schools_by_major
            and (school := handbook_schools.get(major))
        ):
            programs[school].add(major)

    courses: dict[str, Course] = {}
    for _, code, title, us, ects, prereq, coreq, antireq, *cells in course_rows:
        courses.setdefault(
            code,
            {
                "title": title,
                "credits": {"us": _credit(us), "ects": _credit(ects)},
                "prereq": prereq,
                "coreq": coreq,
                "antireq": antireq,
                "permission": any(is_permission(cell) for cell in cells),
                "tiers": [
                    [
                        rule.copy()
                        for item in items_by_cell[cell]
                        for rule in scoped_rules[item]
                    ]
                    for cell in cells
                ],
                "rawTiers": cells,
            },
        )

    return ParsedPriorities(
        {
            school: sorted(majors, key=str.casefold)
            for school, majors in programs.items()
        },
        courses,
        sorted(unknown_majors, key=str.casefold),
    )


def _pdf_creation_date(value: object) -> str | None:
    if isinstance(value, str):
        text = value.removeprefix("D:").replace("'", "")
        pattern = "%Y%m%d%H%M%S" if len(text) == 14 else "%Y%m%d%H%M%S%z"
        try:
            return datetime.strptime(text, pattern).isoformat()
        except ValueError:
            return None
    return None


def parse_pdf(
    source: Path | BytesIO, *, known_majors: Collection[str] = ()
) -> tuple[ParsedPriorities, str | None]:
    """Read a PDF, releasing pdfplumber's per-page caches as we go."""
    import pdfplumber

    rows = []
    with pdfplumber.open(source) as pdf:
        for page in pdf.pages:
            rows.extend(row for table in page.extract_tables() for row in table)
            page.close()
        created_at = _pdf_creation_date(pdf.metadata.get("CreationDate"))

    parsed = parse_rows(rows, known_majors=known_majors)
    if not parsed.courses:
        raise ValueError("the priority PDF contains no course rows")
    return parsed, created_at
