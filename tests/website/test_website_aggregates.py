"""Summary v3 from real snapshot fixtures."""

from datetime import datetime

import pytest

from seatwatch.automation.scheduler import Schedule
from seatwatch.availability import SECTION_TYPE_NAMES
from seatwatch.registration import get_priority_milestones
from seatwatch.website.config import get_milestones
from seatwatch.website.static_manifest import build_frontend_payloads_v3

_SPRING_SLOTS = [
    ("P1", "Y4+"),
    ("P1", "Y3"),
    ("P1", "Y2"),
    ("P1", "Y1"),
    ("P2", "Y4+"),
    ("P2", "Y3"),
    ("P2", "Y2"),
    ("P2", "Y1"),
    ("P3", "ALL"),
]
_SUMMER_SLOTS = [
    ("P1", "Y4+"),
    ("P1", "Y3"),
    ("P1", "Y2"),
    ("P1", "Y1"),
    ("P2", "Y3+"),
    ("P2", "Y1+"),
    ("P3", "ALL"),
]


def test_hidden_milestones_are_excluded_only_from_the_website(
    monkeypatch, make_settings
):
    semester = "Summer 2026"
    settings = make_settings(
        timezone="Asia/Almaty",
        semesters={
            semester: {
                "priorities": {
                    "2": [("2026-05-13T10:00:00", "Y3+")],
                    "4": [("2026-05-18T15:00:00", "_Cap+")],
                },
                "deadlines": [
                    ("2026-06-03T12:00:00", "_Internal"),
                    ("2026-06-05T17:30:00", "Close"),
                ],
            }
        },
    )
    with monkeypatch.context() as patch:
        patch.setattr("seatwatch.config.get_settings", lambda: settings)
        patch.setattr("seatwatch.website.config.get_settings", lambda: settings)
        website_milestones = get_milestones(semester)
        priority_milestones = get_priority_milestones(semester)

    assert [(item["round"], item["label"]) for item in website_milestones] == [
        ("P2", "Y3+"),
        (None, "Close"),
    ]
    assert priority_milestones[-1] == {
        "time": "2026-05-18T15:00:00+05:00",
        "label": "_Cap+",
        "priority": "4",
    }
    scheduled_milestones = Schedule.from_settings(settings).milestones
    assert datetime(2026, 5, 18, 15) in scheduled_milestones
    assert datetime(2026, 6, 3, 12) in scheduled_milestones


@pytest.mark.parametrize(
    ("semester", "expected_slots", "term_end"),
    [
        ("Spring 2027", _SPRING_SLOTS, "2027-01-23T17:30:00+05:00"),
        ("Summer 2026", _SUMMER_SLOTS, "2026-06-06T17:30:00+05:00"),
        ("Spring 2026", _SPRING_SLOTS, "2026-01-24T17:30:00+05:00"),
        ("Fall 2025", _SPRING_SLOTS, "2025-08-30T17:30:00+05:00"),
        ("Summer 2025", _SUMMER_SLOTS, "2025-06-10T17:30:00+05:00"),
    ],
)
def test_slot_shape_and_term_end(semester, expected_slots, term_end):
    summary, _ = build_frontend_payloads_v3(
        data={},
        milestones=get_milestones(semester),
        semester=semester,
    )
    assert [
        (m["round"], m["group"]) for m in summary["milestones"] if m["kind"] == "slot"
    ] == expected_slots
    assert all(
        m["round"] is m["group"] is m["fullSectionsAt"] is m["totalsAt"] is None
        for m in summary["milestones"]
        if m["kind"] == "deadline"
    )
    assert summary["asOf"] is None
    assert summary["dayWindow"] == {"start": None, "end": None}
    assert summary["openSlotIndex"] is None
    assert summary["slotRecap"] == []
    assert summary["termEnd"] == term_end


