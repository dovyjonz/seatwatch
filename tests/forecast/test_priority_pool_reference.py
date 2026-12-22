"""Compare the checked forecast inputs against the frozen research output."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

import pytest

from seatwatch.forecast.priorities import catalog_id_groups, parse_priorities
from seatwatch.website.config import semester_to_slug

if TYPE_CHECKING:
    from seatwatch.forecast.priorities import CourseRules

pytestmark = pytest.mark.research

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
    )


def test_spring_2027_priority_features_match_frozen_reference(priority_reference):
    documents, expected = priority_reference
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
    documents, _ = priority_reference
    groups = catalog_id_groups(
        documents.values(), offered={code for doc in documents.values() for code in doc}
    )
    assert groups[2183] == ["WCS 150", "WCS 150/ASC 100"]
    assert groups[4881] == ["WCS 210", "WCS 210/ASC 200"]
    assert groups[6197] == ["ECON 220/SMG 200", "SMG 200/ECON 220"]
    assert groups[702] == ["KAZ 211", "KAZ 303"]
