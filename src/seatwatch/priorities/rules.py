"""Pure rule normalization and matching shared with enrollment forecasts."""

import hashlib
import json
import re
import tomllib
from collections.abc import Collection, Mapping
from pathlib import Path
from typing import Literal, TypedDict

with Path(__file__).with_name("aliases.toml").open("rb") as _file:
    _aliases = tomllib.load(_file)
_MAJOR_ALIASES: dict[str, str] = _aliases["majors"]
_MAJOR_NAMES = {
    spelling.casefold(): canonical
    for variant, canonical in _MAJOR_ALIASES.items()
    for spelling in (variant, canonical)
}
_SCHOOL_ALIASES: dict[str, dict[str, str]] = _aliases["schools"]
PRIORITY_ALIASES = {"majors": _MAJOR_ALIASES, "schools": _SCHOOL_ALIASES}
_SCHOOLS = {"GSB", "GSE", "NUSOM", "SCAI", "SOE", "SOM", "SON", "SPP", "SSH"} | set(
    _SCHOOL_ALIASES
)
_YEAR = re.compile(r"(\d+) year UG (\w+)(?: (.+))?", re.IGNORECASE)
_UNDECLARED = re.compile(r"Undeclared(?: (\w+))?", re.IGNORECASE)
_MODIFIER = r"\((?:pending graduation|ND-CC)\)"
_MODIFIERS = re.compile(_MODIFIER, re.IGNORECASE)
_PERMISSION = re.compile(
    r"\b(?:permission|add course form|(?:by )?school admin)\b", re.IGNORECASE
)


class Rule(TypedDict):
    school: str | None
    major: str | None
    year: int | None
    undeclared: bool


class Profile(TypedDict):
    school: str
    major: str | None
    year: int
    undeclared: bool


class CourseRules(TypedDict):
    permission: bool
    tiers: list[list[Rule]]
    rawTiers: list[str]


def has_blank_priorities(course: CourseRules) -> bool:
    """Whether the registrar left every priority cell empty.

    Unparsed text is not blank: it can restrict the course in words we don't read.
    """
    cells = course.get("rawTiers")
    return bool(cells) and not any(cell.strip() for cell in cells)


def course_aliases(codes: Collection[str]) -> dict[str, str]:
    """Map joint and split codes to their original keys, preferring exact matches."""
    aliases = {
        "/".join(part.strip() for part in code.split("/")): code for code in codes
    }
    for code in codes:
        aliases.setdefault(code.split("/", 1)[0].strip(), code)
    for code in codes:
        for part in code.split("/")[1:]:
            aliases.setdefault(part.strip(), code)
    return aliases


def resolve_course_code(code: str, aliases: Mapping[str, str]) -> str | None:
    parts = tuple(part.strip() for part in code.split("/"))
    return next(
        (aliases[key] for key in ("/".join(parts), *parts) if key in aliases), None
    )


def combined_course_rules[T: CourseRules](
    courses: Mapping[str, T], code: str | None
) -> CourseRules:
    """Take the matched PDF row and merge any separately listed cross-list tiers."""
    if code is None:
        return {"tiers": [[], [], [], []], "rawTiers": [], "permission": False}
    course = courses[code]
    supplemental = [
        courses[alias]
        for part in code.split("/")
        if (alias := part.strip()) != code and alias in courses
    ]
    return {
        "tiers": [
            tier + [rule for other in supplemental for rule in other["tiers"][index]]
            for index, tier in enumerate(course["tiers"])
        ],
        "rawTiers": course["rawTiers"]
        + [cell for other in supplemental for cell in other["rawTiers"]],
        "permission": course["permission"],
    }


def tiers_digest(rules: CourseRules) -> str:
    payload = json.dumps(
        {"permission": rules["permission"], "tiers": rules["tiers"]},
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode()).hexdigest()[:12]


class RoundResult(TypedDict):
    status: Literal["round", "notListed", "permission", "unknown"]
    round: int | None
    slot: str | None


def normalize_major(major: str) -> str:
    name = " ".join(major.split())
    return _MAJOR_NAMES.get(name.casefold(), name)


def known_major(major: str) -> bool:
    return major.casefold() in _MAJOR_NAMES


def majors_match(first: str, second: str) -> bool:
    left, right = (normalize_major(name).casefold() for name in (first, second))
    return (
        left == right
        or (len(left) >= 6 and left in right)
        or (len(right) >= 6 and right in left)
    )


def normalize_school(school: str, major: str | None = None) -> str:
    code = school.strip().upper()
    if major:
        for name, current in _SCHOOL_ALIASES.get(code, {}).items():
            if majors_match(name, major):
                return current
    return code


