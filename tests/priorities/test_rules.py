import json
import tomllib
from importlib.resources import files
from pathlib import Path

import pytest

from seatwatch.priorities.parse import parse_rows
from seatwatch.priorities.rules import (
    Profile,
    combined_course_rules,
    course_round,
    matches_rule,
    normalize_rule,
)

FIXTURES = Path(__file__).parents[1] / "fixtures" / "priorities"
VECTORS = json.loads((FIXTURES / "round_cases.json").read_text(encoding="utf-8"))


def test_vector_aliases_match_the_parser():
    table = files("seatwatch.priorities").joinpath("aliases.toml")
    assert VECTORS["aliases"] == tomllib.loads(table.read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", VECTORS["roundCases"])
def test_round_vectors(case):
    inputs = case["input"]
    course = inputs["courses"].get(inputs["courseCode"])
    assert (
        course_round(course, inputs["profile"], all_rounds=inputs["allRounds"])
        == case["expected"]
    )


@pytest.mark.parametrize("case", VECTORS["normalization"])
def test_normalization_vectors(case):
    inputs = case["input"]
    assert (
        normalize_rule(inputs["item"], major_schools=inputs.get("majorSchools"))
        == case["expected"]
    )


def test_match_census_cells():
    year_four = normalize_rule("4 year UG SCAI")
    year_five = normalize_rule("6 year UG SCAI (pending graduation)")
    undeclared = normalize_rule("Undeclared ssh")
    first_year = normalize_rule("1 year UG SSH Undeclared")
    assert year_four is not None
    assert year_five is not None
    assert undeclared is not None
    assert first_year is not None
    assert matches_rule(year_four, "Scai", "Mathematics", 6)
    assert matches_rule(year_five, "Scai", "Mathematics", 7)
    assert not matches_rule(year_five, "Scai", "Mathematics", 4)
    assert matches_rule(undeclared, "ssh", "Undeclared", 4)
    assert matches_rule(first_year, "ssh", "Undeclared", 1)
    assert not matches_rule(first_year, "ssh", "Undeclared", 2)
    assert not matches_rule(first_year, "ssh", "History", 1)


def test_spring_2027_extracted_rows():
    rows = json.loads((FIXTURES / "sp27_rows.json").read_text(encoding="utf-8"))
    parsed = parse_rows(rows)
    assert len(parsed.courses) == 65
    econ = parsed.courses["ECON 305"]
    assert econ["title"]
    assert econ["credits"] == {"us": 3, "ects": 6}
    assert econ["prereq"] == "ECON 201 Intermediate Microeconomics (133) (C- and above)"
    assert econ["coreq"] == "ECON 211 Economic Statistics (2280) (D and above)"
    assert (
        econ["antireq"]
        == "ECON 398 General Special Topics in Economics (2184) (C- and above)"
    )
    assert len(econ["rawTiers"]) == 4

    permission = parsed.courses["CSCI 299"]
    assert permission["permission"]
    assert "Registration through Add Course form only!" in permission["rawTiers"][0]
    assert permission["tiers"] == [[], [], [], []]

    cross_list = parsed.courses["HST 274/WLL 274"]
    assert cross_list["tiers"][0] == [
        {
            "school": "SSH",
            "major": "World Languages, Literature and Culture",
            "year": 2,
            "undeclared": False,
        }
    ]
    assert "HST 274" not in parsed.courses
    assert "Computer Science" in parsed.programs["SCAI"]
    assert "Undeclared" in parsed.programs["SCAI"]


def test_commas_across_year_and_bare_major_forms():
    rows = [
        [
            "1",
            "WLL 100",
            "Languages",
            "4.5",
            "9",
            None,
            None,
            None,
            "3 year UG SSH World Languages, Literature and Culture (pending graduation), SoE",
            "World Languages, Literature and Culture",
            "Unrecognized Major",
            "",
        ]
    ]
    parsed = parse_rows(rows)
    tiers = parsed.courses["WLL 100"]["tiers"]
    assert [rule["major"] for rule in tiers[0]] == [
        "World Languages, Literature and Culture",
        None,
    ]
    assert [rule["school"] for rule in tiers[1]] == ["SSH"]
    assert parsed.programs == {
        "SSH": ["Undeclared", "World Languages, Literature and Culture"]
    }
    assert parsed.unknown_majors == ["Unrecognized Major"]


def test_commas_in_a_major_discovered_in_year_forms():
    major = "Philosophy, Politics and Economics"
    columns = ["Philosophy, Politics and Economics", "3", "6", "", "", ""]
    parsed = parse_rows(
        [
            [
                "1",
                "PPE 100",
                *columns,
                f"SoE, {major}, (ND-CC) Undeclared SSH",
                "",
                "",
                "",
            ],
            ["2", "PPE 200", *columns, f"3 year UG SSH {major}, SoE", "", "", ""],
        ]
    )
    assert parsed.courses["PPE 200"]["tiers"][0] == [
        {"school": "SSH", "major": major, "year": 3, "undeclared": False},
        {"school": "SOE", "major": None, "year": None, "undeclared": False},
    ]
    assert parsed.courses["PPE 100"]["tiers"][0] == [
        {"school": "SOE", "major": None, "year": None, "undeclared": False},
        {"school": "SSH", "major": major, "year": None, "undeclared": False},
        {"school": "SSH", "major": None, "year": None, "undeclared": True},
    ]
    assert parsed.programs == {"SSH": [major, "Undeclared"]}
    assert parsed.unknown_majors == []


def test_bare_major_uses_each_school_named_in_the_pdf():
    parsed = parse_rows(
        [
            [
                "1",
                "ECON 100",
                "Economics",
                "3",
                "6",
                "",
                "",
                "",
                "Economics",
                "3 year UG GSB Economics, 2 year UG SSH Economics",
                "",
                "",
            ]
        ]
    )
    assert [rule["school"] for rule in parsed.courses["ECON 100"]["tiers"][0]] == [
        "GSB",
        "SSH",
    ]


def test_major_never_named_with_a_school_is_listed_under_its_handbook_school():
    parsed = parse_rows(
        [
            [
                "1",
                "CHEM 211",
                "Organic Chemistry I",
                "4",
                "8",
                "",
                "",
                "",
                "Chemistry, 3 year UG SSH Physics",
                "History",
                "Unrecognized Major",
                "",
            ]
        ]
    )
    assert parsed.programs == {"SSH": ["Chemistry", "History", "Physics", "Undeclared"]}
    assert parsed.unknown_majors == ["Unrecognized Major"]


def test_blank_priorities_survive_cross_list_merging():
    blank = {"permission": False, "tiers": [[], [], [], []], "rawTiers": [""] * 4}
    listed = {
        "permission": False,
        "tiers": [
            [{"school": "SOE", "major": None, "year": None, "undeclared": False}],
            [],
            [],
            [],
        ],
        "rawTiers": ["SoE", "", "", ""],
    }
    profile: Profile = {
        "school": "SSH",
        "major": "History",
        "year": 3,
        "undeclared": False,
    }

    def status(courses):
        return course_round(combined_course_rules(courses, "A 1/B 1"), profile)

    assert status({"A 1/B 1": blank})["slot"] == "P1 Y3"
    assert status({"A 1/B 1": blank, "B 1": listed})["status"] == "notListed"
