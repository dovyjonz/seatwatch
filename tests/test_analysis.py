"""Tests for DuckDB cross-semester analysis.

DuckDB's ``sqlite`` extension is downloaded on first use, so it may be missing
offline. Most tests replace only the attach step with a copy of the SQLite
tables into DuckDB schemas, which exercises every view and saved query. The
extension test skips cleanly when it cannot be loaded.
"""

import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Any

import duckdb
import pytest

from seatwatch import analysis
from seatwatch.config import Settings
from seatwatch.data.checkpointed_state import CheckpointedStateStore
from seatwatch.models import Course, EnrollmentSnapshot, Section

pytestmark = pytest.mark.integration

_TYPES = {"INTEGER": "BIGINT", "TEXT": "VARCHAR", "REAL": "DOUBLE", "BLOB": "BLOB"}


def _copy_attach(connection: Any, alias: str, path: Path) -> None:
    """Stand-in for ATTACH ... (TYPE sqlite): copy tables into a schema."""
    connection.execute(f"CREATE SCHEMA {alias}")
    with closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True)) as source:
        for table in analysis.UNION_TABLES:
            info = source.execute(f"PRAGMA table_info({table})").fetchall()
            columns = ", ".join(
                f"{row[1]} {_TYPES.get(row[2].upper(), 'VARCHAR')}" for row in info
            )
            connection.execute(f"CREATE TABLE {alias}.{table} ({columns})")
            rows = source.execute(f"SELECT * FROM {table}").fetchall()
            if rows:
                marks = ",".join("?" * len(info))
                connection.executemany(
                    f"INSERT INTO {alias}.{table} VALUES ({marks})", rows
                )


