"""Announcement intake: recorded once, hidden milestones added by default."""

import datetime as dt
import sqlite3
from zoneinfo import ZoneInfo

import pytest

from seatwatch.control.intake import intake
from seatwatch.control.store import ControlStore

pytestmark = pytest.mark.unit

ALMATY = ZoneInfo("Asia/Almaty")


@pytest.fixture
def store(tmp_path):
    return ControlStore(tmp_path / "control.db")


@pytest.fixture
def load(registrar_email):
    return registrar_email


@pytest.fixture
def take(store, registrar_email):
    def run(message_id, *, now, received=None):
        subject, body, fixture_received = registrar_email(message_id)
        return intake(
            store,
            message_id=message_id,
            subject=subject,
            body=body,
            received_at=received or fixture_received,
            now=now,
            tz=ALMATY,
        )

    return run


def test_the_same_message_twice_adds_one_announcement_and_one_milestone(
    store, load, take
):
    _, _, received = load("1a03cdefd9ff8ea1")
    now = received + dt.timedelta(minutes=2)

    note = take("1a03cdefd9ff8ea1", now=now)
    again = take("1a03cdefd9ff8ea1", now=now)

    assert again is None
    assert len(store.announcements()) == 1
    (milestone,) = store.milestones()
    assert milestone.at == dt.datetime(2026, 8, 26, 16, 0, tzinfo=ALMATY)
    assert (milestone.label, milestone.source) == ("Capacity change", "email")
    assert note is not None
    assert note.cancellable
    assert note.text == (
        "Capacity change from 16:00, Wed 26 Aug\n"
        "NUSM 401 1L; NUSM 402 1L and 4 more\n"
        "Hidden milestone added: checks speed up around it."
    )


def test_a_classroom_change_adds_no_milestone_but_sends_a_plain_note(store):
    now = dt.datetime(2026, 8, 27, 12, 0, tzinfo=ALMATY)
    note = intake(
        store,
        message_id="classroom-1",
        subject="[SCHEDULE ANNOUNCEMENT] CLASSROOM UPDATES FOR COURSES - EFFECTIVE IMMEDIATELY",
        body="Dear Students, the following rooms change.",
        received_at=now,
        now=now,
        tz=ALMATY,
    )

    assert store.milestones() == []
    assert note is not None
    assert not note.cancellable
    assert note.text.startswith("Classroom change: [SCHEDULE ANNOUNCEMENT] CLASSROOM")
    assert note.text.endswith("Dear Students, the following rooms change.")


def test_an_announcement_received_2h_before_intake_is_recorded_silently(
    store, load, take
):
    _, _, received = load("1a03cdefd9ff8ea1")

    note = take("1a03cdefd9ff8ea1", now=received + dt.timedelta(hours=2))

    assert note is None
    assert len(store.announcements()) == 1
    # 16:00 local is still ahead of 14:00 local, so the milestone is kept.
    assert len(store.milestones()) == 1


def test_an_effective_time_more_than_1h_past_adds_no_milestone(store, load, take):
    _, _, received = load("1a03cdefd9ff8ea1")
    late = dt.datetime(2026, 8, 26, 17, 30, tzinfo=ALMATY)

    note = take("1a03cdefd9ff8ea1", now=late, received=late)

    assert store.milestones() == []
    assert note is not None
    assert not note.cancellable
    assert (
        "It took effect at 16:00, Wed 26 Aug, so no milestone was added." in note.text
    )


def test_other_emails_are_recorded_without_a_note(store):
    now = dt.datetime(2026, 12, 1, 12, 0, tzinfo=ALMATY)
    note = intake(
        store,
        message_id="exam-1",
        subject="Final exam schedule",
        body="See the attached schedule.",
        received_at=now,
        now=now,
        tz=ALMATY,
    )

    assert note is None
    assert [item.kind for item in store.announcements()] == ["other"]


def test_cancelling_an_announcement_cancels_all_its_milestones(store, load, take):
    _, _, received = load("19fd0f8af8cba7a5")
    note = take("19fd0f8af8cba7a5", now=received)
    assert note is not None
    assert note.text.endswith(
        "The site shows the old slot times until settings.toml changes."
    )

    assert store.set_announcement_cancelled(note.announcement_id, True) == 1
    assert store.active_milestone_times() == ()
    store.set_announcement_cancelled(note.announcement_id, False)
    assert len(store.active_milestone_times()) == 1


def test_a_failed_milestone_insert_leaves_no_announcement(store):
    at = dt.datetime(2026, 8, 26, 16, 0, tzinfo=ALMATY)
    with pytest.raises(sqlite3.IntegrityError):
        store.add_announcement(
            message_id="m1",
            received_at=at,
            subject="Capacity",
            kind="capacity",
            effective_times=(at,),
            sections=(),
            excerpt="",
            milestones=((at, None, "email"),),  # type: ignore[arg-type]
        )
    assert store.announcements() == []
    assert not store.has_announcement("m1")  # the next poll retries it


def test_an_effective_time_over_120_days_ahead_adds_no_milestone(store, take):
    early = dt.datetime(2026, 4, 1, 12, 0, tzinfo=ALMATY)  # 147 days before

    note = take("1a03cdefd9ff8ea1", now=early, received=early)

    assert store.milestones() == []
    assert note is not None
    assert not note.cancellable
    assert (
        "It takes effect at 16:00, Wed 26 Aug, more than 120 days ahead, "
        "so no milestone was added." in note.text
    )


