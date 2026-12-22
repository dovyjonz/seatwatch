"""
Shared pytest fixtures for SeatWatch tests.

This module provides reusable test fixtures including:
- Model builders (Section, Course, EnrollmentSnapshot)
- Temporary database fixtures
- Mock configuration
"""

from datetime import timedelta
from typing import Any
from unittest.mock import patch

import pytest
import time_machine

from seatwatch.models import (
    Course,
    EnrollmentSnapshot,
    Section,
)


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--days-ahead",
        type=int,
        default=0,
        help="run with the clock this many days ahead, to find tests tied to today",
    )
    parser.addoption(
        "--research",
        action="store_true",
        help="also run the slow forecast tests that need local research data",
    )


def pytest_configure(config: pytest.Config) -> None:
    if days := config.getoption("--days-ahead"):
        # Before the test modules are imported, so times they compute agree.
        clock = time_machine.travel(timedelta(days=days))
        clock.start()
        config.add_cleanup(clock.stop)


def pytest_collection_modifyitems(
    config: pytest.Config, items: list[pytest.Item]
) -> None:
    skips = {}
    if config.getoption("--days-ahead"):
        skips["file_times"] = "file times follow the real clock"
    if not config.getoption("--research"):
        skips["research"] = "needs --research and local research data"
    for item in items:
        for marker, reason in skips.items():
            if marker in item.keywords:
                item.add_marker(pytest.mark.skip(reason=reason))


# =============================================================================
# Model Factory Fixtures
# =============================================================================


@pytest.fixture
def full_section() -> Section:
    """Create a section that is at capacity."""
    return Section(
        section_id="20L",
        section_type="L",
        enrollment=30,
        capacity=30,
        fill=1.0,
    )


@pytest.fixture
def sample_course() -> Course:
    """Create a sample course with multiple sections."""
    sections = {
        "10L": Section(
            section_id="10L",
            section_type="L",
            enrollment=25,
            capacity=30,
            fill=0.83,
        ),
        "11L": Section(
            section_id="11L",
            section_type="L",
            enrollment=28,
            capacity=30,
            fill=0.93,
        ),
        "1R": Section(
            section_id="1R",
            section_type="R",
            enrollment=20,
            capacity=25,
            fill=0.80,
        ),
    }
    return Course(
        course_code="CS 101",
        department="CS",
        sections=sections,
        average_fill=0.85,
        course_title="Introduction to Computer Science",
    )


@pytest.fixture
def full_course() -> Course:
    """Create a course where all sections of one type are full."""
    sections = {
        "10L": Section(
            section_id="10L",
            section_type="L",
            enrollment=30,
            capacity=30,
            fill=1.0,
        ),
        "11L": Section(
            section_id="11L",
            section_type="L",
            enrollment=30,
            capacity=30,
            fill=1.0,
        ),
    }
    return Course(
        course_code="CS 102",
        department="CS",
        sections=sections,
        average_fill=1.0,
    )


@pytest.fixture
def sample_snapshot(sample_course: Course) -> EnrollmentSnapshot:
    """Create a sample enrollment snapshot."""
    return EnrollmentSnapshot(
        timestamp="2024-01-15 10:30:00",
        semester="Spring 2024",
        overall_fill=0.75,
        courses={sample_course.course_code: sample_course},
    )


@pytest.fixture
def previous_snapshot() -> EnrollmentSnapshot:
    """Create a previous snapshot for comparison testing."""
    sections = {
        "10L": Section(
            section_id="10L",
            section_type="L",
            enrollment=20,
            capacity=30,
            fill=0.67,
        ),
    }
    course = Course(
        course_code="CS 101",
        department="CS",
        sections=sections,
        average_fill=0.67,
    )
    return EnrollmentSnapshot(
        timestamp="2024-01-15 09:00:00",
        semester="Spring 2024",
        overall_fill=0.70,
        courses={"CS 101": course},
    )


