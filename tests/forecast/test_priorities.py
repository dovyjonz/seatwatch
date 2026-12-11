import json
from pathlib import Path

import pytest

from seatwatch.forecast.priorities import (
    catalog_id_groups,
    check_creation_date,
    parse_rows,
)
from seatwatch.priorities.rules import matches_rule

FIXTURES = Path(__file__).parents[1] / "fixtures"


def test_spring_priority_features():
    rows = json.loads((FIXTURES / "priorities/sp27_rows.json").read_text())
    rules = parse_rows(rows)
    economics = rules["ECON 305"]
    assert economics.has_prereq
    assert economics.has_coreq
    assert economics.has_antireq
    assert (economics.n_prereq, economics.max_prereq_level) == (1, 2)
    assert (economics.tiers_open, economics.p1_n, economics.p4_open) == (3, 3, False)
    assert [
        (rule["school"], rule["major"], rule["year"]) for rule in economics.tiers[0]
    ] == [("GSB", "Economics", 3), ("GSB", "Economics", 5), ("GSB", "Economics", 5)]
    assert matches_rule(economics.tiers[1][0], "gsb", "Economics", 6)
    assert matches_rule(economics.tiers[2][0], "SCAI", "Mathematics", 2)

    assert rules["MATH 109"].p1_school_only
    assert rules["ECON 400"].permission
    assert rules["ECON 400"].p1_n == 1
    assert rules["ECON 400"].tiers == ([], [], [])
    assert rules["PHIL 207"].tiers[0][0]["undeclared"]
    assert rules["CSCI 151"].tiers[0][0]["major"] == "Computer Science"
    assert [rule["year"] for rule in rules["ROBT 391"].tiers[1]] == [4] * 4 + [5] * 4
    assert rules["HST 320/REL 320"].n_prereq == 0


def test_fall_priority_comma():
    rows = json.loads((FIXTURES / "forecast/fa26_rows.json").read_text())
    rules = parse_rows(rows)
    majors = {rule["major"] for rule in rules["LING 130"].tiers[0]}
    assert majors == {None, "World Languages, Literature and Culture"}
    assert rules["LING 130"].p1_n == 5
    assert rules["BIOL 105"].tiers[1][0]["undeclared"]


def test_priority_rows_use_census_majors_and_skip_instructions():
    course = parse_rows(
        [
            [
                "1",
                "PPE 100",
                "Course",
                "",
                "",
                "",
                "",
                "",
                "SoE, Philosophy, Politics and Economics, Undeclared SSH",
                "You are not in the current priority",
                "",
                "(ND-CC) 4 year UG SSH (pending graduation)",
            ],
        ],
        known_majors=["Philosophy, Politics and Economics"],
    )["PPE 100"]
    first, second, third = course.tiers
    assert [rule["major"] for rule in first] == [
        None,
        "Philosophy, Politics and Economics",
        None,
    ]
    assert second == []
    assert (third[0]["school"], third[0]["year"]) == ("SSH", 4)
    assert course.p4_open
    assert course.tiers_open == 3


def test_priority_catalog_id_review_requires_code_boundaries():
    courses = parse_rows(
        [
            [
                "1",
                "WCS 210/ASC 200",
                "Course",
                "",
                "",
                'Subject "WCS" BETWEEN 200 and 299 (2183) OR WCS 150 Writing (2183)',
                "WCS 150/ASC 100 Advanced English (2183)",
                "KAZ 211 Title (42) AND KAZ 303 Title (42)",
                "",
                "",
                "",
                "",
            ]
        ]
    )
    groups = catalog_id_groups([courses], offered={"WCS 150/ASC 100"})
    assert list(groups) == [2183, 42]
    assert groups == {2183: ["WCS 150/ASC 100", "WCS 150"], 42: ["KAZ 211", "KAZ 303"]}


def test_priority_pdf_creation_date_check(capsys):
    check_creation_date("Spring 2025", "2024-12-02T23:25:57+05:00")
    assert "first slot 2024-12-09 09:00:00+05:00" in capsys.readouterr().out
    check_creation_date("Spring 2026", "2026-12-06T00:40:39+05:00")
    with pytest.raises(ValueError, match="at or after"):
        check_creation_date("Fall 2026", "2026-08-05T04:00:00+00:00")
    with pytest.raises(ValueError, match="no readable CreationDate"):
        check_creation_date("Fall 2026", None)


def test_joint_priority_tiers_include_rules_from_each_catalog_code():
    courses = parse_rows(
        [
            ["1", "ANT 214/SOC 214", "Course", "", "", "", "", "", "SSH", "", "", ""],
            ["2", "ANT 214", "Course", "", "", "", "", "", "", "SCAI", "", ""],
            ["3", "SOC 214", "Course", "", "", "", "", "", "", "", "", "SoE"],
        ]
    )
    assert [
        [rule["school"] for rule in tier] for tier in courses["ANT 214/SOC 214"].tiers
    ] == [["SSH"], ["SCAI"], ["SOE"]]
