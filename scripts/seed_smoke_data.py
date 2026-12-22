"""Create a deterministic generated-site fixture for browser smoke tests."""

import json
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from seatwatch.config import Semester
from seatwatch.data.checkpointed_state import CheckpointedStateStore
from seatwatch.data.database_manager import DatabaseManager
from seatwatch.models import Course, EnrollmentSnapshot, Section

SMOKE_SEMESTER = "Fall 2026"
SMOKE_ROOT = Path("output/generated-site-smoke")


def _slots(
    day: str, hours: tuple[int, ...], groups: tuple[str, ...]
) -> list[tuple[str, str]]:
    return [
        (f"{day}T{hour:02}:00:00", group)
        for hour, group in zip(hours, groups, strict=True)
    ]


_YEARS = ("Y4+", "Y3", "Y2", "Y1")

SMOKE_SEMESTERS = {
    SMOKE_SEMESTER: Semester(
        registrar_url="https://registrar.smoke.test/fall-2026?termid=826",
        priorities={
            "1": [
                *_slots("2026-08-05", (9, 11, 14), _YEARS[:3]),
                ("2026-08-12T09:00:00", "Y1"),
            ],
            "2": _slots("2026-08-13", (9, 11, 13, 15), _YEARS),
            "3": [("2026-08-14T09:00:00", "ALL")],
        },
        deadlines=[("2026-08-26T12:00:00", "Drop"), ("2026-08-28T17:30:00", "Close")],
    ),
    "Summer 2026": Semester(
        registrar_url="https://registrar.smoke.test/summer-2026?termid=825",
        priorities={
            "1": _slots("2026-05-12", (10, 11, 12, 13), _YEARS),
            "2": _slots("2026-05-13", (10, 11), ("Y3+", "Y1+")),
            "3": [("2026-05-14T10:00:00", "ALL")],
            "4": [("2026-05-18T15:00:00", "_Cap+")],
        },
        deadlines=[("2026-06-03T12:00:00", "Drop"), ("2026-06-05T17:30:00", "Close")],
    ),
    "Spring 2026": Semester(
        registrar_url="https://registrar.smoke.test/spring-2026?termid=824",
        priorities={
            "1": _slots("2025-12-17", (9, 11, 13, 15), _YEARS),
            "2": _slots("2025-12-18", (9, 11, 13, 15), _YEARS),
            "3": [("2025-12-19T09:00:00", "ALL")],
        },
    ),
    "Fall 2025": Semester(
        registrar_url="https://registrar.smoke.test/fall-2025?termid=823",
        priorities={
            "1": [
                *_slots("2025-08-06", (9, 11, 13), _YEARS[:3]),
                ("2025-08-13T09:00:00", "Y1"),
            ],
            "2": _slots("2025-08-14", (9, 11, 13, 15), _YEARS),
            "3": [("2025-08-15T09:00:00", "ALL")],
        },
    ),
    "Summer 2025": Semester(
        registrar_url="https://registrar.smoke.test/summer-2025?termid=822",
        priorities={
            "1": _slots("2025-05-12", (10, 11, 12, 13), _YEARS),
            "2": _slots("2025-05-13", (10, 11), ("Y3+", "Y1+")),
            "3": [("2025-05-14T10:00:00", "ALL")],
        },
    ),
}


def _seed_semester(
    *,
    semester: str,
    snapshot: EnrollmentSnapshot,
    data_dir: Path,
) -> DatabaseManager:
    """Store one snapshot in the semester's v2 database, creating it if needed."""
    database = data_dir / (
        f"enrollment_{DatabaseManager._sanitize_semester_name_static(semester)}.db"
    )
    if not database.exists():
        CheckpointedStateStore(database)
    manager = DatabaseManager(db_path=str(database), semester=semester)
    manager.store_enrollment_snapshot(snapshot)
    return manager


_SNAPSHOT_TIMESTAMPS = {
    "Fall 2026": [
        "2026-08-05 08:55:00",
        "2026-08-05 09:05:00",
        "2026-08-13 09:05:00",
        "2026-08-14 09:05:00",
        "2026-08-20 12:00:00",
    ],
    "Summer 2026": [
        "2026-05-12 09:55:00",
        "2026-05-12 10:05:00",
        "2026-05-13 10:05:00",
        "2026-05-14 10:05:00",
        "2026-06-05 17:30:00",
    ],
    "Spring 2026": [
        "2025-12-17 08:55:00",
        "2025-12-17 09:05:00",
        "2025-12-18 09:05:00",
        "2025-12-19 09:05:00",
    ],
    "Fall 2025": [
        (datetime(2025, 8, 6, 8, 55) + timedelta(minutes=45 * step)).strftime(
            "%Y-%m-%d %H:%M:%S"
        )
        for step in range(292)
    ],
    "Summer 2025": [
        "2025-05-12 09:55:00",
        "2025-05-12 10:05:00",
        "2025-05-13 10:05:00",
        "2025-05-14 10:05:00",
    ],
}


