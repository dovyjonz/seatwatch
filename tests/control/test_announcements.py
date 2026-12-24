"""Registrar announcement parsing against real (trimmed) registrar emails."""

import datetime as dt
from zoneinfo import ZoneInfo

import pytest

from seatwatch.control.announcements import Parsed, fill_in, kind_of, parse

pytestmark = pytest.mark.unit

ALMATY = ZoneInfo("Asia/Almaty")


@pytest.fixture
def parsed(registrar_email):
    def read(message_id: str) -> Parsed:
        subject, body, received = registrar_email(message_id)
        return parse(subject, body, received, ALMATY)

    return read


def at(*parts: int) -> dt.datetime:
    return dt.datetime(*parts, tzinfo=ALMATY)


def test_capacity_change_reads_subject_time_and_every_row(parsed):
    result = parsed("1a03cdefd9ff8ea1")

    assert result.kind == "capacity"
    assert result.effective_times == (at(2026, 8, 26, 16, 0),)
    assert result.effective_times[0].utcoffset() == dt.timedelta(hours=5)
    assert len(result.sections) == 9
    assert result.sections[0] == ("NUSM", "401", "1L", 52)
    assert result.sections[-1] == ("ECON", "211", "3T", 60)


def test_postponed_registration_takes_the_body_time_on_the_received_day(parsed):
    result = parsed("19fd0f8af8cba7a5")

    assert result.kind == "postponed"
    assert result.effective_times == (at(2026, 8, 5, 14, 0),)


def test_notice_ignores_a_time_repeated_in_parentheses(parsed):
    result = parsed("198c32ffbb70c19a")

    assert result.kind == "notice"
    assert result.effective_times == (at(2025, 8, 19, 22, 0),)


def test_notice_takes_the_first_time_and_its_wrapped_date(parsed):
    result = parsed("193ab20bab647af7")

    assert result.kind == "notice"
    assert result.effective_times == (at(2024, 12, 13, 14, 0),)


def test_notice_without_a_time_has_none(parsed):
    result = parsed("198c1fadceec78e2")

    assert result.kind == "notice"
    assert result.effective_times == ()


def test_key_dates_and_replies_are_recognised(parsed):
    assert parsed("1922e03d7cbc9cfd").kind == "key_dates"
    reply = parsed("19fff4857d419f46")
    assert reply.kind == "reply"


def test_immediate_instructor_change_reads_every_row(registrar_email):
    subject, body, received = registrar_email("19e3a59c2e517796")
    result = parse(subject, body, received, ALMATY)

    assert result.kind == "instructor"
    assert result.effective_times == (received.astimezone(ALMATY),)
    assert set(result.sections) == {
        ("PhDBS", "701-0", "1L", None),
        ("PhDBS", "701", "1L", None),
        ("MATH", "161", "1L", None),
        ("CHEM", "189c", "1Int", None),
    }


def test_schedule_change_rows_have_no_capacity(parsed):
    result = parsed("1a0438e08f31821f")

    assert result.kind == "schedule"
    assert [row[:3] for row in result.sections] == [
        ("EAS", "711", "1L"),
        ("PETE", "410", "1L"),
        ("MPP", "621", "1L"),
    ]
    assert all(row[3] is None for row in result.sections)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("effective from August 24 at 15.30 PM (effective time)", (24, 15, 30)),
        ("effective from August 24, at 13.30 PM", (24, 13, 30)),
        ("effective from August 24 at 3.30 PM", (24, 15, 30)),
        ("effective from* August\n26 at 16.00 (effective time): *", (26, 16, 0)),
    ],
)
def test_body_effective_time_keeps_24_hour_times_with_pm(text, expected):
    received = at(2026, 8, 24, 9, 0)
    result = parse(
        "[SCHEDULE ANNOUNCEMENT] NEW COURSES/SECTIONS", text, received, ALMATY
    )

    assert result.kind == "new_sections"
    (time,) = result.effective_times
    assert (time.month, time.day, time.hour, time.minute) == (8, *expected)


def test_subject_time_with_colon_and_at():
    subject = "[SCHEDULE ANNOUNCEMENT] PRIORITY UPDATES - EFFECTIVE FROM AT 20:30, AUGUST 13, 2026"
    result = parse(subject, "", at(2026, 8, 13, 10, 0), ALMATY)

    assert result.kind == "priority"
    assert result.effective_times == (at(2026, 8, 13, 20, 30),)


def test_postponed_collects_every_time():
    body = (
        "Registration for 4th-year students starts at 10:00, "
        "for 3rd-year students at 14:00 on August 20, and 2nd-year at 10:00 on August 21. "
        "Late registration opens from 22:00 (10:00 PM) on August 21."
    )
    received = at(2026, 8, 19, 18, 0)
    result = parse("Undergraduate Course Registration Update", body, received, ALMATY)

    assert result.kind == "postponed"
    assert result.effective_times == (
        at(2026, 8, 19, 10, 0),
        at(2026, 8, 20, 14, 0),
        at(2026, 8, 21, 10, 0),
        at(2026, 8, 21, 22, 0),
    )


