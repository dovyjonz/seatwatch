"""Resolve handbook tags for a published semester's course catalog."""

from collections.abc import Collection
from typing import Any

from ..handbooks.loader import TABLES, entry_year, load_handbook
from ..handbooks.resolve import resolve_program

TAGS_SCHEMA_VERSION = 1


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
        profile_map[year] = {
            info.major: handbook.program_for_major(info.major)
            for info in handbook.programs.values()
        }
        by_program = {}
        for program in handbook.programs:
            by_course = resolve_program(handbook, program, courses).tags
            labels = sorted({label for tags in by_course.values() for label in tags})
            indices = {label: index for index, label in enumerate(labels)}
            by_program[program] = {
                "tags": labels,
                "courses": {
                    code: sorted(indices[label] for label in tags)
                    for code, tags in by_course.items()
                },
            }
        programs[year] = by_program
    return {
        "schemaVersion": TAGS_SCHEMA_VERSION,
        "semester": semester,
        "profileYears": [
            next((year for year in available_years if year <= enrollment_year), None)
            for enrollment_year in range(academic_year, academic_year - 5, -1)
        ],
        "profileMap": profile_map,
        "programs": programs,
    }