@pytest.fixture
def current_snapshot() -> EnrollmentSnapshot:
    """Create a current snapshot for comparison testing."""
    sections = {
        "10L": Section(
            section_id="10L",
            section_type="L",
            enrollment=25,
            capacity=30,
            fill=0.83,
        ),
        "11L": Section(
            section_id="11L",
            section_type="L",
            enrollment=15,
            capacity=30,
            fill=0.50,
        ),
    }
    course = Course(
        course_code="CS 101",
        department="CS",
        sections=sections,
        average_fill=0.67,
    )
    return EnrollmentSnapshot(
        timestamp="2024-01-15 10:30:00",
        semester="Spring 2024",
        overall_fill=0.75,
        courses={"CS 101": course},
    )


# =============================================================================
# Database Fixtures
# =============================================================================


# =============================================================================
# Configuration Fixtures
# =============================================================================


@pytest.fixture
def mock_config() -> dict[str, Any]:
    """Create a mock configuration dictionary."""
    return {
        "paths": {
            "data_dir": "/tmp/test_data",
            "output_dir": "/tmp/test_output",
        },
        "telegram": {
            "bot_token": "test_token",
            "chat_id": "test_chat_id",
            "dry_run": True,
        },
        "settings": {
            "semester": "Spring 2024",
        },
    }


# =============================================================================
# Data Fixtures
# =============================================================================


@pytest.fixture
def open_registrar_sheet():
    """Open every workbook as a small registrar sheet with the given first cell."""
    from unittest.mock import MagicMock

    header = ["Level", "Course Abbr", "S/T", "Course Title", "Enr", "Cap", "Faculty"]
    rows = [
        ["UG", "CS 101", "1L", "Intro", 25, 30, "Ann Lee(P)"],
        ["UG", "CS 101", "1L", "Intro", 25, 30, "Ann Lee(P)"],  # second meeting day
        ["UG", "MATH 161", "2R", "Calculus", 0, 24, ""],
    ]

    def opened(label: str):
        cells = [[label], ["12/10/2026 10:30:00 AM"], header, *rows]
        sheet = MagicMock(nrows=len(cells), ncols=len(header))
        sheet.cell_value.side_effect = lambda row, column: cells[row][column]
        workbook = MagicMock()
        workbook.sheet_by_index.return_value = sheet
        return patch(
            "seatwatch.data.excel_reader.xlrd.open_workbook", return_value=workbook
        )

    return opened


# =============================================================================
# Comparison Fixtures
# =============================================================================


@pytest.fixture
def mock_decision_logger():
    """Prevent the scheduler from writing decision logs during tests."""
    with patch("seatwatch.automation.scheduler.TwoPhaseScheduler._log_decision"):
        yield


@pytest.fixture(autouse=True)
def _fresh_settings(tmp_path, monkeypatch):
    """Isolate tests from a developer's .env and from cached settings."""
    import seatwatch.config as config_mod

    monkeypatch.setattr(config_mod, "ENV_PATH", tmp_path / "missing.env")
    config_mod.get_settings.cache_clear()
    yield
    config_mod.get_settings.cache_clear()


@pytest.fixture(autouse=True)
def _isolated_control_store(tmp_path, monkeypatch):
    """Point every ``ControlStore.from_settings`` at ``tmp_path``, never ``data/``."""
    from seatwatch.control.store import ControlStore

    monkeypatch.setattr(
        ControlStore,
        "from_settings",
        classmethod(lambda cls, settings=None: cls(tmp_path / "control.db")),
    )


@pytest.fixture(autouse=True)
def _no_channel_updates(monkeypatch):
    """Schedulers under test never read ``data/`` or post updates.

    Tests of the updates import ``announce_updates`` themselves.
    """
    from unittest.mock import AsyncMock

    from seatwatch.services import channel_updates

    monkeypatch.setattr(
        channel_updates, "announce_updates", AsyncMock(return_value=False)
    )