@pytest.mark.parametrize("archived", [False, True])
def test_summary_totals_and_slot_baselines(build_summary_fixture, archived):
    summary = build_summary_fixture(archived=archived)
    assert (
        summary["asOf"]
        == summary["currentSnapshot"]["observedAt"]
        == "2026-12-22 12:30:00"
    )
    assert summary["openSlotIndex"] == 1
    assert summary["sectionTypeNames"] == SECTION_TYPE_NAMES
    assert summary["totals"] == {
        "enrolled": 25,
        "capacity": 30,
        "sections": 4,
        "fullSections": 2,
        "courses": 2,
        "coursesWithSeats": 1,
    }
    assert [m["totalsAt"] for m in summary["milestones"]] == [
        {"enrolled": 22, "capacity": 30},
        {"enrolled": 24, "capacity": 30},
        *([None] * 9),
    ]
    assert [m["fullSectionsAt"] for m in summary["milestones"]] == [1, 2, *([None] * 9)]
    assert summary["slotRecap"] == [
        {"slotIndex": 0, "taken": 2, "filled": 1, "seatsLeftDelta": -2},
        {"slotIndex": 1, "taken": 1, "filled": 0, "seatsLeftDelta": -1},
    ]
    assert summary["dayWindow"] == {
        "start": "2026-12-22T08:00:00+05:00",
        "end": "2026-12-22T12:30:00+05:00",
    }
    assert summary["semesterHistory"] == {
        "timestamps": [
            f"2026-12-22T{time}:00+05:00"
            for time in ("07:55", "09:03", "10:00", "10:20", "11:15")
        ],
        "runs": [
            [index, enrolled, 30] for index, enrolled in enumerate([22, 24, 22, 24, 25])
        ],
    }

    department = summary["departments"]["MATH"]
    assert {key: value for key, value in department.items() if key != "spark"} == {
        "enrolled": 22,
        "capacity": 20,
        "sections": 3,
        "fullSections": 2,
        "atDayStart": 20,
        "atSlotStart": 22,
        "seatsLeftDelta": 0,
    }
    assert department["spark"] == [110, 110]
    assert summary["departments"]["PHIL"]["spark"] == [20, 30]

    rows = summary["courses"].values()
    for field in ("enrolled", "capacity"):
        assert summary["totals"][field] == sum(row[field] for row in rows)

    math = summary["courses"]["MATH 101"]
    assert {
        key: math[key]
        for key in (
            "enrolled",
            "capacity",
            "left",
            "limitingType",
            "atSlotStart",
            "fullBy",
        )
    } == {
        "enrolled": 22,
        "capacity": 20,
        "left": 0,
        "limitingType": "Lecture",
        "atSlotStart": 22,
        "fullBy": 0,
    }
    assert summary["courses"]["PHIL 101"]["fullBy"] == -1


def test_summary_missing_slot_baseline(build_summary_fixture):
    summary = build_summary_fixture(first_history_index=1)
    first_slot = summary["milestones"][0]
    assert first_slot["totalsAt"] is first_slot["fullSectionsAt"] is None
    assert summary["slotRecap"][0] == {
        "slotIndex": 0,
        "taken": 0,
        "filled": 1,
        "seatsLeftDelta": None,
    }
    assert summary["departments"]["MATH"]["atDayStart"] is None


def test_summary_before_first_slot(build_summary_fixture):
    summary = build_summary_fixture(last_history_index=1)
    assert summary["openSlotIndex"] is None
    assert summary["slotRecap"] == []
    assert summary["milestones"][0]["fullSectionsAt"] is None
    assert summary["courses"]["MATH 101"]["atSlotStart"] is None
    assert all(
        department["spark"] == [] for department in summary["departments"].values()
    )


def test_drop_and_close_are_dated_strip_cells_without_registration_groups():
    summary, _ = build_frontend_payloads_v3(
        data={"snapshots": [{"id": 1, "timestamp": "2027-01-23T00:00:00+05:00"}]},
        milestones=get_milestones("Spring 2027"),
        semester="Spring 2027",
    )
    assert [
        (item["label"], item["time"], item["round"], item["group"])
        for item in summary["milestones"]
        if item["kind"] == "deadline"
    ] == [
        ("Drop", "2027-01-20T12:00:00+05:00", None, None),
        ("Close", "2027-01-22T17:30:00+05:00", None, None),
    ]
    assert summary["openSlotIndex"] == 8
    assert [row["slotIndex"] for row in summary["slotRecap"]] == list(range(10))