@pytest.mark.parametrize(
    ("subject", "kind"),
    [
        (
            "[SCHEDULE ANNOUNCEMENT] CLASSROOM UPDATES FOR COURSES - EFFECTIVE IMMEDIATELY",
            "classroom",
        ),
        (
            "[SCHEDULE ANNOUNCEMENT] COURSE/SECTION CANCELLATION - EFFECTIVE IMMEDIATELY",
            "cancellation",
        ),
        ("[SCHEDULE ANNOUNCEMENT] CAPACITY DECREASE FOR COURSES", "capacity"),
        ("[SCHEDULE ANNOUNCEMENT] NEW COURSES/SECTIONS", "new_sections"),
        (
            "[SCHEDULE ANNOUNCEMENT] REGISTRATION POSTPONED FOR ALL STUDENTS",
            "postponed",
        ),
        ("Fwd: [SCHEDULE ANNOUNCEMENT] CAPACITY RAISE FOR COURSES", "reply"),
        (
            "[IMPORTANT] Fall 2026 Course Schedules and Registration Priorities Available",
            "key_dates",
        ),
        (
            "Restoration of SOM in the Third Priority Registration for ECON 101 and ECON 102",
            "priority",
        ),
        ("Re: Priority Registration for ECON 101", "reply"),
        ("Priority housing applications, Spring 2027", "other"),
        ("Final exam schedule", "other"),
    ],
)
def test_kind_from_subject(subject, kind):
    assert kind_of(subject) == kind


def test_a_misspelt_subject_date_falls_back_to_the_body():
    subject = (
        "[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE - EFFECTIVE FROM 16.00, AUGST 26, 2026"
    )
    received = at(2026, 8, 24, 9, 0)

    without_body = parse(subject, "", received, ALMATY)
    with_body = parse(
        subject, "Capacity rises effective from 16.00, August 26.", received, ALMATY
    )

    assert without_body.effective_times == ()  # not the received date
    assert with_body.effective_times == (at(2026, 8, 26, 16, 0),)


def test_a_capacity_section_is_the_token_before_the_cap():
    body = "SEDS UG ART 210 Introduction to 3D Design 1L 60"
    result = parse(
        "[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE FOR COURSES",
        body,
        at(2026, 8, 24, 9, 0),
        ALMATY,
    )
    assert result.sections == (("ART", "210", "1L", 60),)


def test_a_capacity_row_without_a_cap_keeps_its_last_section():
    body = (
        "SEDS UG ART 210 Introduction to 3D Design 1L\n"
        "SEDS UG ART 211 Introduction to 3D Design\n"  # no section: dropped
    )
    result = parse(
        "[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE FOR COURSES",
        body,
        at(2026, 8, 24, 9, 0),
        ALMATY,
    )
    assert result.sections == (("ART", "210", "1L", None),)


@pytest.mark.parametrize(
    ("subject", "body"),
    [
        ("Registration Update: registration postponed until 21:30 today.", ""),
        ("Registration starts at 21:30.", "We had to postpone it."),
    ],
)
def test_a_postponement_may_give_its_time_in_the_subject(subject, body):
    result = parse(subject, body, at(2026, 8, 24, 20, 0), ALMATY)

    assert result.kind == "postponed"
    assert result.effective_times == (at(2026, 8, 24, 21, 30),)


@pytest.mark.parametrize(
    ("kind", "body", "expected"),
    [
        pytest.param(
            "CAPACITY RAISE",
            "SSH UG PHYS 162 Physics II for Scientists with Laboratory\n1L\n230\n"
            "SSH UG PHYS 162 Physics II for Scientists with Laboratory 2L\n230\n",
            [("PHYS", "162", "1L", 230), ("PHYS", "162", "2L", 230)],
            id="wrapped title and cap",
        ),
        pytest.param(
            "CAPACITY DECREASE",
            "24 SMG UG GEOL 307 Geographic Information Systems 1L 11 Decrease\n",
            [("GEOL", "307", "1L", 11)],
            id="word after the cap",
        ),
        pytest.param(
            "CAPACITY RAISE",
            "3 SEDS UG CEE 466 Finite Element Methods 1L 45\n"
            "4 CEE 466 Finite Element Methods 1Lb 45\n",
            [("CEE", "466", "1L", 45), ("CEE", "466", "1Lb", 45)],
            id="no school or level",
        ),
        pytest.param(
            "INSTRUCTOR UPDATES",
            "SSH UG KAZ300 Kazakh Studies in the Post-Colonial Era 1S additional\n"
            "SSH UG PHYS 161 Physics I with Laboratory\n2Plb replace TBA\n",
            [("KAZ", "300", "1S", None), ("PHYS", "161", "2PLb", None)],
            id="no space in the code, and a type in another case",
        ),
        pytest.param(
            "COURSE/SECTION CANCELLATION",
            "SSH UG CHEM 101L General Chemistry I lab 5 ChLb cancelled\n"
            "SSH UG HST 380/TUR 380/ANT 380 Diversity in\nChina 1S cancelled\n",
            [("CHEM", "101L", "5ChLb", None), ("HST", "380", "1S", None)],
            id="spaced section and cross-listed code",
        ),
        pytest.param(
            "SCHEDULE CHANGES",
            "SSH UG ART 210 Introduction to 3D Design 1L move online\n"
            "SSH UG PHIL 350 History of 19th Century Philosophy 1L 6.302\n"
            "GSB PhD MBA 05 Principles of Finance 1 T 13:30-16:30\n",
            [("ART", "210", "1L", None), ("PHIL", "350", "1L", None)],
            id="3D, 19th and Tuesday are not sections",
        ),
        pytest.param(
            "COURSE/SECTION CANCELLATION",
            "SSH UG WCS 362 Screenwriting for Short Films 1 Cancelled\n"
            "We highly encourage students to check section 2L\n",
            [],
            id="no section type, and the footer is not a row",
        ),
    ],
)
def test_section_rows_as_the_registrar_writes_them(kind, body, expected):
    result = parse(
        f"[SCHEDULE ANNOUNCEMENT] {kind}", body, at(2026, 1, 12, 9, 0), ALMATY
    )
    assert list(result.sections) == expected