def _section(
    section_id: str,
    section_type: str,
    enrollment: int,
    *,
    capacity: int = 20,
    instructor: str = "Test Instructor",
) -> Section:
    return Section(
        section_id,
        section_type,
        enrollment,
        capacity,
        enrollment / capacity,
        instructor,
    )


def _course(
    code: str,
    sections: dict[str, Section],
    title: str,
) -> Course:
    average_fill = sum(section.fill for section in sections.values()) / len(sections)
    return Course(code, code.split()[0], sections, average_fill, title)


def _common_courses(semester: str, step: int) -> dict[str, Course]:
    # The long Fall 2025 history is the Overview's comparison reference.
    enrollment = 8 + (
        10 * step // (len(_SNAPSHOT_TIMESTAMPS[semester]) - 1)
        if semester == "Fall 2025"
        else step % 11
    )
    return {
        "MATH 161": _course(
            "MATH 161",
            {
                "1L": _section("1L", "Lecture", enrollment),
                "1R": _section("1R", "Recitation", max(6, enrollment - 2)),
                "3L": _section("3L", "Lecture", max(5, enrollment - 4)),
            },
            "Calculus I",
        ),
        "KAZ 368": _course(
            "KAZ 368",
            {
                "001": _section(
                    "001",
                    "Lecture",
                    enrollment,
                    instructor=(
                        "New Instructor"
                        if semester == "Fall 2026"
                        else "Test Instructor"
                    ),
                )
            },
            "Onomastics: History and Function of Names",
        ),
        "KAZ 100": _course(
            "KAZ 100",
            {"001": _section("001", "Lecture", enrollment)},
            f"Kazakh Language I ({semester})",
        ),
    }


