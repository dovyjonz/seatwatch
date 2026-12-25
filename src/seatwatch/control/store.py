"""SQLite store for operator control state (``data/control.db``).

The scheduler and the bot both open it, so every call uses its own short
connection in WAL mode with a busy timeout; tables stay small.
"""

import contextlib
import datetime as dt
import json
import sqlite3
from collections.abc import Generator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from ..config import Settings, get_settings

FILENAME = "control.db"
LOG_LIMIT = 200  # newest records kept per process
REQUEST_ACTIONS = ("poll", "site", "priorities")

Action = Literal["poll", "site", "priorities"]
Outcome = Literal["ok", "failed", "expired"]
Process = Literal["scheduler", "bot"]

_SCHEMA = """
CREATE TABLE IF NOT EXISTS runtime_milestones (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    label TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('manual', 'email')),
    announcement_id INTEGER REFERENCES announcements(id),
    created_at TEXT NOT NULL,
    cancelled_at TEXT
);
CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY,
    action TEXT NOT NULL CHECK (action IN ('poll', 'site', 'priorities')),
    requested_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    outcome TEXT CHECK (outcome IN ('ok', 'failed', 'expired')),
    notified INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS scheduler_status (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    updated_at TEXT NOT NULL,
    document TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS log_records (
    id INTEGER PRIMARY KEY,
    process TEXT NOT NULL CHECK (process IN ('scheduler', 'bot')),
    at TEXT NOT NULL,
    level TEXT NOT NULL,
    message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS log_records_process ON log_records (process, id);
CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY,
    message_id TEXT NOT NULL UNIQUE,
    received_at TEXT NOT NULL,
    subject TEXT NOT NULL,
    kind TEXT NOT NULL,
    effective_times TEXT NOT NULL,
    sections TEXT NOT NULL,
    excerpt TEXT NOT NULL,
    created_at TEXT NOT NULL,
    note TEXT,  -- the operator message, if any
    cancellable INTEGER NOT NULL DEFAULT 0,  -- the note offers Cancel
    note_sent INTEGER NOT NULL DEFAULT 0
);
"""


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def _iso(value: dt.datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        raise ValueError("control times must be timezone-aware")
    return value.isoformat()


def _time(value: str | None) -> dt.datetime | None:
    return None if value is None else dt.datetime.fromisoformat(value)


@dataclass(frozen=True)
class RuntimeMilestone:
    id: int
    at: dt.datetime
    label: str
    source: str
    announcement_id: int | None
    created_at: dt.datetime
    cancelled_at: dt.datetime | None

    @property
    def active(self) -> bool:
        return self.cancelled_at is None


@dataclass(frozen=True)
class Request:
    id: int
    action: str
    requested_at: dt.datetime
    started_at: dt.datetime | None
    finished_at: dt.datetime | None
    outcome: str | None
    notified: bool


@dataclass(frozen=True)
class LogRecord:
    id: int
    process: str
    at: dt.datetime
    level: str
    message: str


@dataclass(frozen=True)
class Announcement:
    id: int
    message_id: str
    received_at: dt.datetime
    subject: str
    kind: str
    effective_times: tuple[dt.datetime, ...]
    sections: tuple[tuple[str, str, str, int | None], ...]
    excerpt: str


class ControlStore:
    """Read and write ``control.db``; creates it on first open."""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(_SCHEMA)

    @classmethod
    def from_settings(cls, settings: Settings | None = None) -> "ControlStore":
        settings = settings if settings is not None else get_settings()
        return cls(Path(settings.directories.data_storage) / FILENAME)

    @contextlib.contextmanager
    def _connect(self) -> Generator[sqlite3.Connection]:
        db = sqlite3.connect(self.path, timeout=5.0)
        try:
            db.execute("PRAGMA busy_timeout=5000")
            db.row_factory = sqlite3.Row
            with db:
                yield db
        finally:
            db.close()

    @contextlib.contextmanager
    def kept_open(self) -> Generator[None]:
        """Hold one idle connection for a process that calls the store often.

        When the last connection closes, SQLite copies the WAL into the database and
        deletes it. Without this, that happens after almost every call.
        """
        db = sqlite3.connect(self.path, timeout=5.0)
        try:
            # SQLite opens the file on first use; fetchall ends the read lock.
            db.execute("SELECT count(*) FROM sqlite_master").fetchall()
            yield
        finally:
            db.close()

    # Runtime milestones

    def add_milestone(
        self,
        at: dt.datetime,
        label: str,
        source: Literal["manual", "email"],
        announcement_id: int | None = None,
    ) -> int:
        with self._connect() as db:
            cursor = db.execute(
                "INSERT INTO runtime_milestones "
                "(at, label, source, announcement_id, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (_iso(at), label, source, announcement_id, _iso(_now())),
            )
            return int(cursor.lastrowid or 0)

    def set_cancelled(self, milestone_id: int, cancelled: bool) -> bool:
        """Cancel or restore one milestone; False if it does not exist."""
        with self._connect() as db:
            cursor = db.execute(
                "UPDATE runtime_milestones SET cancelled_at = ? WHERE id = ?",
                (_iso(_now()) if cancelled else None, milestone_id),
            )
            return cursor.rowcount > 0

    def set_announcement_cancelled(self, announcement_id: int, cancelled: bool) -> int:
        """Cancel or restore every milestone of one announcement; returns the count."""
        with self._connect() as db:
            cursor = db.execute(
                "UPDATE runtime_milestones SET cancelled_at = ? "
                "WHERE announcement_id = ?",
                (_iso(_now()) if cancelled else None, announcement_id),
            )
            return cursor.rowcount

    def milestones(
        self,
        *,
        since: dt.datetime | None = None,
        announcement_id: int | None = None,
    ) -> list[RuntimeMilestone]:
        """Milestones in time order, cancelled ones included."""
        with self._connect() as db:
            if announcement_id is None:
                rows = db.execute("SELECT * FROM runtime_milestones").fetchall()
            else:
                rows = db.execute(
                    "SELECT * FROM runtime_milestones WHERE announcement_id = ?",
                    (announcement_id,),
                ).fetchall()
        found = [self._milestone(row) for row in rows]
        if since is not None:
            found = [item for item in found if item.at >= since]
        return sorted(found, key=lambda item: (item.at, item.id))

    def milestone(self, milestone_id: int) -> RuntimeMilestone | None:
        with self._connect() as db:
            row = db.execute(
                "SELECT * FROM runtime_milestones WHERE id = ?", (milestone_id,)
            ).fetchone()
        return None if row is None else self._milestone(row)

    def active_milestone_times(self) -> tuple[dt.datetime, ...]:
        with self._connect() as db:
            rows = db.execute(
                "SELECT at FROM runtime_milestones WHERE cancelled_at IS NULL"
            ).fetchall()
        return tuple(sorted({dt.datetime.fromisoformat(row["at"]) for row in rows}))

    @staticmethod
    def _milestone(row: sqlite3.Row) -> RuntimeMilestone:
        return RuntimeMilestone(
            id=row["id"],
            at=dt.datetime.fromisoformat(row["at"]),
            label=row["label"],
            source=row["source"],
            announcement_id=row["announcement_id"],
            created_at=dt.datetime.fromisoformat(row["created_at"]),
            cancelled_at=_time(row["cancelled_at"]),
        )

    # Scheduler requests

    def add_request(self, action: Action, at: dt.datetime | None = None) -> int:
        if action not in REQUEST_ACTIONS:
            raise ValueError(f"unknown request action {action!r}")
        with self._connect() as db:
            cursor = db.execute(
                "INSERT INTO requests (action, requested_at) VALUES (?, ?)",
                (action, _iso(at or _now())),
            )
            return int(cursor.lastrowid or 0)

    def open_requests(self) -> list[Request]:
        """Requests that have not finished, oldest first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM requests WHERE outcome IS NULL ORDER BY id"
            ).fetchall()
        return [self._request(row) for row in rows]

    def start_request(self, request_id: int, at: dt.datetime | None = None) -> None:
        with self._connect() as db:
            db.execute(
                "UPDATE requests SET started_at = ? WHERE id = ? AND outcome IS NULL",
                (_iso(at or _now()), request_id),
            )

    def finish_request(
        self, request_id: int, outcome: Outcome, at: dt.datetime | None = None
    ) -> None:
        with self._connect() as db:
            db.execute(
                "UPDATE requests SET finished_at = ?, outcome = ? "
                "WHERE id = ? AND outcome IS NULL",
                (_iso(at or _now()), outcome, request_id),
            )

    def unnotified_requests(self) -> list[Request]:
        """Finished requests whose result the operator has not been sent."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM requests WHERE outcome IS NOT NULL AND notified = 0 "
                "ORDER BY id"
            ).fetchall()
        return [self._request(row) for row in rows]

    def mark_notified(self, request_id: int) -> None:
        with self._connect() as db:
            db.execute("UPDATE requests SET notified = 1 WHERE id = ?", (request_id,))

    def request(self, request_id: int) -> Request | None:
        with self._connect() as db:
            row = db.execute(
                "SELECT * FROM requests WHERE id = ?", (request_id,)
            ).fetchone()
        return None if row is None else self._request(row)

    @staticmethod
    def _request(row: sqlite3.Row) -> Request:
        return Request(
            id=row["id"],
            action=row["action"],
            requested_at=dt.datetime.fromisoformat(row["requested_at"]),
            started_at=_time(row["started_at"]),
            finished_at=_time(row["finished_at"]),
            outcome=row["outcome"],
            notified=bool(row["notified"]),
        )

    # Scheduler status

    def write_status(self, document: dict[str, Any], at: dt.datetime | None = None):
        with self._connect() as db:
            db.execute(
                "INSERT INTO scheduler_status (id, updated_at, document) "
                "VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET "
                "updated_at = excluded.updated_at, document = excluded.document",
                (_iso(at or _now()), json.dumps(document)),
            )

    def read_status(self) -> tuple[dt.datetime, dict[str, Any]] | None:
        with self._connect() as db:
            row = db.execute(
                "SELECT updated_at, document FROM scheduler_status WHERE id = 1"
            ).fetchone()
        if row is None:
            return None
        return dt.datetime.fromisoformat(row["updated_at"]), json.loads(row["document"])

    # Log records

    def add_log(
        self, process: Process, level: str, message: str, at: dt.datetime | None = None
    ) -> None:
        """Store one record and keep only the newest ``LOG_LIMIT`` per process."""
        with self._connect() as db:
            db.execute(
                "INSERT INTO log_records (process, at, level, message) "
                "VALUES (?, ?, ?, ?)",
                (process, _iso(at or _now()), level, message),
            )
            db.execute(
                "DELETE FROM log_records WHERE process = ? AND id NOT IN "
                "(SELECT id FROM log_records WHERE process = ? "
                "ORDER BY id DESC LIMIT ?)",
                (process, process, LOG_LIMIT),
            )

    def logs(self, *, offset: int = 0, limit: int = 10) -> list[LogRecord]:
        """Newest first, across both processes."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM log_records ORDER BY at DESC, id DESC LIMIT ? OFFSET ?",
                (limit, offset),
            ).fetchall()
        return [
            LogRecord(
                id=row["id"],
                process=row["process"],
                at=dt.datetime.fromisoformat(row["at"]),
                level=row["level"],
                message=row["message"],
            )
            for row in rows
        ]

    def log_count(self) -> int:
        with self._connect() as db:
            return int(db.execute("SELECT COUNT(*) FROM log_records").fetchone()[0])

    # Announcements

    def add_announcement(
        self,
        *,
        message_id: str,
        received_at: dt.datetime,
        subject: str,
        kind: str,
        effective_times: tuple[dt.datetime, ...],
        sections: tuple[tuple[str, str, str, int | None], ...],
        excerpt: str,
        milestones: tuple[tuple[dt.datetime, str, str], ...] = (),
        note: str | None = None,
        cancellable: bool = False,
        note_sent: bool = False,
    ) -> int | None:
        """Record one announcement with its milestones (at, label, source).

        One transaction, so a crash leaves both or neither. None if this
        message id is already stored.
        """
        with self._connect() as db:
            cursor = db.execute(
                "INSERT OR IGNORE INTO announcements (message_id, received_at, "
                "subject, kind, effective_times, sections, excerpt, created_at, "
                "note, cancellable, note_sent) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    message_id,
                    _iso(received_at),
                    subject,
                    kind,
                    json.dumps([_iso(time) for time in effective_times]),
                    json.dumps([list(section) for section in sections]),
                    excerpt,
                    _iso(_now()),
                    note,
                    cancellable,
                    note_sent,
                ),
            )
            if not cursor.rowcount or cursor.lastrowid is None:
                return None
            announcement_id = cursor.lastrowid
            db.executemany(
                "INSERT INTO runtime_milestones "
                "(at, label, source, announcement_id, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                [
                    (_iso(at), label, source, announcement_id, _iso(_now()))
                    for at, label, source in milestones
                ],
            )
            return announcement_id

    def unsent_notes(self) -> list[tuple[int, str, bool]]:
        """(announcement id, note, cancellable) not yet sent, oldest first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT id, note, cancellable FROM announcements "
                "WHERE note IS NOT NULL AND note_sent = 0 ORDER BY id"
            ).fetchall()
        return [(row["id"], row["note"], bool(row["cancellable"])) for row in rows]

    def mark_note_sent(self, announcement_id: int, *, sent: bool = True) -> None:
        with self._connect() as db:
            db.execute(
                "UPDATE announcements SET note_sent = ? WHERE id = ?",
                (int(sent), announcement_id),
            )

    def has_announcement(self, message_id: str) -> bool:
        with self._connect() as db:
            row = db.execute(
                "SELECT 1 FROM announcements WHERE message_id = ?", (message_id,)
            ).fetchone()
        return row is not None

    def announcements(self, limit: int = 10) -> list[Announcement]:
        """Newest received first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM announcements ORDER BY received_at DESC, id DESC "
                "LIMIT ?",
                (limit,),
            ).fetchall()
        return [self._announcement(row) for row in rows]

    def last_announcement_id(self) -> int:
        with self._connect() as db:
            row = db.execute("SELECT MAX(id) FROM announcements").fetchone()
        return row[0] or 0

    def announcements_after(self, announcement_id: int) -> list[Announcement]:
        """Recorded after one announcement, oldest first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM announcements WHERE id > ? ORDER BY id",
                (announcement_id,),
            ).fetchall()
        return [self._announcement(row) for row in rows]

    @staticmethod
    def _announcement(row: sqlite3.Row) -> Announcement:
        return Announcement(
            id=row["id"],
            message_id=row["message_id"],
            received_at=dt.datetime.fromisoformat(row["received_at"]),
            subject=row["subject"],
            kind=row["kind"],
            effective_times=tuple(
                dt.datetime.fromisoformat(time)
                for time in json.loads(row["effective_times"])
            ),
            sections=tuple(
                (abbr, number, section, cap)
                for abbr, number, section, cap in json.loads(row["sections"])
            ),
            excerpt=row["excerpt"],
        )
