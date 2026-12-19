"""One-off v2 -> v3 migration: allow capacity 0 in the two section state tables.

Delete this module and `seatwatch db migrate` once production is migrated.
"""

from __future__ import annotations

import os
import sqlite3
from contextlib import closing
from pathlib import Path

from .checkpointed_state import CHECKPOINTED_SCHEMA_VERSION

FROM_VERSION = 2
TABLES = ("section_latest_state", "section_checkpoint_state")
OLD_CHECK = "CHECK(capacity_count > 0)"
NEW_CHECK = "CHECK(capacity_count >= 0)"


class MigrationError(RuntimeError):
    """The database or its backup isn't ready for the migration."""


def _version(connection: sqlite3.Connection) -> int:
    return int(connection.execute("PRAGMA user_version").fetchone()[0])


def _fingerprint(connection: sqlite3.Connection) -> tuple:
    snap = connection.execute(
        """
        SELECT COUNT(*), MAX(sequence_no),
               (SELECT last_seen_at FROM state_snapshot
                ORDER BY sequence_no DESC LIMIT 1)
        FROM state_snapshot
        """
    ).fetchone()
    latest = connection.execute(
        """
        SELECT COUNT(*), COALESCE(SUM(enrollment_count), 0),
               COALESCE(SUM(capacity_count), 0)
        FROM section_latest_state
        """
    ).fetchone()
    has_log = connection.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'reporting_log'"
    ).fetchone()
    log_state = (
        connection.execute("SELECT COUNT(*), MAX(id) FROM reporting_log").fetchone()
        if has_log
        else None
    )
    return (snap, latest, log_state)


def check_backup(
    database: Path,
    backup: Path,
    *,
    live_connection: sqlite3.Connection | None = None,
) -> None:
    """Refuse unless the backup is a readable copy of the database as it is now."""
    if not backup.is_file():
        raise MigrationError(f"backup {backup} doesn't exist")
    if backup.resolve() == database.resolve() or os.path.samefile(database, backup):
        raise MigrationError("the backup must be a separate file")
    with closing(sqlite3.connect(f"file:{backup}?mode=ro", uri=True)) as copy:
        if copy.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise MigrationError(f"backup {backup} fails the SQLite quick check")
        if _version(copy) != FROM_VERSION:
            raise MigrationError(f"backup {backup} isn't a v{FROM_VERSION} database")
        backed_up = _fingerprint(copy)
    if live_connection is not None:
        current = _fingerprint(live_connection)
    else:
        with closing(sqlite3.connect(f"file:{database}?mode=ro", uri=True)) as live:
            current = _fingerprint(live)
    if backed_up != current:
        raise MigrationError(
            f"backup {backup} doesn't match {database}; make a new backup"
        )


def migrate(database: Path, backup: Path) -> str:
    """Rebuild both section state tables with the v3 check in one transaction.

    Returns "migrated", or "already_migrated" when the database is at v3.
    """
    if not database.is_file():
        raise MigrationError(f"{database} doesn't exist")
    with closing(sqlite3.connect(f"file:{database}?mode=ro", uri=True)) as live:
        version = _version(live)
    if version == CHECKPOINTED_SCHEMA_VERSION:
        return "already_migrated"
    if version != FROM_VERSION:
        raise MigrationError(f"{database} has unsupported schema version {version}")
    check_backup(database, backup)

    # Autocommit mode: the explicit BEGIN below is the only transaction.
    with closing(sqlite3.connect(database, isolation_level=None)) as connection:
        connection.execute("PRAGMA busy_timeout = 5000")
        # SQLite's table rebuild procedure: foreign keys off outside the transaction.
        connection.execute("PRAGMA foreign_keys = OFF")
        connection.execute("BEGIN IMMEDIATE")
        try:
            if _version(connection) != FROM_VERSION:
                raise MigrationError(f"{database} changed during the migration")
            check_backup(database, backup, live_connection=connection)
            for table in TABLES:
                (sql,) = connection.execute(
                    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?",
                    (table,),
                ).fetchone()
                if sql.count(OLD_CHECK) != 1:
                    raise MigrationError(f"{table} has an unexpected definition")
                staged = f"{table}_v3"
                definition = sql.replace(OLD_CHECK, NEW_CHECK).replace(table, staged, 1)
                connection.execute(definition)
                connection.execute(f"INSERT INTO {staged} SELECT * FROM {table}")
                connection.execute(f"DROP TABLE {table}")
                connection.execute(f"ALTER TABLE {staged} RENAME TO {table}")
            if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
                raise MigrationError(f"{database} fails the foreign key check")
            connection.execute(f"PRAGMA user_version = {CHECKPOINTED_SCHEMA_VERSION}")
            connection.execute("COMMIT")
        except BaseException:
            connection.execute("ROLLBACK")
            raise
        connection.execute("PRAGMA foreign_keys = ON")
        if connection.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise MigrationError(f"{database} fails the integrity check")
    return "migrated"