def is_permission(cell: str) -> bool:
    return bool(_PERMISSION.search(cell))


def split_items(cell: str, known_majors: Collection[str] = ()) -> list[str]:
    """Split only at commas followed by a recognizable item or the cell end."""
    names = _SCHOOLS | set(_MAJOR_NAMES) | {name.casefold() for name in known_majors}
    named_items = "|".join(
        re.escape(name) for name in sorted(names, key=lambda name: (-len(name), name))
    )
    item_start = (
        rf"(?:{_MODIFIER}\s*)*(?:\d+ year UG\b|Undeclared\b|"
        rf"(?:{named_items})(?:\s*{_MODIFIER})*\s*(?=,|$)|$)"
    )
    return [
        item.strip()
        for item in re.split(rf",\s*(?={item_start})", cell, flags=re.IGNORECASE)
        if item.strip()
    ]


def normalize_rule(
    item: str, *, major_schools: Mapping[str, str] | None = None
) -> Rule | None:
    """Normalize one item. Optional school lookup keys are case-folded major names."""
    item = " ".join(_MODIFIERS.sub(" ", item).split())
    if (
        not item
        or is_permission(item)
        or item.casefold().startswith("you are not in the current priority")
    ):
        return None

    school = major = None
    year = None
    undeclared = False
    if year_form := _YEAR.fullmatch(item):
        year_text, school, major = year_form.groups()
        year = min(int(year_text), 5)
        if major and _UNDECLARED.fullmatch(major):
            undeclared = True
            major = None
    elif (undeclared_form := _UNDECLARED.fullmatch(item)) and undeclared_form[1]:
        school = undeclared_form[1]
        undeclared = True
    elif item.upper() in _SCHOOLS:
        school = item
    else:
        major = normalize_major(item)
        if major_schools is not None:
            school = major_schools.get(major.casefold())

    major = normalize_major(major) if major else None
    return {
        "school": normalize_school(school, major) if school else None,
        "major": major,
        "year": year,
        "undeclared": undeclared,
    }


def matches_rule(
    rule: Rule,
    school: str,
    major: str | None,
    year: int,
    *,
    undeclared: bool = False,
    year_four_covers_five: bool = True,
) -> bool:
    """Match a rule against a profile or a census (school, major, year) cell."""
    undeclared = undeclared or (major or "").strip().casefold() == "undeclared"
    rule_school = rule["school"]
    rule_major = rule["major"]
    rule_year = rule["year"]
    return (
        (
            rule_school is None
            or normalize_school(rule_school, major) == normalize_school(school, major)
        )
        and (not rule["undeclared"] or undeclared)
        and (
            rule_major is None
            or (
                not undeclared and major is not None and majors_match(rule_major, major)
            )
        )
        and (
            rule_year is None
            or rule_year == min(year, 5)
            or (rule_year == 4 and year >= 4 and year_four_covers_five)
        )
    )


def first_matching_tier(
    tiers: list[list[Rule]],
    school: str,
    major: str | None,
    year: int,
    *,
    undeclared: bool = False,
) -> int | None:
    """Return the 1-based tier that first lists this cohort, or None.

    A year-4 rule covers year 5+ only when no rule in the course names year 5
    for the same cohort: an explicit year-5 rule wins.
    """
    covers = year < 5 or not any(
        rule["year"] == 5
        and matches_rule(rule, school, major, year, undeclared=undeclared)
        for tier in tiers
        for rule in tier
    )
    for index, tier in enumerate(tiers, start=1):
        if any(
            matches_rule(
                rule,
                school,
                major,
                year,
                undeclared=undeclared,
                year_four_covers_five=covers,
            )
            for rule in tier
        ):
            return index
    return None


def course_round(
    course: CourseRules | None, profile: Profile, *, all_rounds: Collection[int] = ()
) -> RoundResult:
    """Return the earliest matching round and the configured style of slot.

    A course with blank priorities is open to everyone from round one.
    """
    if course is None:
        return {"status": "unknown", "round": None, "slot": None}

    year = profile["year"]
    index = (
        1
        if has_blank_priorities(course)
        else first_matching_tier(
            course["tiers"],
            profile["school"],
            profile["major"],
            year,
            undeclared=profile["undeclared"],
        )
    )
    if index is not None:
        round_number = min(index, 3)
        group = "Y4+" if year >= 4 else f"Y{year}"
        slot = f"P{round_number}"
        if round_number not in all_rounds:
            slot = f"{slot} {group}"
        return {"status": "round", "round": round_number, "slot": slot}

    return {
        "status": "permission" if course["permission"] else "notListed",
        "round": None,
        "slot": None,
    }
