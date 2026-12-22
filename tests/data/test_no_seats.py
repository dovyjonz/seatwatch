"""Courses the registrar lists without seats (capacity 0)."""

import shutil
import sqlite3
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from seatwatch.availability import calculate_availability, is_full, seat_fill
from seatwatch.data.checkpointed_state import CHECKPOINTED_SCHEMA_VERSION
from seatwatch.data.database_manager import DatabaseManager
from seatwatch.data.excel_reader import ExcelReader
from seatwatch.data.migrate_v3 import MigrationError, migrate
from seatwatch.data.snapshot_comparator import SnapshotComparator
from seatwatch.data.snapshot_processor import SnapshotProcessor
from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.reporting.channel_post import render_channel_post
from seatwatch.reporting.report_formatter import ReportFormatter
from seatwatch.website.aggregates import _Seats
from seatwatch.website.data import _SectionRunState


def _sheet(caps: list[object]) -> MagicMock:
    headers = ["Course Abbr", "S/T", "Enr", "Cap", "Level"]
    cells = {(0, 0): "Spring 2027", (1, 0): "12/16/2026 08:18:00 PM"}
    cells.update({(2, col): name for col, name in enumerate(headers)})
    for row, cap in enumerate(caps, start=3):
        cells.update({(row, 0): f"KOR {row}01", (row, 1): "1L", (row, 2): 0})
        cells.update({(row, 3): cap, (row, 4): "UG"})
    sheet = MagicMock(nrows=3 + len(caps), ncols=len(headers))
    sheet.cell_value.side_effect = lambda row, col: cells.get((row, col), "")
    return sheet


def test_reader_keeps_zero_and_marks_blank_or_unreadable_capacity_unknown():
    workbook = MagicMock()
    workbook.sheet_by_index.return_value = _sheet([0, "", "n/a", 24])
    with patch("seatwatch.data.excel_reader.xlrd.open_workbook", return_value=workbook):
        _, _, rows = ExcelReader().read_excel_data("x.xls")

    assert [row["Cap"] for row in rows] == [0, None, None, 24]
    assert [row["Fill"] for row in rows] == [0.0, 0.0, 0.0, 0.0]


def _row(code: str, section: str, enrolled: int, cap: object, faculty: str = ""):
    return {
        "Course Abbr": code,
        "S/T": section,
        "Enr": enrolled,
        "Cap": cap,
        "Fill": enrolled / cap if isinstance(cap, int) and cap > 0 else 0.0,
        "Level": "UG",
        "Faculty": faculty,
    }


def test_processor_keeps_capacity_zero_and_drops_unknown_or_negative():
    rows = [
        _row("KOR 101", "1L", 0, 0),
        _row("CSCI 111", "1L", 3, 0, "Aliya Nurova"),
        _row("CSCI 151", "1L", 20, 40),
        _row("CSCI 151", "2L", 0, 0),
        _row("PLS 341", "1L", 0, None),
        _row("PLS 342", "1L", 0, -1),
    ]
    snapshot = SnapshotProcessor().process_data(rows, "Spring 2027", "2026-12-16 20:18")

    assert sorted(snapshot.courses) == ["CSCI 111", "CSCI 151", "KOR 101"]
    assert snapshot.courses["KOR 101"].sections["1L"].capacity == 0
    # Seat totals and fill shares leave out sections without seats.
    assert snapshot.overall_fill == 0.5
    assert snapshot.courses["CSCI 151"].average_fill == 0.5
    assert not snapshot.courses["CSCI 111"].is_filled


def test_availability_ignores_zero_sections_unless_every_section_has_none():
    none = {"1L": {"type": "L", "currentEnrollment": 3, "currentCapacity": 0}}
    assert calculate_availability(none)["status"] == "no-seats"
    assert calculate_availability(none)["limitingTypes"] == []

    mixed = {
        **none,
        "2L": {"type": "L", "currentEnrollment": 10, "currentCapacity": 10},
        "1S": {"type": "S", "currentEnrollment": 0, "currentCapacity": 0},
    }
    result = calculate_availability(mixed)
    assert result["status"] == "full"
    assert [item["type"] for item in result["types"]] == ["Lecture"]

    assert not is_full(0, 0)
    assert not is_full(3, 0)
    assert seat_fill(3, 0) == 0.0
    no_seats = _SectionRunState(3, 0, "L", "MATH")
    assert _Seats.course([no_seats]) == _Seats(sections=1)


def _snapshot(capacity: int, *, enrollment: int = 0) -> EnrollmentSnapshot:
    section = Section("1L", "L", enrollment, capacity, seat_fill(enrollment, capacity))
    course = Course("KOR 101", "KOR", {"1L": section})
    return EnrollmentSnapshot(
        "2026-12-16 20:18:00", "Spring 2027", 0.0, {"KOR 101": course}
    )