def test_a_new_priority_email_asks_for_one_list_refresh(store, load, take):
    _, _, received = load("1a2a299120d182db")
    now = received + dt.timedelta(minutes=2)

    note = take("1a2a299120d182db", now=now)
    take("1a2a299120d182db", now=now)

    assert note is not None
    assert note.text.startswith("Priority change: Restoration of SOM")
    assert [request.action for request in store.open_requests()] == ["priorities"]


def test_an_old_or_unrelated_email_does_not_refresh_the_list(store, load, take):
    _, _, received = load("1a2a299120d182db")
    take("1a2a299120d182db", now=received + dt.timedelta(days=1))
    _, _, received = load("1a03cdefd9ff8ea1")
    take("1a03cdefd9ff8ea1", now=received)

    assert store.open_requests() == []


CAPACITY = "[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE FOR COURSES - EFFECTIVE IMMEDIATELY"
UNCLEAR = (
    "SSH UG PHYS 162 Physics II 1L 230\n"
    "GSB UG FIN 201 Principles of Finance 1 23\n"
    "SSH UG PER 101 Beginner Persian 7 24\n"
)


def take_unclear(store, enrolled, *, late=dt.timedelta(0)):
    received = dt.datetime(2026, 12, 24, 12, 0, tzinfo=ALMATY)
    return intake(
        store,
        message_id="unclear",
        subject=CAPACITY,
        body=UNCLEAR,
        received_at=received,
        now=received + late,
        tz=ALMATY,
        enrolled=enrolled,
    )


def test_unclear_rows_are_completed_or_quoted_to_the_operator(store):
    note = take_unclear(store, lambda: {"FIN 201": {"1L": 20}, "PER 101": {"1L": 24}})

    (stored,) = store.announcements()
    assert stored.sections == (
        ("PHYS", "162", "1L", 230),
        ("FIN", "201", "1L", 23),
        ("PER", "101", "7", 24),
    )
    assert note is not None
    assert "these sections: FIN 201 1L." in note.text
    assert note.text.endswith("The email doesn't say:\nPER 101 7: the section type")


@pytest.mark.parametrize(
    ("kind", "stored_as"),
    [("COURSE/SECTION CANCELLATION", "1S"), ("NEW COURSES/SECTIONS", "1L")],
)
def test_a_wrong_section_type_is_corrected_unless_the_section_is_new(
    store, kind, stored_as
):
    now = dt.datetime(2026, 12, 28, 15, 44, tzinfo=ALMATY)
    note = intake(
        store,
        message_id="types",
        subject=f"[SCHEDULE ANNOUNCEMENT] {kind} - EFFECTIVE IMMEDIATELY",
        body="SSH UG KAZ 313 Kazakh for Business 1L cancelled",
        received_at=now,
        now=now,
        tz=ALMATY,
        enrolled=lambda: {"KAZ 313": {"1S": 30, "2S": 30}},
    )

    (stored,) = store.announcements()
    assert stored.sections == (("KAZ", "313", stored_as, None),)
    assert note is not None
    assert ("KAZ 313 1L is 1S." in note.text) == (stored_as == "1S")


def test_unread_rows_reach_the_operator_even_when_the_email_is_old(store):
    assert take_unclear(store, dict, late=dt.timedelta(hours=5)) is not None


def test_missing_enrollment_data_still_records_and_quotes_the_email(store):
    def broken():
        raise sqlite3.OperationalError("database is locked")

    note = take_unclear(store, broken)

    (stored,) = store.announcements()
    assert stored.sections == (
        ("PHYS", "162", "1L", 230),
        ("FIN", "201", "1", 23),
        ("PER", "101", "7", 24),
    )
    assert note is not None
    assert "FIN 201 1: the section type" in note.text


@pytest.mark.parametrize(
    ("change", "seats", "effective", "cap", "line"),
    [
        ("increase 13", 0, "IMMEDIATELY", 13, "KFL 101 1L to 13."),
        ("increase 13", 40, "FROM 13.30, DECEMBER 29, 2026", 53, "KFL 101 1L to 53."),
        ("raise by 5", 20, "FROM 13.30, DECEMBER 29, 2026", 25, "KFL 101 1L to 25."),
        ("decrease 30", 20, "FROM 13.30, DECEMBER 29, 2026", None, "total or the de"),
        ("increase 13", 10, "FROM 13.30, DECEMBER 29, 2026", None, "total or the in"),
        # The data may already include a change in force.
        ("increase 13", 40, "IMMEDIATELY", None, "total or the increase"),
        ("raise by 5", 20, "IMMEDIATELY", None, "only the increase of 5"),
    ],
)
def test_the_current_seats_settle_a_change_only_when_one_total_fits(
    store, change, seats, effective, cap, line
):
    now = dt.datetime(2026, 12, 28, 17, 0, tzinfo=ALMATY)
    note = intake(
        store,
        message_id="change",
        subject=f"[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE - EFFECTIVE {effective}",
        body=f"SSH UG KFL 101 Elementary Kazakh 1L {change}",
        received_at=now,
        now=now,
        tz=ALMATY,
        enrolled=lambda: {"KFL 101": {"1L": seats}},
    )

    (stored,) = store.announcements()
    assert stored.sections == (("KFL", "101", "1L", cap),)
    assert note is not None
    assert line in note.text


def test_an_email_that_breaks_the_parser_is_recorded_and_quoted(store, monkeypatch):
    def broken(*_):
        raise ValueError("odd")

    monkeypatch.setattr("seatwatch.control.intake.parse", broken)
    note = take_unclear(store, dict)

    assert [item.kind for item in store.announcements()] == ["capacity"]
    assert note is not None
    assert "GSB UG FIN 201 Principles of Finance 1 23" in note.text
