"""Compare the checked forecast inputs against the frozen research output."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

import pytest

from seatwatch.forecast.pools import cohorts, pools
from seatwatch.forecast.priorities import catalog_id_groups, parse_priorities
from seatwatch.website.config import semester_to_slug

if TYPE_CHECKING:
    from seatwatch.forecast.priorities import CourseRules

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data/estimator"
TERMS = ("Spring 2025", "Fall 2025", "Spring 2026", "Fall 2026", "Spring 2027")


@pytest.fixture(scope="module")
def priority_reference():
    pd = pytest.importorskip("pandas")
    reference = ROOT / "output/estimator/bt"
    if not reference.is_dir() and ROOT.parent.parent.name == ".claude":
        reference = ROOT.parents[2] / "output/estimator/bt"
    pdfs = {
        term: DATA / "priorities" / f"{semester_to_slug(term)}.pdf" for term in TERMS
    }
    census_path = DATA / "cohorts.csv"
    if not all(
        path.is_file()
        for path in (
            *pdfs.values(),
            census_path,
            reference / "prio.csv",
            reference / "pools.csv",
        )
    ):
        pytest.skip("local estimator PDFs, census, or frozen CSVs are unavailable")
    known_majors = pd.read_csv(census_path)["dim_major"].dropna().unique().tolist()
    documents = {
        term: parse_priorities(path, term=term, known_majors=known_majors)
        for term, path in pdfs.items()
    }
    return (
        documents,
        pd.read_csv(reference / "prio.csv"),
        pd.read_csv(reference / "pools.csv"),
    )


def test_spring_2027_priority_features_match_frozen_reference(priority_reference):
    documents, expected, _ = priority_reference
    term = "Spring 2027"
    first_codes: dict[str, CourseRules] = {}
    for code, course in documents[term].items():
        first_codes.setdefault(code.split("/")[0].strip(), course)
    expected = expected[expected["term"] == term].copy()
    assert not expected.empty
    expected["key"] = expected["course"].str.split("/").str[0]
    for row in expected.drop_duplicates("key").itertuples(index=False):
        course = first_codes[row.key]
        assert (course.tiers_open, course.p1_n, course.permission) == (
            row.tiers_open,
            row.p1_n,
            row.permission,
        ), row.key


def test_priority_catalog_review_from_point_in_time_pdfs(priority_reference):
    documents, _, _ = priority_reference
    groups = catalog_id_groups(
        documents.values(), offered={code for doc in documents.values() for code in doc}
    )
    assert groups[2183] == ["WCS 150", "WCS 150/ASC 100"]
    assert groups[4881] == ["WCS 210", "WCS 210/ASC 200"]
    assert groups[6197] == ["ECON 220/SMG 200", "SMG 200/ECON 220"]
    assert groups[702] == ["KAZ 211", "KAZ 303"]


def test_pools_match_frozen_reference(priority_reference, capsys):
    documents, _, expected = priority_reference
    table = [
        "Term         | Shared / frozen | Headcounts | list_changed | Full rows",
        "-------------|-----------------|------------|--------------|----------",
    ]
    spring_rates = {}
    for term in TERMS:
        season, year = term.split()
        actual = pools(
            term,
            documents[term],
            cohorts(term, DATA / "cohorts.csv"),
            previous=documents.get(f"{season} {int(year) - 1}"),
        ).set_index("key")
        reference = (
            expected[expected["term"] == term].drop(columns="term").set_index("key")
        )
        frozen = len(reference)
        shared = reference.index.intersection(actual.index)
        actual = actual.loc[shared, reference.columns]
        reference = reference.loc[shared]
        equal = actual.eq(reference) | (actual.isna() & reference.isna())
        headcounts = int(equal.drop(columns="list_changed").all(axis=1).sum())
        lists = int(equal["list_changed"].sum())
        exact = int(equal.all(axis=1).sum())
        table.append(
            f"{term:12} | {len(shared):>6} / {frozen:<6} | {headcounts:>10} | "
            f"{lists:>12} | {exact:>9}"
        )
        if term == "Spring 2027":
            spring_rates = {
                "headcounts": headcounts / frozen,
                "list_changed": lists / frozen,
                "full rows": exact / frozen,
            }
    with capsys.disabled():
        print("\n" + "\n".join(table))
    # See ticket 01 Comments for the differences against the frozen rules.
    for metric, floor in {
        "headcounts": 239 / 430,
        "list_changed": 351 / 430,
        "full rows": 185 / 430,
    }.items():
        assert spring_rates[metric] >= floor, metric