ENROLLED = {
    "FIN 201": {"1L", "2L"},
    "PHYS 161": {"2L", "2PLb"},
    "HST 400": {"1P"},
    "SOC 400": {"1Int", "2Int"},
    "WCS 362": {"1L"},
    "GEOL 101": {"1L"},
}


@pytest.mark.parametrize(
    ("kind", "row", "expected"),
    [
        (
            "CAPACITY RAISE",
            "GSB UG FIN 201 Principles of Finance 1 23",
            ("FIN", "201", "1L", 23),
        ),
        (
            "COURSE/SECTION CANCELLATION",
            "SSH UG WCS 362 Screenwriting for Short Films 1 Cancelled",
            ("WCS", "362", "1L", None),
        ),
        (
            "CLASSROOM UPDATES",
            "SMG UG GEOL 101 Fundamentals of Geology 1 Red Hall",
            ("GEOL", "101", "1L", None),
        ),
        (
            "NEW COURSES/SECTIONS",
            "5 SSH UG SOC 400 Research Assistance 2 Online Online A Person 10 approval",
            ("SOC", "400", "2Int", None),
        ),
        (
            "NEW COURSES/SECTIONS",
            "17 SSH UG HST 400 Research Project Online Online A Person 1 approval",
            ("HST", "400", "1P", None),
        ),
    ],
)
def test_the_enrollment_data_completes_a_row_that_fits_one_section(kind, row, expected):
    result = parse(
        f"[SCHEDULE ANNOUNCEMENT] {kind}", row, at(2026, 1, 12, 9, 0), ALMATY
    )

    assert result.sections == ()
    assert fill_in(result.unread, ENROLLED) == ((expected,), ())


@pytest.mark.parametrize(
    ("kind", "row"),
    [
        pytest.param(
            "INSTRUCTOR UPDATES",
            "SSH UG PHYS 161 Physics I 2 replace TBA",
            id="two sections with that number",
        ),
        pytest.param(
            "NEW COURSES/SECTIONS",
            "SSH UG WCS 362 Screenwriting 2 online online",
            id="a section not in the data yet",
        ),
        pytest.param(
            "COURSE/SECTION CANCELLATION",
            "SSH UG WCS 362 Screenwriting 1F cancelled",
            id="an unknown type",
        ),
        pytest.param(
            "COURSE/SECTION CANCELLATION",
            "SSH UG WCS 362 Screenwriting 2 1 cancelled",
            id="two numbers",
        ),
        pytest.param(
            "CAPACITY RAISE",
            "SSH UG WCS 362 Screenwriting 23",
            id="one number that may be the section or the cap",
        ),
        pytest.param(
            "CAPACITY RAISE", "SSH UG WCS-362 Screenwriting 1L 23", id="an odd code"
        ),
    ],
)
def test_an_unclear_row_stays_unread_with_its_text(kind, row):
    result = parse(
        f"[SCHEDULE ANNOUNCEMENT] {kind}", row, at(2026, 1, 12, 9, 0), ALMATY
    )
    found, unread = fill_in(result.unread, ENROLLED)

    assert (result.sections, found) == ((), ())
    assert [item.text for item in unread] == [row]


def test_an_odd_row_does_not_lend_its_section_to_the_row_above():
    body = (
        "SSH UG PHYS 162 Physics II 1L 230\n"
        "SSH UG KAZ-300 Kazakh Studies 2S 50\n"
        "SSH GrM SOC 500 Theory 1 20\n"  # graduate: left out
    )
    result = parse(
        "[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE", body, at(2026, 1, 12, 9, 0), ALMATY
    )
    assert result.sections == (("PHYS", "162", "1L", 230),)
    assert [item.text for item in result.unread] == [
        "SSH UG KAZ-300 Kazakh Studies 2S 50"
    ]