@pytest.fixture
def copy_attach(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(analysis, "_load_sqlite_extension", lambda connection: None)
    monkeypatch.setattr(analysis, "_attach_database", _copy_attach)


def _snapshot(
    semester: str,
    timestamp: str,
    sections: dict[str, tuple[int, int]],
    course: str = "CSCI 101",
    department: str = "CSCI",
) -> EnrollmentSnapshot:
    built = {
        code: Section(
            section_id=code,
            section_type="L",
            enrollment=enrolled,
            capacity=capacity,
            fill=enrolled / capacity,
            instructor="Ada",
        )
        for code, (enrolled, capacity) in sections.items()
    }
    total_enrolled = sum(e for e, _ in sections.values())
    total_capacity = sum(c for _, c in sections.values())
    return EnrollmentSnapshot(
        timestamp=timestamp,
        semester=semester,
        overall_fill=total_enrolled / total_capacity,
        courses={
            course: Course(
                course_code=course,
                department=department,
                course_title="Intro",
                sections=built,
                average_fill=total_enrolled / total_capacity,
            )
        },
    )


@pytest.fixture
def config(tmp_path: Path, make_settings) -> Settings:
    data = tmp_path / "data"
    data.mkdir()

    fall25 = CheckpointedStateStore(data / "enrollment_fall_2025.db")
    for stamp, sections in [
        ("2025-08-01 08:00:00", {"1L": (0, 20)}),
        ("2025-08-06 10:00:00", {"1L": (5, 20)}),
        ("2025-08-07 10:00:00", {"1L": (12, 20)}),
    ]:
        fall25.write_snapshot(_snapshot("Fall 2025", stamp, sections))

    fall26 = CheckpointedStateStore(data / "enrollment_fall_2026.db")
    for stamp, sections in [
        ("2026-08-01 08:00:00", {"1L": (0, 20)}),
        ("2026-08-05 08:59:00", {"1L": (0, 20)}),
        ("2026-08-05 09:30:00", {"1L": (10, 20)}),
        ("2026-08-05 15:00:00", {"1L": (16, 30)}),
        ("2026-08-06 12:00:00", {"1L": (20, 30), "2L": (1, 10)}),
        ("2026-08-30 12:00:00", {"1L": (30, 30)}),
    ]:
        fall26.write_snapshot(_snapshot("Fall 2026", stamp, sections))

    return make_settings(
        timezone="Asia/Almaty",
        directories={"data_storage": str(data)},
        semesters={
            "Fall 2025": {},
            "Spring 2027": {},
            "Fall 2026": {
                "deadlines": [("2026-08-28T17:30:00", "Close")],
                "priorities": {
                    "1": [("2026-08-05T09:00:00", "Y4+")],
                    "2": [("2026-08-13T09:00:00", "ALL")],
                },
            },
        },
    )


def test_configured_databases_skips_semesters_without_a_file(
    config: Settings,
) -> None:
    assert list(analysis.configured_databases(config)) == ["Fall 2025", "Fall 2026"]


def test_union_views_span_semesters(config: Settings, copy_attach: None) -> None:
    connection = analysis.open_analysis(analysis.configured_databases(config), config)
    rows = connection.execute(
        "SELECT semester, count(*) FROM snapshots GROUP BY semester ORDER BY 1"
    ).fetchall()
    assert rows == [("Fall 2025", 3), ("Fall 2026", 5)]
    last = connection.execute(
        "SELECT enrollment_count FROM section_history WHERE semester = 'Fall 2026' "
        "AND section_code = '2L' ORDER BY sequence_no"
    ).fetchall()
    assert last == [(1,)]
    connection.close()


def test_saved_query_results(config: Settings, copy_attach: None) -> None:
    connection = analysis.open_analysis(analysis.configured_databases(config), config)

    columns, rows = analysis.run_query(connection, "fill_speed_after_gates")
    gate = dict(zip(columns, rows[0], strict=True))
    assert gate["label"] == "Y4+"
    assert gate["fill_at_gate"] == 0.0
    assert gate["fill_plus_1h"] == 0.5
    assert gate["fill_plus_6h"] == pytest.approx(0.5333, abs=1e-4)
    assert gate["seats_taken_24h"] == 16

    columns, rows = analysis.run_query(connection, "capacity_changes_mid_registration")
    changes = [dict(zip(columns, row, strict=True)) for row in rows]
    assert [c["change"] for c in changes] == ["capacity_changed", "section_added"]
    assert changes[0]["capacity_delta"] == 10
    assert changes[0]["gate_in_force"] == "Y4+"

    columns, rows = analysis.run_query(connection, "year_over_year_courses")
    yoy = dict(zip(columns, rows[0], strict=True))
    assert (yoy["term"], yoy["year"], yoy["course_code"]) == ("Fall", 2026, "CSCI 101")
    assert yoy["prev_final_enrolled"] == 12
    assert yoy["final_enrolled"] == 30

    columns, rows = analysis.run_query(connection, "fill_curves_by_department")
    assert {row[0] for row in rows} == {"Fall 2025", "Fall 2026"}
    connection.close()


def test_non_v2_database_is_rejected(tmp_path: Path, config: Settings) -> None:
    legacy = tmp_path / "legacy.db"
    with closing(sqlite3.connect(legacy)) as connection:
        connection.execute("CREATE TABLE snapshots (id INTEGER)")
    with pytest.raises(analysis.AnalysisError, match="not a v2"):
        analysis.open_analysis({"Old": legacy}, config)


def test_real_sqlite_extension_attaches_read_only(
    config: Settings, tmp_path: Path
) -> None:
    probe = duckdb.connect()
    try:
        analysis._load_sqlite_extension(probe)
    except analysis.ExtensionUnavailableError as error:
        pytest.skip(str(error))
    finally:
        probe.close()
    databases = analysis.configured_databases(config)
    connection = analysis.open_analysis(databases, config)
    assert connection.execute("SELECT count(*) FROM snapshots").fetchone() == (8,)
    with pytest.raises(duckdb.Error):
        connection.execute("DELETE FROM sem_0.state_snapshot")
    connection.close()


def test_cli_handlers_print_table_and_write_csv(
    config: Settings,
    copy_attach: None,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    import argparse
    import asyncio

    from seatwatch import main

    monkeypatch.setattr(analysis, "get_settings", lambda: config)
    ask = argparse.Namespace(name=None, csv=None)
    assert asyncio.run(main.handle_analyze_command(ask)) == 0
    assert "year_over_year_courses" in capsys.readouterr().out

    ask = argparse.Namespace(name="year_over_year_courses", csv=None)
    assert asyncio.run(main.handle_analyze_command(ask)) == 0
    assert "CSCI 101" in capsys.readouterr().out

    csv_path = tmp_path / "out" / "yoy.csv"
    ask = argparse.Namespace(name="year_over_year_courses", csv=csv_path)
    assert asyncio.run(main.handle_analyze_command(ask)) == 0
    assert csv_path.read_text().splitlines()[0].startswith("term,year,course_code")

    ask = argparse.Namespace(name="missing", csv=None)
    assert asyncio.run(main.handle_analyze_command(ask)) == 1


def test_missing_extension_is_reported(
    config: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(connection: Any) -> None:
        raise analysis.ExtensionUnavailableError("offline")

    monkeypatch.setattr(analysis, "_load_sqlite_extension", fail)
    with pytest.raises(analysis.ExtensionUnavailableError):
        analysis.open_analysis(analysis.configured_databases(config), config)


EXPECTED_COLUMNS = {
    "gate_of_death": "semester course_code section_code first_full_at gate_label "
    "minutes_after_gate prev_gap_seconds ever_reopened",
    "cohort_starvation": "semester priority label gate_at department total_courses "
    "full_courses pct_courses_full total_seats filled_seats pct_seats_full",
    "department_responsiveness": "semester department courses_hitting_full "
    "courses_with_cap_bump_or_add median_hours_to_intervention total_seats_added "
    "max_overcap_seats pre_gate_enrolled_seats",
    "add_drop_liquidity": "semester course_code section_code window_phase "
    "visible_reopen_count median_open_minutes median_poll_gap_minutes",
    "professor_demand": "semester course_code instructor sections_count "
    "median_minutes_to_80pct course_median_minutes_to_80pct tba_to_named_count "
    "swap_count delta_enrolled_60m_after_change active_gate_label",
    "course_cadence_and_anomalies": "course_code semesters_offered terms_list "
    "cadence_class ghost_section_count pre_gate_edit_events pre_drop_48h_net_delta",
}


class TestRegistrationQueries:
    """One semester with deadlines, one without, and a course with two types.

    CS 101 needs a lecture (1L, 2L) and a recitation (1R); PHIL 1 has one section.
    Multi-day rows are already one section each when they reach SQLite.
    """

    @pytest.fixture
    def connection(self, tmp_path, make_settings, copy_attach):
        data = tmp_path / "terms"
        data.mkdir()
        # (enrolled, capacity, instructor) per section; None is not listed.
        timeline: dict[str, list[tuple[str, dict[str, Any]]]] = {
            "Fall 2026": [
                ("08-01 08:00", {"1L": (0, 10, "TBA"), "1R": (0, 4, "Bo")}),
                ("08-04 08:00", {"1L": (1, 10, "TBA"), "1R": (1, 5, "Bo")}),
                ("08-05 09:10", {"1L": (4, 10, "TBA"), "1R": (5, 5, "Bo")}),
                ("08-05 09:20", {"1L": (4, 10, "Ann"), "1R": (4, 5, "Bo")}),
                ("08-05 09:50", {"1L": (8, 10, "Ann"), "1R": (6, 5, "Bo")}),
                (
                    "08-05 11:10",
                    {"1L": (8, 10, "Ann"), "1R": (6, 8, "Bo"), "2L": (0, 10, "Cy")},
                ),
                ("08-06 12:00", {"1L": (8, 10, "Dee"), "1R": (8, 8, "Bo")}),
                ("08-25 12:00", {"1L": (9, 10, "Dee"), "1R": (8, 8, "Bo")}),
                ("08-27 12:00", {"1L": (9, 10, "Dee"), "1R": (7, 8, "Bo")}),
                ("09-05 12:00", {"1L": (9, 10, "Dee"), "1R": (8, 8, "Bo")}),
            ],
            "Fall 2025": [
                ("08-01 08:00", {"1S": (0, 2, "Eve")}),
                ("08-06 09:05", {"1S": (2, 2, "Eve")}),
                ("08-06 09:35", {"1S": (1, 2, "Eve")}),
                ("08-06 09:45", {"1S": (2, 2, "Eve")}),
            ],
        }
        for semester, states in timeline.items():
            year = semester[-4:]
            code = "CS 101" if year == "2026" else "PHIL 1"
            store = CheckpointedStateStore(
                data / f"enrollment_{analysis.semester_file_stem(semester)}.db"
            )
            for stamp, sections in states:
                built = {
                    name: Section(name, name[-1], enrolled, cap, enrolled / cap, who)
                    for name, (enrolled, cap, who) in sections.items()
                }
                courses = {code: Course(code, code.split()[0], built, 0.5, "Title")}
                if year == "2026":
                    # Over capacity, but only before registration opens.
                    taken = 4 if stamp < "08-05" else 0
                    phil = {"1S": Section("1S", "S", taken, 3, taken / 3, "Eve")}
                    courses["PHIL 1"] = Course("PHIL 1", "PHIL", phil, 0.0, "Title")
                else:
                    chem = {"1S": Section("1S", "S", 0, 5, 0.0, "Flo")}
                    courses["CHEM 1"] = Course("CHEM 1", "CHEM", chem, 0.0, "Title")
                store.write_snapshot(
                    EnrollmentSnapshot(f"{year}-{stamp}:00", semester, 0.5, courses)
                )
        settings = make_settings(
            timezone="Asia/Almaty",
            directories={"data_storage": str(data)},
            semesters={
                "Fall 2026": {
                    "deadlines": [
                        ("2026-08-26T12:00:00", "Drop"),
                        ("2026-08-28T17:30:00", "Close"),
                    ],
                    "priorities": {
                        "1": [
                            ("2026-08-05T09:00:00", "Y4+"),
                            ("2026-08-05T11:00:00", "Y3"),
                        ]
                    },
                },
                "Fall 2025": {"priorities": {"1": [("2025-08-06T09:00:00", "Y4+")]}},
            },
        )
        connection = analysis.open_analysis(
            analysis.configured_databases(settings), settings
        )
        yield connection
        connection.close()

    @pytest.fixture
    def run(self, connection):
        def query(name: str) -> list[tuple[Any, ...]]:
            columns, rows = analysis.run_query(connection, name)
            assert columns == EXPECTED_COLUMNS[name].split()
            return rows

        return query

    def test_ten_queries_are_listed(self) -> None:
        assert len(analysis.available_queries()) == 10
        assert set(EXPECTED_COLUMNS) < set(analysis.available_queries())

    def test_course_seats_come_from_one_section_type(self, connection) -> None:
        # 09:10: lecture 4/10, recitation 5/5. Not the lecture's 4 over 5 places.
        row = connection.execute(
            "SELECT enrolled, capacity, students, is_full FROM course_state "
            "WHERE course_code = 'CS 101' AND from_at = '2026-08-05 09:10:00'"
        ).fetchone()
        assert row == (5, 5, 5, True)

    def test_gate_of_death(self, run) -> None:
        assert [(*row[:3], str(row[3]), *row[4:]) for row in run("gate_of_death")] == [
            (
                *("Fall 2025", "PHIL 1", "1S", "2025-08-06 09:05:00", "P1 Y4+"),
                *(5.0, 5 * 86400 + 65 * 60, True),
            ),
            (
                *("Fall 2026", "CS 101", "1R", "2026-08-05 09:10:00", "P1 Y4+"),
                *(10.0, 86400 + 70 * 60, True),
            ),
        ]

    def test_cohort_starvation(self, run) -> None:
        rows = [(*row[:3], *row[4:]) for row in run("cohort_starvation")]
        # A course's seats are its scarcest type: at 11:00 the 5 recitation places.
        assert rows == [
            ("Fall 2025", 1, "Y4+", "CHEM", 1, 0, 0.0, 5, 0, 0.0),
            ("Fall 2025", 1, "Y4+", "PHIL", 1, 0, 0.0, 2, 0, 0.0),
            ("Fall 2026", 1, "Y4+", "CS", 1, 0, 0.0, 5, 1, 20.0),
            ("Fall 2026", 1, "Y4+", "PHIL", 1, 1, 100.0, 3, 4, 133.3),
            ("Fall 2026", 1, "Y3", "CS", 1, 1, 100.0, 5, 6, 120.0),
            ("Fall 2026", 1, "Y3", "PHIL", 1, 0, 0.0, 3, 0, 0.0),
        ]

    def test_department_responsiveness(self, run) -> None:
        # CS fills at 09:10 (recitations); at 11:10 it adds 3 places and a lecture.
        assert run("department_responsiveness") == [
            ("Fall 2025", "CHEM", 0, 0, None, 0, 0, 0),
            ("Fall 2025", "PHIL", 1, 0, None, 0, 0, 0),
            ("Fall 2026", "CS", 1, 1, 2.0, 13, 1, 1),
            ("Fall 2026", "PHIL", 0, 0, None, 0, 0, 4),
        ]

    def test_add_drop_liquidity(self, run) -> None:
        # 1R reopens at 09:20 (30 min) and 11:10 (1490 min), then after Drop until Close.
        assert run("add_drop_liquidity") == [
            ("Fall 2025", "PHIL 1", "1S", "no_deadline", 1, 10.0, 30.0),
            ("Fall 2026", "CS 101", "1R", "pre_drop", 2, 760.0, 45.0),
            ("Fall 2026", "CS 101", "1R", "drop_to_close", 1, None, 2880.0),
            ("Fall 2026", "PHIL 1", "1S", "pre_drop", 1, None, 1510.0),
        ]

    def test_professor_demand(self, run) -> None:
        rows = [row for row in run("professor_demand") if row[1] == "CS 101"]
        # 1L reaches 80% under Ann at 09:50, 1R under Bo at 09:10.
        assert [row[2:] for row in rows] == [
            ("Ann", 1, 50.0, 30.0, 1, 0, 4, "P1 Y4+"),
            ("Bo", 1, 10.0, 30.0, 0, 0, None, None),
            ("Cy", 1, None, 30.0, 0, 0, None, None),
            ("Dee", 1, None, 30.0, 0, 1, 0, "P1 Y3"),
        ]

    def test_course_cadence_and_anomalies(self, run) -> None:
        # Ghosts: lecture 2L and the empty 2026 PHIL section. The one pre-gate edit
        # is the recitation's capacity; enrollment alone does not count.
        assert run("course_cadence_and_anomalies") == [
            ("CHEM 1", 1, "Fall 2025", "once", 1, 0, None),
            ("CS 101", 1, "Fall 2026", "once", 1, 1, 1),
            ("PHIL 1", 2, "Fall 2025, Fall 2026", "fall_only", 1, 0, 0),
        ]