@pytest.fixture
def make_settings():
    """Build ``Settings`` from the repository settings with targeted overrides.

    Dict overrides for section fields (``website={"base_url": ...}``) update that
    section; ``semesters`` takes ``Semester`` models or dicts of their fields.
    """
    from pydantic import BaseModel

    from seatwatch.config import Semester, get_settings

    def build(**overrides):
        base = get_settings()
        updates = {}
        for name, value in overrides.items():
            if name == "semesters":
                value = {
                    key: Semester(**item) if isinstance(item, dict) else item
                    for key, item in value.items()
                }
            elif isinstance(value, dict):
                current = getattr(base, name)
                if isinstance(current, BaseModel):
                    value = current.model_copy(update=value)
            updates[name] = value
        return base.model_copy(update=updates)

    return build


@pytest.fixture
def make_subscription_forecasts(tmp_path):
    from datetime import UTC, datetime

    from seatwatch.subscriptions.forecasts import SubscriptionForecasts

    def build(catalog, semesters=("Spring 2024",)):
        return SubscriptionForecasts(
            tmp_path,
            semesters,
            catalog,
            clock=lambda: datetime(2024, 1, 17, tzinfo=UTC),
        )

    return build


@pytest.fixture
def publish_subscription_forecast(tmp_path, monkeypatch):
    import json

    from seatwatch.forecast import SLOTS
    from seatwatch.forecast.read import forecast_path, priority_directory
    from seatwatch.priorities.rules import CourseRules, tiers_digest
    from seatwatch.website.config import semester_to_slug

    monkeypatch.setattr(
        "seatwatch.subscriptions.forecasts.get_priority_milestones",
        lambda _semester: [
            {"priority": "2", "label": "Y3", "time": "2024-01-23T11:00:00+05:00"}
        ],
    )

    def publish(semester="Spring 2024", *, with_priority=True, with_forecast=True):
        programs = {"SCAI": ["Computer Science", *(f"Program {i}" for i in range(8))]}
        rules: CourseRules = {
            "permission": False,
            "rawTiers": ["Listed", "", "", ""],
            "tiers": [
                [],
                [
                    {
                        "year": 3,
                        "school": "SCAI",
                        "major": "Computer Science",
                        "undeclared": False,
                    },
                    {"year": 3, "school": "SCAI", "major": None, "undeclared": True},
                ],
                [],
                [],
            ],
        }
        slug = semester_to_slug(semester)
        priorities = priority_directory(tmp_path, slug) / "latest.json"
        if with_priority:
            priorities.parent.mkdir(parents=True, exist_ok=True)
            priorities.write_text(
                json.dumps({"programs": programs, "courses": {"CS 101": rules}})
            )
        if with_forecast:
            path = forecast_path(tmp_path, slug)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(
                json.dumps(
                    {
                        "schemaVersion": 1,
                        "semester": semester,
                        "builtAt": "2024-01-16T15:00:00+05:00",
                        "model": "fixture",
                        "slots": SLOTS,
                        "thresholds": {
                            "1": [0.15, None],
                            "2": [0.2, 0.7],
                            "3": [0.2, 0.7],
                            "fillsBy": 0.5,
                        },
                        "programs": {"SOE": ["Robotics"]},
                        "courses": {
                            "CS 101": {
                                "permission": False,
                                "changed": False,
                                "tiersDigest": tiers_digest(rules),
                                "p1": [0, 0, 0, 320],
                                "p2": [0, 0, 0, 100],
                                "sections": {
                                    "10L": {
                                        "p": [0.2, 0.5, 0.6, 0.7, 0.8, 0.8, 0.9, 0.9],
                                        "reasons": [
                                            {
                                                "code": "history",
                                                "term": "Spring 2023",
                                                "match": "instructor",
                                                "prof": "Rybakova",
                                                "fullBy": "P1 Y2",
                                            },
                                            {"code": "seats", "cap": 40, "prevCap": 50},
                                        ],
                                    }
                                },
                            }
                        },
                    }
                )
            )
        return priorities

    return publish


