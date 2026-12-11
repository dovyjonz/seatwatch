"""Census projection and eligible seat-demand pools."""

from __future__ import annotations

from importlib import import_module
from math import nan
from typing import TYPE_CHECKING, Any

from seatwatch.priorities.rules import matches_rule
from seatwatch.website.config import semester_sort_key

if TYPE_CHECKING:
    from collections.abc import Mapping
    from pathlib import Path

    DataFrame = Any

    from seatwatch.priorities.rules import Rule

    from .priorities import CourseRules

_YEARS = range(1, 5)
_YEAR_COLUMNS = [f"p{tier}_y{year}" for year in _YEARS for tier in (1, 2)]


def cohorts(term: str, census_csv: Path) -> DataFrame:
    """Project the prior fall census, using the target academic year's school map."""
    pd = import_module("pandas")

    academic_year, season = semester_sort_key(term)
    census_year = academic_year - 1 if season == 0 else academic_year
    census = pd.read_csv(census_csv).rename(
        columns={"dim_major": "major", "dim_school": "school", "y": "year"}
    )
    census["school"] = census["school"].str.upper()
    source = census[census["term"] == f"Fall {census_year}"]
    if source.empty:
        raise ValueError(f"{term}: missing Fall {census_year} census in {census_csv}")
    cells = source.groupby(["major", "school", "year"], as_index=False)["value"].sum()
    if season == 0:
        # Use last fall's Y1 as the incoming cohort and project through Y6.
        incoming = cells[cells["year"] == 1].copy()
        cells["year"] += 1
        cells = pd.concat([incoming, cells[cells["year"] <= 6]], ignore_index=True)
    school_map = (
        census[census["term"] == f"Fall {academic_year}"]
        .groupby("major")["school"]
        .first()
    )
    # Undeclared students belong to distinct school cohorts. Their shared census
    # label cannot identify one school, even when a target-year map is available.
    declared = cells["major"].str.casefold() != "undeclared"
    cells["school"] = (
        cells["major"].map(school_map).where(declared).fillna(cells["school"])
    )
    return cells.groupby(["major", "school", "year"], as_index=False)["value"].sum()


def _pool_rule(rule: Rule) -> Rule:
    # A bare major uses the matching census cohort's school. The PDF's school
    # association still applies when the rule is matched against a student profile.
    if rule["major"] is not None and rule["year"] is None:
        return {**rule, "school": None}
    return rule


def first_tier(course: CourseRules) -> set[tuple[str | None, str, int | None, bool]]:
    return {
        (
            rule["school"],
            (rule["major"] or "").casefold(),
            rule["year"],
            rule["undeclared"],
        )
        for rule in map(_pool_rule, course.tiers[0])
    }


def pools(
    term: str,
    rules: Mapping[str, CourseRules],
    cohorts: DataFrame,
    *,
    previous: Mapping[str, CourseRules] | None = None,
) -> DataFrame:
    """Sum eligible cells, with tier 2 exclusive of tier 1.

    Pass the previous same-season rules for list_changed. Pool keys are first codes
    for model joins, and p1_pool is the model feature drawn from pool1.
    """
    pd = import_module("pandas")

    rows = []
    keys = set()
    cells = list(
        cohorts[["major", "school", "year", "value"]].itertuples(index=False, name=None)
    )
    history = previous or {}
    history_by_code = {
        code.split("/", 1)[0].strip(): course for code, course in history.items()
    }
    for code, course in history.items():
        for part in code.split("/")[1:]:
            history_by_code.setdefault(part.strip(), course)

    for code, course in rules.items():
        parts = [part.strip() for part in code.split("/")]
        key = parts[0]
        if key in keys:
            continue
        keys.add(key)
        earlier = next(
            (history_by_code[part] for part in parts if part in history_by_code), None
        )
        totals = dict.fromkeys(_YEAR_COLUMNS, 0.0)
        first_two_tiers = [list(map(_pool_rule, tier)) for tier in course.tiers[:2]]
        for major, school, year, value in cells:
            for number, tier in enumerate(first_two_tiers, start=1):
                if any(matches_rule(rule, school, major, year) for rule in tier):
                    totals[f"p{number}_y{min(year, 4)}"] += value
                    break
        first_pool = sum(totals[f"p1_y{year}"] for year in _YEARS)
        rows.append(
            {
                "term": term,
                "key": key,
                "pool1": first_pool,
                "pool12": sum(totals.values()),
                "p1_pool": first_pool,
                "list_changed": nan
                if earlier is None
                else float(first_tier(earlier) != first_tier(course)),
                **totals,
            }
        )
    return pd.DataFrame(
        rows,
        columns=[
            "term",
            "key",
            "pool1",
            "pool12",
            "p1_pool",
            "list_changed",
            *_YEAR_COLUMNS,
        ],
    )