def _courses_for_semester(semester: str, step: int) -> dict[str, Course]:
    courses = _common_courses(semester, step)
    enrollment = 8 + (step % 11)

    if semester == "Fall 2026":
        courses.update(
            {
                "ANT 101": _course(
                    "ANT 101",
                    {"001": _section("001", "Lecture", min(enrollment, 12))},
                    "Introduction to Anthropology",
                ),
                "ANT 233": _course(
                    "ANT 233",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Current-term-only history fixture",
                ),
                "BIOL 101": _course(
                    "BIOL 101",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Introduction to Biology",
                ),
                "HST 100": _course(
                    "HST 100",
                    {"001": _section("001", "Lecture", enrollment)},
                    "World History",
                ),
                "HST 104": _course(
                    "HST 104",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Modern History",
                ),
                "LING 131": _course(
                    "LING 131",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Introduction to Linguistics",
                ),
                "PHYS 101": _course(
                    "PHYS 101",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Physics fixture",
                ),
                "SOC 101": _course(
                    "SOC 101",
                    {"001": _section("001", "Lecture", 18)},
                    "Sociology fixture",
                ),
                "TEST 101": _course(
                    "TEST 101",
                    {"001": _section("001", "Lecture", 20)},
                    "Generated-site smoke fixture",
                ),
                "WLL 101": _course(
                    "WLL 101",
                    {"001": _section("001", "Lecture", enrollment)},
                    "World languages fixture",
                ),
                "ZOO 101": _course(
                    "ZOO 101",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 102": _course(
                    "ZOO 102",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 103": _course(
                    "ZOO 103",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 104": _course(
                    "ZOO 104",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 105": _course(
                    "ZOO 105",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 106": _course(
                    "ZOO 106",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 107": _course(
                    "ZOO 107",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 108": _course(
                    "ZOO 108",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 109": _course(
                    "ZOO 109",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 110": _course(
                    "ZOO 110",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 111": _course(
                    "ZOO 111",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
                "ZOO 112": _course(
                    "ZOO 112",
                    {"001": _section("001", "Lecture", enrollment)},
                    "Scroll-tail fixture",
                ),
            }
        )

    if semester == "Summer 2026":
        courses.update(
            {
                "ANT 110": _course(
                    "ANT 110",
                    {"001": _section("001", "Lecture", 20)},
                    "Social and Cultural Anthropology",
                ),
                "ANT 111": _course(
                    "ANT 111",
                    {"001": _section("001", "Lecture", 25)},
                    "Over-capacity course fixture",
                ),
                "BUS 101": _course(
                    "BUS 101",
                    {"001": _section("001", "Lecture", 20)},
                    "Full-capacity graph fixture",
                ),
                "CHME 403": _course(
                    "CHME 403",
                    {
                        "1L": _section("1L", "Lecture", 20),
                        "1B": _section("1B", "Lab", 20),
                    },
                    "Required-type-full fixture",
                ),
            }
        )

    return courses


def seed_spring_priority_course(data_dir: Path) -> Semester:
    semester = "Spring 2027"
    course = _course(
        "ECON 101", {"001": _section("001", "Lecture", 8)}, "Principles of Economics"
    )
    _seed_semester(
        semester=semester,
        snapshot=EnrollmentSnapshot(
            "2026-12-15 09:00:00",
            semester,
            course.average_fill,
            {course.course_code: course},
        ),
        data_dir=data_dir,
    )
    return Semester(
        registrar_url="https://registrar.smoke.test/spring-2027?termid=827",
        priorities={"1": _slots("2026-12-22", (9, 11, 13, 15), _YEARS)},
    )


def smoke_clocks() -> dict[str, str]:
    zone = ZoneInfo("Asia/Almaty")
    term = SMOKE_SEMESTERS[SMOKE_SEMESTER]
    opens = datetime.fromisoformat(term.priorities["1"][0][0])
    closes = datetime.fromisoformat(term.deadlines[-1][0])
    return {
        state: value.replace(tzinfo=zone).isoformat()
        for state, value in {
            "before": opens - timedelta(minutes=1),
            "live": datetime.fromisoformat(_SNAPSHOT_TIMESTAMPS[SMOKE_SEMESTER][-1]),
            "ended": closes + timedelta(days=1, minutes=1),
        }.items()
    }


def _seed_updates(data_dir: Path) -> None:
    """Two posts as the channel got them: a table with a fold, and plain lines."""
    link = "https://t.me/seatwatch_bot?start=watch_fall-2026"
    head = '<tr><th>Section</th><th>Was</th><th align="right">Now</th></tr>'
    rows = (
        f'<tr><th colspan="3" align="left"><a href="{link}_math-161">MATH 161</a>'
        " Calculus I</th></tr>"
        '<tr><td>1L</td><td>Jane Doe</td><td align="right">Ann Smith</td></tr>'
    )
    table = f"<table compact>{head}{rows}</table>"
    posts = [
        (
            "2026-08-05T04:10:00+00:00",
            "priorities",
            (
                "<h4>Priority list changed: 1 course</h4>"
                f'<p><b><a href="{link}_math-161">MATH 161</a></b><br>'
                "P1 added: Y3 Computer Science<br>Prerequisites changed</p>"
                '<footer>Found <tg-time unix="1785903000">5 Aug 09:10</tg-time></footer>'
            ),
        ),
        (
            "2026-08-05T06:15:00+00:00",
            "professors",
            (
                f"<h4>Professor changes: 2 sections</h4>{table}"
                "<details><summary>Professor changes in 1 more course</summary>"
                f"{table}</details><footer>P1, Y3. Seats as of "
                '<tg-time unix="1785910500">5 Aug 11:15</tg-time></footer>'
            ),
        ),
    ]
    log = data_dir / "announced" / "fall-2026" / "posts.jsonl"
    log.parent.mkdir(parents=True, exist_ok=True)
    log.write_text(
        "".join(
            json.dumps({"at": at, "topic": topic, "silent": False, "html": html}) + "\n"
            for at, topic, html in posts
        )
    )


def main(*, data_dir: Path = SMOKE_ROOT / "data") -> None:
    data_dir.mkdir(parents=True, exist_ok=True)
    for semester, timestamps in _SNAPSHOT_TIMESTAMPS.items():
        for step, timestamp in enumerate(timestamps):
            courses = _courses_for_semester(semester, step)
            snapshot = EnrollmentSnapshot(
                timestamp=timestamp,
                semester=semester,
                overall_fill=sum(course.average_fill for course in courses.values())
                / len(courses),
                courses=courses,
            )
            _seed_semester(
                semester=semester,
                snapshot=snapshot,
                data_dir=data_dir,
            )
    _seed_updates(data_dir)


if __name__ == "__main__":
    main()
