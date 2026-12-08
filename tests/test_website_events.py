from datetime import datetime, timedelta

import pytest

from seatwatch.website.data import _SectionRun, _SectionRunState
from seatwatch.website.events import (
    classify_course_events,
    net_seat_changes,
    summarise_events,
)

COURSE = "MATH 101"
TIMES = [
    "2026-06-01T08:00:00+05:00",
    "2026-06-01T08:01:00+05:00",
    "2026-06-01T08:02:00+05:00",
]
SECTION = "1L"


def _event(kind, section=SECTION, **values):
    return {"eventType": kind, "sectionCode": section, **values}


def _capacity(old, new):
    return _event("capacity_changed", oldValue=str(old), newValue=str(new))


def _runs(states):
    runs = {}
    for index, counts in enumerate(states):
        for section, (enrolled, capacity) in counts.items():
            kind = section.lstrip("0123456789")
            state = _SectionRunState(enrolled, capacity, kind, "MATH")
            runs.setdefault(section, []).append(_SectionRun(index, index, state))
    return runs


def _classify(states, events, times=TIMES):
    return classify_course_events(
        COURSE,
        [(times[index], event) for index, event in events],
        _runs(states),
        times,
        {time: index for index, time in enumerate(times)},
        {},
    )


@pytest.mark.parametrize(
    ("before", "after", "events", "expected"),
    [
        (
            {SECTION: (12, 10)},
            {SECTION: (7, 10)},
            [],
            {"section": SECTION, "kind": "reopened", "value": 3},
        ),
        (
            {SECTION: (10, 10)},
            {SECTION: (9, 10)},
            [],
            {"section": SECTION, "kind": "reopened", "value": 1},
        ),
        (
            {SECTION: (3, 10)},
            {SECTION: (3, 15)},
            [_capacity(10, 15)],
            {"section": SECTION, "kind": "capRaised", "value": 5, "old": 10, "new": 15},
        ),
        (
            {SECTION: (10, 10)},
            {SECTION: (9, 15)},
            [_capacity(10, 15)],
            {
                "section": SECTION,
                "kind": "reopenedByCap",
                "value": 5,
                "old": 10,
                "new": 15,
            },
        ),
        (
            {SECTION: (3, 15)},
            {SECTION: (3, 10)},
            [_capacity(15, 10)],
            {"section": SECTION, "kind": "capCut", "value": -5, "old": 15, "new": 10},
        ),
        (
            {SECTION: (9, 15)},
            {SECTION: (13, 10)},
            [_capacity(15, 10)],
            {
                "section": SECTION,
                "kind": "capCut",
                "value": -5,
                "old": 15,
                "new": 10,
                "over": 3,
            },
        ),
        (
            {},
            {SECTION: (0, 24)},
            [_event("section_added")],
            {"section": SECTION, "kind": "added", "value": 24},
        ),
        (
            {SECTION: (20, 24)},
            {},
            [_event("section_removed")],
            {"section": SECTION, "kind": "removed", "value": -24},
        ),
        (
            {},
            {SECTION: (0, 24)},
            [{"eventType": "course_added"}],
            {"section": SECTION, "kind": "added", "value": 24},
        ),
        (
            {SECTION: (20, 24)},
            {},
            [{"eventType": "course_removed"}],
            {"section": SECTION, "kind": "removed", "value": -24},
        ),
        (
            {"2L": (0, 24)},
            {"9L": (0, 24)},
            [_event("section_removed", "2L"), _event("section_added", "9L")],
            {"section": "9L", "kind": "moved", "related": "2L"},
        ),
        (
            {"2L": (0, 24)},
            {"9L": (0, 30)},
            [_event("section_removed", "2L"), _event("section_added", "9L")],
            {"section": "9L", "kind": "replaced", "related": "2L", "value": 6},
        ),
        (
            {"3L": (0, 24)},
            {"3Lb": (0, 12)},
            [_event("section_removed", "3L"), _event("section_added", "3Lb")],
            {"section": "3Lb", "kind": "typeChanged", "related": "3L"},
        ),
    ],
)
def test_seat_and_section_kinds(before, after, events, expected):
    assert _classify([before, after], [(1, event) for event in events]) == [
        (TIMES[1], {"course": COURSE, **expected})
    ]


def test_section_pairing_prefers_type_then_section_number():
    before = {"3L": (0, 24), "2L": (0, 24), "3R": (0, 12)}
    after = {"3Lb": (0, 12), "9L": (0, 24)}
    events = [(1, _event("section_removed", section)) for section in before]
    events.extend((1, _event("section_added", section)) for section in after)
    assert _classify([before, after], events) == [
        (
            TIMES[1],
            {"course": COURSE, "section": "9L", "kind": "moved", "related": "2L"},
        ),
        (
            TIMES[1],
            {
                "course": COURSE,
                "section": "3Lb",
                "kind": "typeChanged",
                "related": "3L",
            },
        ),
        (
            TIMES[1],
            {"course": COURSE, "section": "3R", "kind": "removed", "value": -12},
        ),
    ]


def test_readding_a_section_does_not_count_as_reopening():
    assert _classify([{SECTION: (10, 10)}, {}, {SECTION: (7, 10)}], []) == []


