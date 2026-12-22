from datetime import datetime, timedelta

import pytest

from seatwatch.website.data import _SectionRun, _SectionRunState
from seatwatch.website.events import (
    classify_course_events,
    net_fills,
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
        {time: index for index, time in enumerate(times)},
        {},
    )


@pytest.mark.parametrize(
    ("before", "after", "events", "expected"),
    [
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
                "kind": "capRaised",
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


@pytest.mark.parametrize("enrollments", [(2, 4, 3), (10, 9, 8)])
def test_enrollment_declines_emit_no_classified_events(enrollments):
    states = [{SECTION: (enrolled, 10)} for enrolled in enrollments]
    assert _classify(states, []) == []
    assert net_fills(COURSE, _runs(states), TIMES, [0, 0, 0], [0]) == []


@pytest.mark.parametrize(
    ("enrollments", "start", "expected"),
    [
        ((9, 10, 9, 10), 0, [(3, "filled")]),
        ((9, 10, 9, 10), 1, []),
        ((10, 9, 10, 9, 10), 0, []),
        ((10, 9, 10, 9, 8), 0, []),
    ],
)
def test_slot_fill_churn_uses_the_start_and_end_state(enrollments, start, expected):
    states = [{SECTION: (enrollment, 10)} for enrollment in enrollments]
    times = [f"2026-06-01T08:0{minute}:00+05:00" for minute in range(len(states))]
    slots = [-1, *([0] * (len(states) - 1))]
    assert [
        (times.index(time), change["kind"])
        for time, change in net_fills(COURSE, _runs(states), times, slots, [start])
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


def test_recent_events_use_the_day_window_and_cap():
    start = datetime.fromisoformat(TIMES[0])
    end = start + timedelta(minutes=152)
    changes = [
        (
            (start + timedelta(minutes=index)).isoformat(),
            {"course": COURSE, "section": SECTION, "kind": "capRaised", "value": index},
        )
        for index in range(-1, 154)
    ]
    result = summarise_events(
        changes, {"start": TIMES[0], "end": end.isoformat()}, {}, [], []
    )
    recent = result["recentEvents"]
    assert [event["value"] for event in recent] == list(range(152, 2, -1))
    assert [result["timestamps"][event["t"]] for event in recent] == [
        (start + timedelta(minutes=index)).isoformat() for index in range(152, 2, -1)
    ]


def test_recent_events_include_the_start_boundary():
    start = datetime.fromisoformat(TIMES[0])
    change = {"course": COURSE, "section": SECTION, "kind": "capRaised", "value": 5}
    result = summarise_events(
        [((start - timedelta(minutes=1)).isoformat(), change), (TIMES[0], change)],
        {"start": TIMES[0], "end": TIMES[1]},
        {},
        [],
        [],
    )
    assert result == {
        "timestamps": [TIMES[0]],
        "recentEvents": [{"t": 0, **change}],
        "seatMovements": [],
    }


def test_recent_seat_movements_net_per_slot_and_keep_structural_changes():
    times = [datetime.fromisoformat(TIMES[0]) + timedelta(minutes=i) for i in range(6)]
    times = [time.isoformat() for time in times]
    runs = _runs(
        [
            {"1L": (4, 10), "2L": (4, 10), "3L": (9, 10)},
            {"1L": (5, 10), "2L": (5, 10), "3L": (9, 9)},
            {"1L": (4, 10), "2L": (6, 10)},
            {"1L": (4, 10), "2L": (8, 10)},
            {"1L": (4, 10), "2L": (7, 10), "3L": (3, 9)},
            {"1L": (4, 10), "2L": (7, 10), "3L": (3, 9)},
        ]
    )
    structural = {"course": COURSE, "section": "3L", "kind": "capCut", "value": -1}
    result = summarise_events(
        [(times[1], structural)],
        {"start": times[1], "end": times[-1]},
        {COURSE: runs},
        times,
        [{"kind": "slot", "time": times[index]} for index in (0, 3)],
    )
    assert result["timestamps"] == [times[index] for index in (1, 3, 4)]
    assert result["recentEvents"] == [{"t": 0, **structural}]
    assert result["seatMovements"] == [
        [2, 1, COURSE, "2L", 1, 3],
        [1, 0, COURSE, "2L", -4, 2],
        [0, 0, COURSE, "3L", -1, 0],
    ]


def test_before_registration_keeps_the_latest_day_with_section_changes():
    timestamps = [
        "2026-12-08T21:35:51+05:00",
        "2026-12-14T23:59:00+05:00",
        "2026-12-15T00:00:00+05:00",
        "2026-12-15T15:20:20+05:00",
        "2026-12-16T00:00:00+05:00",
    ]
    change = {"course": COURSE, "section": SECTION, "kind": "capRaised", "value": 5}
    window = {"start": None, "end": None}
    result = summarise_events(
        [(time, change) for time in timestamps[1:-1]],
        window,
        {},
        timestamps,
        [],
        before_registration=True,
    )
    assert result["timestamps"] == timestamps[2:4]
    assert window == {"start": timestamps[2], "end": timestamps[-1]}