def _report(current: EnrollmentSnapshot, previous: EnrollmentSnapshot) -> str:
    comparison = SnapshotComparator().compare_snapshots(current, previous)
    formatter = ReportFormatter()
    assert formatter.has_reportable_changes(comparison)
    return render_channel_post(comparison, current).html


def test_seats_opened_and_removed_are_reportable():
    opened = _report(_snapshot(24), _snapshot(0))
    assert "<h4>Seats opened in KOR 101 1L</h4>" in opened
    assert '<td>0/24, opened</td><td align="right">24</td>' in opened

    removed = _report(_snapshot(0), _snapshot(24))
    assert '<td>0/0 (was 24 seats)</td><td align="right">No seats</td>' in removed
    assert "Full" not in removed


def test_new_course_without_seats_is_posted_with_no_seats():
    empty = EnrollmentSnapshot("2026-12-16 20:00:00", "Spring 2027", 0.0, {})
    report = _report(_snapshot(0), empty)
    assert "<h4>KOR 101 was added</h4>" in report
    assert "New, 1 section" in report
    assert "Full" not in report


def _make_v2(database: Path, tmp_path: Path) -> None:
    """Write a v2 copy of a v3 database: the same rows under the old checks."""
    source = tmp_path / "v3-source.db"
    shutil.move(database, source)
    with closing(sqlite3.connect(source)) as v3:
        schema = [
            sql
            for (sql,) in v3.execute(
                "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid"
            )
        ]
        tables = [
            name
            for (name,) in v3.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY rowid"
            )
        ]
    with closing(sqlite3.connect(database)) as v2:
        for sql in schema:
            v2.execute(sql.replace("capacity_count >= 0", "capacity_count > 0"))
        v2.execute("ATTACH ? AS v3", (str(source),))
        for table in tables:
            v2.execute(f"INSERT INTO {table} SELECT * FROM v3.{table}")
        v2.execute("PRAGMA user_version = 2")
        v2.commit()


@pytest.fixture
def v2_database(tmp_path: Path) -> Path:
    database = tmp_path / "enrollment_spring_2027.db"
    manager = DatabaseManager(db_path=str(database), semester="Spring 2027")
    for index, capacity in enumerate((20, 24, 30)):
        manager.store_enrollment_snapshot(
            replace(
                _snapshot(capacity, enrollment=index + 3),
                timestamp=f"2026-12-1{index} 10:00:00",
            )
        )
    _make_v2(database, tmp_path)
    return database


def _backup(database: Path, target: Path) -> Path:
    with (
        closing(sqlite3.connect(database)) as live,
        closing(sqlite3.connect(target)) as copy,
    ):
        live.backup(copy)
    return target


def _counts(database: Path) -> dict[str, int]:
    with closing(sqlite3.connect(database)) as connection:
        names = [
            name
            for (name,) in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            )
        ]
        return {
            name: connection.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0]
            for name in names
        }


def test_migration_rebuilds_tables_and_keeps_every_row(
    v2_database: Path, tmp_path: Path
):
    before = _counts(v2_database)
    with pytest.raises(MigrationError, match="doesn't exist"):
        migrate(v2_database, tmp_path / "missing.db")

    backup = _backup(v2_database, tmp_path / "backup.db")
    assert migrate(v2_database, backup) == "migrated"
    assert migrate(v2_database, backup) == "already_migrated"

    assert _counts(v2_database) == before
    with closing(sqlite3.connect(v2_database)) as connection:
        assert connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert connection.execute("PRAGMA user_version").fetchone()[0] == 3
        assert CHECKPOINTED_SCHEMA_VERSION == 3
    manager = DatabaseManager(db_path=str(v2_database), semester="Spring 2027")
    latest = manager.get_latest_snapshot_id()
    assert latest is not None
    snapshot = manager.get_snapshot_data(latest)
    assert snapshot is not None
    assert snapshot.courses["KOR 101"].sections["1L"].capacity == 30
    # Capacity 0 is now storable.
    manager.store_enrollment_snapshot(
        replace(_snapshot(0), timestamp="2026-12-16 20:18:00")
    )


def test_migration_refuses_a_stale_backup(v2_database: Path, tmp_path: Path):
    backup = _backup(v2_database, tmp_path / "backup.db")
    with closing(sqlite3.connect(v2_database)) as connection:
        connection.execute(
            "UPDATE state_snapshot SET last_seen_at = '2026-12-19 10:00:00' "
            "WHERE sequence_no = (SELECT MAX(sequence_no) FROM state_snapshot)"
        )
        connection.commit()

    with pytest.raises(MigrationError, match="make a new backup"):
        migrate(v2_database, backup)
    with closing(sqlite3.connect(v2_database)) as connection:
        assert connection.execute("PRAGMA user_version").fetchone()[0] == 2
