"""Resolve handbook tags for a published semester's course catalog."""

from collections.abc import Collection
from typing import Any

from ..handbooks.loader import CORE_TAGS, TABLES, entry_year, load_handbook
from ..handbooks.resolve import resolve_program

TAGS_SCHEMA_VERSION = 2

_LABELS = {
    "Major req": "Major requirements",
    "Computing core": "Computing requirement",
    "Math core": "Mathematics requirement",
    "Writing core": "Writing requirement",
    "Kazakh": "Kazakh language",
    "Russian": "Russian language",
    "Tech elective": "Technical elective",
    "NatSci elective": "Natural Sciences elective",
    "SocSci elective": "Social Sciences elective",
    "Hum elective": "Humanities elective",
    "PSIR elective": "Political Science and International Relations elective",
    "WLL elective": "World Languages, Literature and Culture elective",
}


def _tag(tag: str, requirement_types: set[str]) -> dict[str, str]:
    label = _LABELS.get(tag, tag)
    if requirement_types == {"conditional"}:
        condition = (
            "conditional on IELTS"
            if tag == "English for Academic Purposes"
            else "conditional"
        )
        label = f"{label} ({condition})"
    if tag in CORE_TAGS:
        group = "core"
    elif requirement_types == {"elective"}:
        group = "elective"
    else:
        group = "major"
    return {"id": tag, "label": label, "group": group}


def build_public_tags(semester: str, courses: Collection[str]) -> dict[str, Any]:
    academic_year = entry_year(semester, 1)
    available_years = sorted(
        (
            int(path.stem)
            for path in TABLES.glob("*.csv")
            if path.stem.isdecimal() and int(path.stem) <= academic_year
        ),
        reverse=True,
    )
    programs = {}
    profile_map = {}
    for year in available_years:
        handbook = load_handbook(year, TABLES)
        profile_map[year] = {}
        by_program = {}
        for program, info in handbook.programs.items():
            profile_map[year].setdefault(info.school, {})[info.major] = program
            by_course = resolve_program(handbook, program, courses).tags
            types: dict[str, set[str]] = {}
            for row in handbook.rows:
                if row.program == program:
                    types.setdefault(row.tag, set()).add(row.requirement_type)
            ids = sorted(types)
            indices = {tag: index for index, tag in enumerate(ids)}
            by_program[program] = {
                "tags": [_tag(tag, types[tag]) for tag in ids],
                "courses": {
                    code: sorted(indices[tag] for tag in tags)
                    for code, tags in by_course.items()
                },
            }
        programs[year] = by_program
    return {
        "schemaVersion": TAGS_SCHEMA_VERSION,
        "semester": semester,
        "profileMap": profile_map,
        "programs": programs,
    }
