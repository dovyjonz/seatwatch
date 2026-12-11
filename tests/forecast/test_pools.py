from pathlib import Path

import pytest

from seatwatch.forecast.pools import cohorts, pools
from seatwatch.forecast.priorities import parse_rows

CENSUS = Path(__file__).parents[1] / "fixtures/forecast/cohorts.csv"


def test_cohort_projection_for_spring_and_fall():
    pytest.importorskip("pandas")
    spring = cohorts("Spring 2026", CENSUS)
    fall = cohorts("Fall 2026", CENSUS)

    def computer_science(frame):
        return frame[frame["major"] == "Computer Science"].set_index("year")

    assert computer_science(spring)["value"].to_dict() == {1: 20, 4: 4}
    assert computer_science(spring)["school"].unique().tolist() == ["SEDS"]
    assert computer_science(fall)["value"].to_dict() == {1: 20, 2: 20, 5: 4}
    assert computer_science(fall)["school"].unique().tolist() == ["SCAI"]
    assert (
        fall.loc[
            fall["major"] == "Electrical and Computer Engineering", "school"
        ].item()
        == "SOE"
    )
    assert (
        fall.loc[fall["major"] == "Philosophy, Politics and Economics", "school"].item()
        == "SSH"
    )
    with pytest.raises(ValueError, match="missing Fall 2023 census"):
        cohorts("Fall 2024", CENSUS)


def test_pools_use_shared_rules_and_exclude_priority_one_from_priority_two():
    pytest.importorskip("pandas")
    current = cohorts("Fall 2026", CENSUS)
    course = [
        "1",
        "CSCI 150/ENG 101",
        "Course",
        "",
        "",
        "",
        "",
        "",
        "4 year UG SCAI, Computer Science, Undeclared SSH",
        "SEDS, Philosophy, Politics and Economics, Computer Science",
        "",
        "",
    ]
    other = [
        "2",
        "PPE 100",
        "Course",
        "",
        "",
        "",
        "",
        "",
        "Philosophy, Politics and Economics",
        "",
        "",
        "",
    ]
    previous = course.copy()
    previous[1] = "ENG 101/CSCI 150"
    previous[8] = "Undeclared SSH, Computer Science, 4 year UG SCAI"
    known_majors = current["major"].unique().tolist()
    prior = parse_rows([previous], known_majors=known_majors)
    rules = parse_rows([course, other], known_majors=known_majors)
    result = pools("Fall 2026", rules, current, previous=prior).set_index("key")
    assert result.loc["CSCI 150/ENG 101"].to_dict() == {
        "term": "Fall 2026",
        "pool1": 58,
        "pool12": 88,
        "list_changed": 0,
        "p1_y1": 27,
        "p1_y2": 27,
        "p1_y3": 0,
        "p1_y4": 4,
        "p2_y1": 0,
        "p2_y2": 0,
        "p2_y3": 30,
        "p2_y4": 0,
    }
    assert result.at["PPE 100", "pool1"] == 13
    assert result["list_changed"].isna().to_dict() == {
        "CSCI 150/ENG 101": False,
        "PPE 100": True,
    }
    previous[8] = "Undeclared SSH"
    assert (
        pools("Fall 2026", rules, current, previous=parse_rows([previous])).iloc[0][
            "list_changed"
        ]
        == 1
    )


def test_pools_keep_undeclared_cohorts_in_their_census_schools():
    pytest.importorskip("pandas")
    current = cohorts("Spring 2027", CENSUS)
    rules = parse_rows(
        [
            [
                "1",
                "HST 100",
                "Course",
                "",
                "",
                "",
                "",
                "",
                "Undeclared SSH",
                "SOE",
                "",
                "",
            ],
        ]
    )
    result = pools("Spring 2027", rules, current).iloc[0]
    assert (result["p1_y1"], result["p2_y1"]) == (11, 8)
    assert (result["pool1"], result["pool12"]) == (11, 38)


def test_year_scoped_undeclared_rule_limits_the_eligible_pool():
    pd = pytest.importorskip("pandas")
    current = cohorts("Spring 2027", CENSUS)
    current = pd.concat(
        [
            current,
            pd.DataFrame(
                [{"major": "Undeclared", "school": "SSH", "year": 2, "value": 9}]
            ),
        ],
        ignore_index=True,
    )
    row = [
        "1",
        "HST 100",
        "Course",
        "",
        "",
        "",
        "",
        "",
        "1 year UG SSH Undeclared",
        "",
        "",
        "",
    ]
    result = pools("Spring 2027", parse_rows([row]), current).iloc[0]
    assert (result["p1_y1"], result["p1_y2"], result["pool1"]) == (11, 0, 11)


def test_pools_ignore_pdf_school_associations_for_bare_majors_and_list_changed():
    pytest.importorskip("pandas")
    course = ["1", "HST 100", "Course", "", "", "", "", "", "History", "", "", ""]
    other = [
        "2",
        "HST 101",
        "Course",
        "",
        "",
        "",
        "",
        "",
        "1 year UG GSB History",
        "",
        "",
        "",
    ]
    current = parse_rows([course, other])
    previous = parse_rows([course])
    assert current["HST 100"].tiers[0][0]["school"] == "GSB"
    result = pools(
        "Spring 2025",
        current,
        cohorts("Spring 2025", CENSUS),
        previous=previous,
    ).set_index("key")
    assert result.at["HST 100", "pool1"] == 6
    assert result.at["HST 100", "list_changed"] == 0
    assert result.at["HST 101", "pool1"] == 0