def test_net_seat_churn_is_scoped_to_each_slot():
    states = [{SECTION: (enrolled, 10)} for enrolled in (10, 8, 9, 10, 5, 8)]
    times = [f"2026-06-01T08:0{minute}:00+05:00" for minute in range(len(states))]
    slots = [-1, 0, 0, 1, 1, 1]
    assert net_seat_changes(COURSE, _runs(states), times, slots, [0, 2]) == [
        (
            times[2],
            {
                "course": COURSE,
                "section": SECTION,
                "kind": "reopened",
                "value": 1,
                "slotIndex": 0,
                "firstAt": times[1],
            },
        ),
        (
            times[5],
            {
                "course": COURSE,
                "section": SECTION,
                "kind": "reopened",
                "value": 2,
                "slotIndex": 1,
                "firstAt": times[4],
            },
        ),
    ]


@pytest.mark.parametrize(
    ("enrollments", "start", "expected"),
    [
        ((9, 10, 9, 10), 0, [(3, "filled", None)]),
        ((9, 10, 9, 10), 1, []),
        ((10, 9, 10, 9, 10), 0, []),
        ((10, 9, 10, 9, 8), 0, [(4, "reopened", 2)]),
    ],
)
def test_slot_fill_churn_uses_the_start_and_end_state(enrollments, start, expected):
    states = [{SECTION: (enrollment, 10)} for enrollment in enrollments]
    times = [f"2026-06-01T08:0{minute}:00+05:00" for minute in range(len(states))]
    slots = [-1, *([0] * (len(states) - 1))]
    assert [
        (times.index(time), change["kind"], change.get("value"))
        for time, change in net_seat_changes(
            COURSE, _runs(states), times, slots, [start]
        )
    ] == expected


@pytest.mark.parametrize(
    ("old", "new", "kind"),
    [
        ("TBA1 TBA1", "Dana Lee", "profAssigned"),
        ("", "Dana Lee", "profAssigned"),
        ("Ada Smith", "Ada Jones", "profReplaced"),
        ("Ada Smith", "TBA", "profNowTBA"),
        ("Ada Smith", "", "profNowTBA"),
        ("Ada Smith", "Ada Smith, Dana Lee", "coTeacher"),
        ("Ada Smith, Dana Lee", "Dr. Lee Dana", "coTeacher"),
        ("Dr. Áda Smith", "Smith, Ada", None),
    ],
)
def test_instructor_kinds(old, new, kind):
    event = _event("instructor_changed", oldValue=old, newValue=new)
    expected = (
        []
        if kind is None
        else [
            (
                TIMES[1],
                {
                    "course": COURSE,
                    "section": SECTION,
                    "kind": kind,
                    "old": old,
                    "new": new,
                },
            )
        ]
    )
    assert _classify([{}, {}], [(1, event)]) == expected


@pytest.mark.parametrize(("old", "temporary"), [(10, 15), (15, 10)])
def test_capacity_reversion_replaces_both_changes(old, temporary):
    states = [{SECTION: (3, capacity)} for capacity in (old, temporary, old)]
    events = [(1, _capacity(old, temporary)), (2, _capacity(temporary, old))]
    assert _classify(states, events) == [
        (
            TIMES[2],
            {
                "course": COURSE,
                "section": SECTION,
                "kind": "capReverted",
                "value": temporary - old,
                "old": old,
                "new": old,
            },
        )
    ]


def test_capacity_changes_across_local_midnight_do_not_revert():
    times = ["2026-06-01T18:58:00Z", "2026-06-01T18:59:00Z", "2026-06-01T19:00:00Z"]
    states = [{SECTION: (3, capacity)} for capacity in (10, 15, 10)]
    events = [(1, _capacity(10, 15)), (2, _capacity(15, 10))]
    assert [change["kind"] for _, change in _classify(states, events, times)] == [
        "capRaised",
        "capCut",
    ]


def test_recent_events_use_the_day_window_and_cap_without_losing_reopen_totals():
    start = datetime.fromisoformat(TIMES[0])
    end = start + timedelta(minutes=152)
    outside = (start - timedelta(minutes=1)).isoformat()
    changes = [
        (
            (start + timedelta(minutes=index)).isoformat(),
            {
                "course": COURSE,
                "section": SECTION,
                "kind": "capRaised",
                "value": index,
            },
        )
        for index in range(1, 151)
    ]
    reopen = {"course": COURSE, "section": SECTION, "kind": "reopened"}
    changes.extend(
        [
            (TIMES[0], {**reopen, "value": 3}),
            (TIMES[1], {**reopen, "value": 2}),
            (end.isoformat(), {**reopen, "value": 1, "section": "2L"}),
            (outside, {**reopen, "value": 4}),
            ((end + timedelta(minutes=1)).isoformat(), {**reopen, "value": 5}),
        ]
    )
    result = summarise_events(changes, {"start": TIMES[0], "end": end.isoformat()})
    recent = result["recentEvents"]
    assert len(recent) == 150
    assert [event["t"] for event in recent] == sorted(
        (event["t"] for event in recent), reverse=True
    )
    assert [change["value"] for change in recent[:2]] == [150, 149]
    assert all(change["kind"] != "reopened" or change["value"] > 1 for change in recent)
    assert result["reopenSummary"] == {"seats": 6, "sections": 2}
    assert [result["timestamps"][event["t"]] for event in recent] == [
        (start + timedelta(minutes=index)).isoformat() for index in range(150, 0, -1)
    ]
