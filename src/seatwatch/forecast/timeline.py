"""Read section changes and merge the pre-database registrar observations."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from importlib import import_module
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from pathlib import Path

    DataFrame = Any


def timeline(database: Path) -> DataFrame:
    pd = import_module("pandas")

    # Forecast inputs are frozen local copies. Open without creating WAL sidecars.
    with closing(
        sqlite3.connect(f"{database.resolve().as_uri()}?mode=ro&immutable=1", uri=True)
    ) as connection:
        if connection.execute("PRAGMA user_version").fetchone()[0] != 2:
            raise ValueError(f"{database}: expected an enrollment v2 database")
        rows = pd.read_sql_query(
            """
            WITH first AS (
                SELECT checkpoint_id, sequence_no, observed_at
                FROM state_checkpoint JOIN state_snapshot USING (snapshot_id)
                ORDER BY sequence_no LIMIT 1
            ), changes AS (
                SELECT section_id, observed_at, sequence_no, section_type AS typ,
                       enrollment_count AS enr, capacity_count AS cap, instructor,
                       0 AS removed
                FROM first JOIN section_checkpoint_state USING (checkpoint_id)
                UNION ALL
                SELECT section_id, observed_at, sequence_no, new_section_type,
                       new_enrollment_count, new_capacity_count, new_instructor,
                       event_kind = 'REMOVE'
                FROM section_change_event JOIN state_snapshot USING (snapshot_id)
                WHERE sequence_no > (SELECT sequence_no FROM first)
            )
            SELECT changes.*, course_code AS course, section_code AS sec
            FROM changes JOIN section_catalog USING (section_id)
            JOIN course_catalog USING (course_id)
            ORDER BY section_id, sequence_no
            """,
            connection,
        )
    if rows.empty:
        raise ValueError(f"{database}: no section history")
    fields = ["typ", "enr", "cap", "instructor"]
    rows[fields] = rows.groupby("section_id")[fields].ffill()
    rows["removed"] = rows["removed"].astype(bool)
    rows["t"] = pd.to_datetime(rows["observed_at"], format="mixed")
    return rows


def merge_xls(rows: DataFrame, index_path: Path) -> DataFrame:
    pd = import_module("pandas")
    import xlrd

    index = pd.read_csv(index_path, parse_dates=["ts"])
    frames = []
    for ts, file in index.loc[index.ts < rows.t.min(), ["ts", "file"]].itertuples(
        index=False, name=None
    ):
        sheet = xlrd.open_workbook(
            str(index_path.parent / file), ignore_workbook_corruption=True
        ).sheet_by_index(0)
        raw = pd.DataFrame(
            [sheet.row_values(row) for row in range(3, sheet.nrows)],
            columns=sheet.row_values(2),
        )
        sections = (
            raw.groupby(["Course Abbr", "S/T"], as_index=False)
            .agg(
                enr=("Enr", "first"),
                cap=("Cap", "first"),
                instructor=("Faculty", "first"),
            )
            .rename(columns={"Course Abbr": "course", "S/T": "sec"})
        )
        for col in ("course", "sec"):
            sections[col] = sections[col].str.split().str.join(" ")
        for col in ("enr", "cap"):
            sections[col] = (
                pd.to_numeric(sections[col], errors="coerce").fillna(0).astype(int)
            )
        frames.append(sections.assign(t=ts, removed=False))
    if not frames:
        return rows

    # The research only admitted XLS rows with a matching SQLite section identity.
    identities = rows.groupby(["course", "sec"], as_index=False)[
        ["typ", "section_id"]
    ].first()
    backfill = pd.concat(frames, ignore_index=True).merge(
        identities, on=["course", "sec"]
    )
    return pd.concat([backfill, rows], ignore_index=True)
