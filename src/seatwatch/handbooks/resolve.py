"""Resolve handbook categories against the course codes in a semester."""

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

from .loader import Handbook, Row

_CODE = re.compile(r"([A-Z]+)\s*(\d{3})([A-Z]*)")


def _codes(item: str) -> frozenset[str]:
    return frozenset(
        f"{match[1]} {match[2]}{match[3]}"
        for code in item.upper().split("/")
        if (match := _CODE.fullmatch(code.strip()))
    )


@dataclass(frozen=True)
class Rule:
    departments: frozenset[str] = frozenset()
    minimum: int = 0
    maximum: int = 1000
    excluded_departments: frozenset[str] = frozenset()
    excluded_codes: frozenset[str] = frozenset()
    exclude_required: bool = False

    @classmethod
    def parse(cls, item: str) -> "Rule":
        departments: set[str] = set()
        excluded_departments: set[str] = set()
        excluded: set[str] = set()
        minimum, maximum = 0, 1000
        exclude_required = False
        for clause in re.split(r"\s+(?=dept:|level|!)", item.strip()):
            if match := re.fullmatch(r"dept:([A-Z]+(?:,[A-Z]+)*)", clause):
                departments.update(match[1].split(","))
            elif match := re.fullmatch(r"!dept:([A-Z]+(?:,[A-Z]+)*)", clause):
                excluded_departments.update(match[1].split(","))
            elif match := re.fullmatch(r"level>=(\d{3})", clause):
                minimum = max(minimum, int(match[1]))
            elif match := re.fullmatch(r"level<(\d{3})", clause):
                maximum = min(maximum, int(match[1]))
            elif match := re.fullmatch(r"!code:([A-Z]+\s+\d{3}[A-Z]*)", clause):
                excluded.update(_codes(match[1]))
            elif clause == "!required":
                exclude_required = True
            else:
                msg = f"Invalid handbook rule token {clause!r}"
                raise ValueError(msg)
        return cls(
            frozenset(departments),
            minimum,
            maximum,
            frozenset(excluded_departments),
            frozenset(excluded),
            exclude_required,
        )

    def matches(
        self, aliases: frozenset[str], required: set[str], equivalents: dict[str, str]
    ) -> bool:
        if aliases & {equivalents.get(code, code) for code in self.excluded_codes}:
            return False
        if self.exclude_required and aliases & required:
            return False
        if any(code.split()[0] in self.excluded_departments for code in aliases):
            return False
        return any(
            (not self.departments or match[1] in self.departments)
            and self.minimum <= int(match[2]) < self.maximum
            for code in aliases
            if (match := _CODE.fullmatch(code))
        )


@dataclass
class Resolution:
    categories: dict[tuple[str, str], set[str]] = field(default_factory=dict)
    unmatched: list[Row] = field(default_factory=list)

    @property
    def tags(self) -> dict[str, set[str]]:
        by_code: dict[str, set[str]] = {}
        for (_, tag), codes in self.categories.items():
            for code in codes:
                by_code.setdefault(code, set()).add(tag)
        return by_code


def _matches(
    row: Row,
    catalog: dict[str, frozenset[str]],
    required: set[str],
    equivalents: dict[str, str],
) -> set[str]:
    if row.kind == "list":
        wanted = {equivalents.get(code, code) for code in _codes(row.item)}
        return {code for code, aliases in catalog.items() if aliases & wanted}
    if row.kind == "rule":
        rule = Rule.parse(row.item)
        return {
            code
            for code, aliases in catalog.items()
            if rule.matches(aliases, required, equivalents)
        }
    msg = f"Invalid handbook row kind {row.kind!r} on page {row.source_page}"
    raise ValueError(msg)


def resolve_program(
    handbook: Handbook, program: str, courses: Iterable[str]
) -> Resolution:
    """Return category matches and unmatched source rows for one program."""
    equivalents = handbook.equivalents
    catalog = {
        code: aliases | {equivalents.get(alias, alias) for alias in aliases}
        for code in courses
        if (aliases := _codes(code))
    }
    rows = [
        (row, handbook.shared.get(row.item, ()) if row.kind == "shared" else (row,))
        for row in handbook.rows
        if row.program == program
    ]
    required_courses = {
        code
        for row, contents in rows
        if row.requirement_type == "required"
        for item in contents
        if item.item
        for code in _matches(item, catalog, set(), equivalents)
    }
    required = {alias for code in required_courses for alias in catalog[code]}
    result = Resolution()
    for row, contents in rows:
        category = result.categories.setdefault((row.category, row.tag), set())
        if not contents:
            result.unmatched.append(row)
        for item in contents:
            matches = (
                _matches(item, catalog, required, equivalents) if item.item else set()
            )
            if row.requirement_type == "elective":
                matches = {code for code in matches if not catalog[code] & required}
            category.update(matches)
            if not matches:
                result.unmatched.append(item)
    return result