@pytest.fixture
def publish_live_subscription_forecast(tmp_path):
    import json

    from seatwatch.forecast.read import live_forecast_path

    def publish():
        path = live_forecast_path(tmp_path, "spring-2024")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps(
                {
                    "schemaVersion": 1,
                    "semester": "Spring 2024",
                    "forecastBuiltAt": "2024-01-16T15:00:00+05:00",
                    "asOf": {
                        "slot": "P2 Y4+",
                        "snapshotAt": "2024-01-16T16:30:00+05:00",
                    },
                    "courses": {
                        "CS 101": {
                            "10L": {
                                "fill": 0.625,
                                "sibFull": 0,
                                "siblings": 1,
                                "p": {"P2 Y3": 0.1},
                            }
                        }
                    },
                }
            )
        )
        return path

    return publish


@pytest.fixture
def build_summary_fixture(tmp_path):
    """Publish summary payloads from a temporary semester with real folded history."""
    from seatwatch.data.database_manager import DatabaseManager
    from seatwatch.website.config import get_milestones
    from seatwatch.website.data import get_semester_data
    from seatwatch.website.static_manifest import build_frontend_payloads_v3

    def build(*, first_history_index=0, last_history_index=None, archived=False):
        semester = "Spring 2027"
        database = DatabaseManager(
            db_path=str(tmp_path / "summary.db"), semester=semester
        )
        observations = [
            ("07:55", 8, 4, 2, "Prof"),
            ("09:03", 10, 4, 2, "Prof"),
            ("09:20", 10, 5, 2, "Prof"),
            ("10:00", 8, 5, 2, "Prof"),
            ("10:20", 10, 5, 2, "Prof"),
            ("11:07", 10, 7, 2, "Prof"),
            ("11:15", 10, 7, 3, "Prof"),
            ("12:30", 10, 7, 3, "Another Prof"),
        ]
        for time, lecture, lab, seminar, instructor in observations[
            first_history_index:last_history_index
        ]:
            math = Course(
                "MATH 101",
                "MATH",
                {
                    "1L": Section("1L", "L", lecture, 10, lecture / 10, instructor),
                    "2L": Section("2L", "L", 12, 10, 1.2, ""),
                    "1B": Section("1B", "B", lab, 8, lab / 8, ""),
                },
                0.0,
                "Math",
            )
            philosophy = Course(
                "PHIL 101",
                "PHIL",
                {
                    "1S": Section("1S", "S", seminar, 10, seminar / 10, ""),
                },
                0.0,
                "Philosophy",
            )
            database.store_enrollment_snapshot(
                EnrollmentSnapshot(
                    f"2026-12-22 {time}:00",
                    semester,
                    (lecture + lab + seminar + 12) / 38,
                    {course.course_code: course for course in (math, philosophy)},
                )
            )
        return build_frontend_payloads_v3(
            data=get_semester_data(
                semester, database=database, archive_window=archived
            ),
            milestones=get_milestones(semester),
            semester=semester,
        )[0]

    return build


@pytest.fixture
def registrar_email():
    """Load a trimmed registrar email from ``tests/fixtures/announcements``.

    Fixture format: ``Subject:`` and ``Received:`` lines, a blank line, the body.
    Returns ``(subject, body, received_at)``.
    """
    import datetime as dt
    from pathlib import Path

    folder = Path(__file__).parent / "fixtures" / "announcements"

    def load(message_id: str) -> tuple[str, str, dt.datetime]:
        text = (folder / f"{message_id}.txt").read_text()
        head, _, body = text.partition("\n\n")
        fields = dict(line.split(": ", 1) for line in head.splitlines())
        return fields["Subject"], body, dt.datetime.fromisoformat(fields["Received"])

    return load
