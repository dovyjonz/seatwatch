"""Who registers earlier or later after a priority list change, as short text.

The words and names match the site's priority grid (``frontend/src/model/priority.mjs``).
"""

from collections import defaultdict
from collections.abc import Mapping, Sequence

from ..priorities.rules import (
    CourseRules,
    first_matching_tier,
    has_blank_priorities,
    majors_match,
)

YEARS = (5, 4, 3, 2, 1)  # oldest first, as slots open; 5 is Y5 and up
UNDECLARED = "Undeclared"
SCHOOL_LABELS = {"SOE": "SoE", "SOM": "SoM"}
# The code on a major's own courses, which students know it by.
MAJOR_CODES = {
    "Anthropology": "ANT",
    "Biological Sciences": "BIOL",
    "Business Administration (UG)": "BBA",
    "Chemical and Materials Engineering": "CHME",
    "Chemistry": "CHEM",
    "Civil and Environmental Engineering": "CEE",
    "Computer Science": "CSCI",
    "Economics": "ECON",
    "Electrical and Computer Engineering": "ELCE",
    "Geology": "GEOL",
    "History": "HST",
    "Mathematics": "MATH",
    "Mechanical and Aerospace Engineering": "MAE",
    "Mining Engineering": "MINE",
    "Nursing": "NUR",
    "Petroleum Engineering": "PETE",
    "Physics": "PHYS",
    "Political Science and International Relations": "PLS",
    "Robotics Engineering": "ROBT",
    "Sociology": "SOC",
    "World Languages, Literature and Culture": "WLL",
}

Programs = Mapping[str, Sequence[str]]
Group = tuple[str, str]  # school and major
Round = int | None


def priority_moves(
    old: CourseRules | None, new: CourseRules, programs: Programs
) -> tuple[int, list[tuple[str, str]]]:
    """How many years and groups moved, and each kind of move with who it concerns.

    A course new to the list has no moves, so its rounds are listed instead.
    """
    groups = _groups(old, new, programs)
    moves: dict[tuple[Round, Round], dict[int, list[Group]]] = defaultdict(dict)
    for year in YEARS:
        for group in groups:
            was, now = _round(old, group, year), _round(new, group, year)
            if was != now:
                moves[was, now].setdefault(year, []).append(group)
    size = sum(len(found) for years in moves.values() for found in years.values())
    return size, [
        (_label(*move, listed=old is not None), _who(moves[move], groups))
        for move in sorted(moves, key=_order)
    ]


def _groups(old: CourseRules | None, new: CourseRules, programs: Programs):
    groups = [
        (school, major) for school, majors in programs.items() for major in majors
    ]
    # The list can name a major without saying which school it is in, such as Chemistry.
    for course in (old, new):
        for rule in (rule for tier in (course or new)["tiers"] for rule in tier):
            major = rule["major"]
            if major and not any(majors_match(name, major) for _, name in groups):
                groups.append((rule["school"] or "", major))
    return groups


def _round(course: CourseRules | None, group: Group, year: int) -> Round:
    if course is None:
        return None
    if has_blank_priorities(course):
        return 1
    school, major = group
    undeclared = major == UNDECLARED
    tier = first_matching_tier(
        course["tiers"],
        school,
        None if undeclared else major,
        year,
        undeclared=undeclared,
    )
    return min(tier, 3) if tier else None


def _order(move: tuple[Round, Round]) -> tuple[int, int, int]:
    """Earlier, later, added, removed."""
    was, now = move
    if was and now:
        return (0 if now < was else 1, now, was)
    return (2, now, 0) if now else (3, was or 0, 0)


def _label(was: Round, now: Round, *, listed: bool) -> str:
    if was and now:
        return f"{'Earlier' if now < was else 'Later'}, P{was} to P{now}"
    if now:
        return f"Added to P{now}" if listed else f"P{now}"
    return f"Removed from P{was}"


def _who(years: Mapping[int, list[Group]], groups: Sequence[Group]) -> str:
    """Years and groups, such as "Y4+ BBA; Y3 SSH"; neighbours with equal groups join."""
    runs: list[tuple[list[int], list[Group]]] = []
    for year in YEARS:
        found = years.get(year, [])
        if runs and found == runs[-1][1]:
            runs[-1][0].append(year)
        else:
            runs.append(([year], found))
    return "; ".join(
        f"{_years(run)} {_names(found, groups)}" for run, found in runs if found
    )


def _years(run: list[int]) -> str:
    if len(run) == len(YEARS):
        return "All years"
    if run[0] == YEARS[0]:
        return f"Y{run[-1]}+"
    return f"Y{run[0]}" if len(run) == 1 else f"Y{run[-1]}–Y{run[0]}"


def _names(found: Sequence[Group], groups: Sequence[Group]) -> str:
    """A whole school once, nearly a whole one by who is left out."""
    if len(found) == len(groups):
        return "everyone"
    parts = []
    for school in dict.fromkeys(school for school, _ in groups):
        members = [major for name, major in groups if name == school]
        names = [major for name, major in found if name == school]
        missing = [major for major in members if major not in names]
        label = SCHOOL_LABELS.get(school, school)
        if not names:
            continue
        if school and len(names) > 1 and not missing:
            parts.append(label)
        elif school and len(missing) < len(names) - 1:
            left_out = sorted(_short(major, "undeclared") for major in missing)
            parts.append(f"{label} (except {', '.join(left_out)})")
        else:
            parts += sorted(_short(major, f"undeclared {label}") for major in names)
    return ", ".join(parts)


def _short(major: str, undeclared: str) -> str:
    return undeclared if major == UNDECLARED else MAJOR_CODES.get(major, major)
