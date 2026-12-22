from datetime import datetime

from seatwatch.registration import (
    derive_priority_state,
    format_priority_compact,
    format_priority_full,
    reader_opening,
)


def test_priority_vocabulary_has_one_compact_and_full_form():
    assert format_priority_compact("1", "Y4+") == "P1 · Y4+"
    assert format_priority_full("1", "Y4+") == "Priority 1 - Year 4+"
    assert format_priority_full("3", "ALL") == "Priority 3 - All students"


def test_priority_state_hides_internal_gates_and_keeps_latest_gate_primary():
    state = derive_priority_state(
        [
            {"time": "2026-08-05T09:00:00+05:00", "priority": "1", "label": "Y4+"},
            {"time": "2026-08-05T10:00:00+05:00", "priority": "1", "label": "_Cap+"},
            {"time": "2026-08-05T11:00:00+05:00", "priority": "1", "label": "Y3"},
            {"time": "2026-08-06T09:00:00+05:00", "priority": "2", "label": "Y2"},
        ],
        at="2026-08-05T12:00:00+05:00",
    )

    assert state is not None
    assert state["compact"] == "P1 · Y3"
    assert state["full"] == "Priority 1 - Year 3"
    assert state["eligible"] == ["Y4+", "Y3"]
    assert state["next"]["compact"] == "P2 · Y2"
    assert "_Cap+" not in str(state)


def test_a_new_round_starts_with_its_own_groups_only():
    milestones = [
        {"time": "2026-08-05T09:00:00+05:00", "priority": "1", "label": "Y4+"},
        {"time": "2026-08-05T11:00:00+05:00", "priority": "1", "label": "Y3"},
        {"time": "2026-08-06T09:00:00+05:00", "priority": "2", "label": "Y4+"},
    ]
    state = derive_priority_state(milestones, at="2026-08-06T09:30:00+05:00")

    assert state is not None
    assert state["eligible"] == ["Y4+"]


def test_a_reader_moves_on_to_the_next_round_once_theirs_closes():
    slots = {
        "P1 Y3": datetime(2026, 12, 22, 11),
        "P2 Y4+": datetime(2026, 12, 23, 9),
        "P2 Y3": datetime(2026, 12, 23, 11),
        "P3": datetime(2026, 12, 24, 9),
    }

    def opening(day: int, hour: int) -> tuple[str, bool]:
        found = reader_opening(slots, 3, 1, datetime(2026, 12, day, hour))
        assert found is not None
        return found.slot, found.is_open

    assert opening(22, 10) == ("P1 Y3", False)
    assert opening(23, 7) == ("P1 Y3", True)
    assert opening(23, 8) == ("P2 Y3", False)
    assert opening(23, 12) == ("P2 Y3", True)
    assert opening(24, 8) == ("P3", False)
    assert opening(31, 8) == ("P3", True)


def test_priority_state_keeps_future_gate_separate_before_registration_opens():
    state = derive_priority_state(
        [
            {"time": "2026-08-05T09:00:00+05:00", "priority": "1", "label": "Y4+"},
            {"time": "2026-08-05T11:00:00+05:00", "priority": "1", "label": "Y3"},
        ],
        at="2026-08-05T08:00:00+05:00",
    )

    assert state == {
        "compact": None,
        "full": None,
        "current": None,
        "eligible": [],
        "next": {
            "label": "Y4+",
            "time": "2026-08-05T09:00:00+05:00",
            "priority": "1",
            "compact": "P1 · Y4+",
            "full": "Priority 1 - Year 4+",
        },
    }
