"""SQLite persistence for bot users, subscriptions, and notification delivery."""

import json
import sqlite3
from collections.abc import Callable
from contextlib import closing, contextmanager
from dataclasses import astuple
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

from .models import (
    AlertSection,
    BotProfile,
    BotUser,
    Delivery,
    LiveList,
    NotificationBatch,
    PersonalCopy,
    PersonalUpdate,
    SentAlert,
    SubscriptionTarget,
)

SITE_SESSION_MAX_AGE = timedelta(days=180)
SITE_SESSION_TOUCH_INTERVAL = timedelta(days=1)
ALERT_REWRITE_AGE = timedelta(hours=1)
LIVE_LIST_LEASE = timedelta(minutes=5)
ListChoice = Literal["both", "telegram", "browser"]


class SubscriptionStore:
    """Own the bot's separate SQLite database and its lifecycle transitions."""

    def __init__(
        self,
        path: str | Path,
        *,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._clock = clock or (lambda: datetime.now(UTC))
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=5)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 5000")
        # WAL is persistent (set in _initialize); NORMAL avoids an fsync per commit.
        connection.execute("PRAGMA synchronous = NORMAL")
        return connection

    @contextmanager
    def _transaction(self):
        with closing(self._connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            yield connection
            connection.commit()

    def _initialize(self) -> None:
        with closing(self._connect()) as connection:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS bot_user (
                    telegram_user_id INTEGER PRIMARY KEY,
                    private_chat_id INTEGER NOT NULL UNIQUE,
                    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
                    created_at TEXT NOT NULL,
                    last_interaction_at TEXT NOT NULL,
                    inactive_at TEXT
                );

                CREATE TABLE IF NOT EXISTS bot_profile (
                    telegram_user_id INTEGER PRIMARY KEY
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    school TEXT,
                    major TEXT,
                    year INTEGER NOT NULL,
                    entry_year INTEGER,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS subscription (
                    subscription_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    telegram_user_id INTEGER NOT NULL
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    semester TEXT NOT NULL,
                    course_code TEXT NOT NULL,
                    section_code TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    UNIQUE (telegram_user_id, semester, course_code, section_code)
                );

                CREATE TABLE IF NOT EXISTS notification_batch (
                    batch_id INTEGER PRIMARY KEY,
                    semester TEXT NOT NULL,
                    previous_snapshot_id INTEGER NOT NULL,
                    current_snapshot_id INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'deliverable', 'complete')),
                    channel_succeeded_at TEXT,
                    created_at TEXT NOT NULL,
                    deliverable_at TEXT,
                    completed_at TEXT,
                    UNIQUE (semester, previous_snapshot_id, current_snapshot_id)
                );

                CREATE TABLE IF NOT EXISTS batch_recipient (
                    batch_id INTEGER NOT NULL
                        REFERENCES notification_batch(batch_id) ON DELETE CASCADE,
                    telegram_user_id INTEGER NOT NULL
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    private_chat_id INTEGER NOT NULL,
                    PRIMARY KEY (batch_id, telegram_user_id)
                );

                CREATE TABLE IF NOT EXISTS batch_subscription (
                    batch_id INTEGER NOT NULL
                        REFERENCES notification_batch(batch_id) ON DELETE CASCADE,
                    subscription_id INTEGER NOT NULL,
                    telegram_user_id INTEGER NOT NULL
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    semester TEXT NOT NULL,
                    course_code TEXT NOT NULL,
                    section_code TEXT NOT NULL,
                    PRIMARY KEY (batch_id, subscription_id)
                );

                CREATE TABLE IF NOT EXISTS delivery (
                    delivery_id INTEGER PRIMARY KEY,
                    batch_id INTEGER NOT NULL
                        REFERENCES notification_batch(batch_id) ON DELETE CASCADE,
                    telegram_user_id INTEGER NOT NULL
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    private_chat_id INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN (
                            'pending', 'retry', 'sending', 'sent', 'skipped',
                            'permanent_failed'
                        )),
                    attempt_count INTEGER NOT NULL DEFAULT 0,
                    next_attempt_at TEXT NOT NULL,
                    lease_expires_at TEXT,
                    next_chunk_index INTEGER NOT NULL DEFAULT 0,
                    error_category TEXT,
                    updated_at TEXT NOT NULL,
                    UNIQUE (batch_id, telegram_user_id)
                );

                -- Channel updates cut down to one watcher; a finished row is deleted.
                CREATE TABLE IF NOT EXISTS personal_update (
                    update_id INTEGER PRIMARY KEY,
                    telegram_user_id INTEGER NOT NULL
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    -- The announcement it belongs to; sent only once that is released.
                    announcement TEXT NOT NULL,
                    released INTEGER NOT NULL DEFAULT 0 CHECK (released IN (0, 1)),
                    -- JSON [semester, course, section] of the watches it concerns.
                    watches TEXT NOT NULL,
                    html TEXT NOT NULL,
                    silent INTEGER NOT NULL CHECK (silent IN (0, 1)),
                    attempt_count INTEGER NOT NULL DEFAULT 0,
                    next_attempt_at TEXT NOT NULL
                );

                -- One connected browser. Only the token's hash is stored.
                CREATE TABLE IF NOT EXISTS site_session (
                    token_hash TEXT PRIMARY KEY,
                    telegram_user_id INTEGER NOT NULL
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    created_at TEXT NOT NULL,
                    last_used_at TEXT NOT NULL
                );

                -- Recent alerts, rewritten in place once their sections fill.
                CREATE TABLE IF NOT EXISTS sent_alert (
                    telegram_user_id INTEGER NOT NULL
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    message_id INTEGER NOT NULL,
                    semester TEXT NOT NULL,
                    -- JSON [course, section, seen_at, reopened] of each section offered.
                    sections TEXT NOT NULL,
                    sent_at TEXT NOT NULL,
                    -- The delivery that said the last of them filled.
                    closed_by INTEGER,
                    PRIMARY KEY (telegram_user_id, message_id)
                );

                -- The pinned My watches message. Without a message_id and due_at the
                -- user removed it, and only /watches brings it back.
                CREATE TABLE IF NOT EXISTS live_list (
                    telegram_user_id INTEGER PRIMARY KEY
                        REFERENCES bot_user(telegram_user_id) ON DELETE CASCADE,
                    message_id INTEGER,
                    shown TEXT,
                    due_at TEXT
                );

                CREATE TRIGGER IF NOT EXISTS live_list_watch_added
                    AFTER INSERT ON subscription
                BEGIN
                    UPDATE live_list SET due_at = '' WHERE message_id IS NOT NULL
                        AND telegram_user_id = NEW.telegram_user_id;
                END;
                CREATE TRIGGER IF NOT EXISTS live_list_watch_removed
                    AFTER DELETE ON subscription
                BEGIN
                    UPDATE live_list SET due_at = '' WHERE message_id IS NOT NULL
                        AND telegram_user_id = OLD.telegram_user_id;
                END;

                CREATE INDEX IF NOT EXISTS delivery_due
                    ON delivery(status, next_attempt_at);
                """
            )

        with self._transaction() as connection:
            columns = {
                row["name"]
                for row in connection.execute("PRAGMA table_info(bot_profile)")
            }
            if "entry_year" not in columns:
                connection.execute(
                    "ALTER TABLE bot_profile ADD COLUMN entry_year INTEGER"
                )
            connection.execute("PRAGMA user_version = 4")

    def _now(self) -> str:
        return self._clock().astimezone(UTC).isoformat()

    def touch_user(
        self, *, telegram_user_id: int, private_chat_id: int, in_chat: bool = True
    ) -> BotUser:
        """Record a visit. Only a message in the chat turns alerts back on:
        the Mini App and the site also work while the bot is blocked.
        """
        with self._transaction() as connection:
            self._touch(connection, telegram_user_id, private_chat_id)
            if in_chat:
                self._activate(connection, telegram_user_id)
        user = self.get_user(telegram_user_id)
        if user is None:
            raise RuntimeError("Failed to persist Telegram user")
        return user

    def _touch(
        self,
        connection: sqlite3.Connection,
        telegram_user_id: int,
        private_chat_id: int,
    ) -> None:
        now = self._now()
        connection.execute(
            """
            INSERT INTO bot_user(
                telegram_user_id, private_chat_id, active,
                created_at, last_interaction_at
            ) VALUES (?, ?, 1, ?, ?)
            ON CONFLICT(telegram_user_id) DO UPDATE SET
                private_chat_id = excluded.private_chat_id,
                last_interaction_at = excluded.last_interaction_at
            """,
            (telegram_user_id, private_chat_id, now, now),
        )

    @staticmethod
    def _activate(connection: sqlite3.Connection, telegram_user_id: int) -> None:
        connection.execute(
            """
            UPDATE bot_user SET active = 1, inactive_at = NULL
            WHERE telegram_user_id = ?
            """,
            (telegram_user_id,),
        )

    def activate_user(self, telegram_user_id: int) -> None:
        """Turn alerts back on for a known user who unblocked the bot."""
        with self._transaction() as connection:
            self._activate(connection, telegram_user_id)

    def get_user(self, telegram_user_id: int) -> BotUser | None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                """
                SELECT telegram_user_id, private_chat_id, active
                FROM bot_user WHERE telegram_user_id = ?
                """,
                (telegram_user_id,),
            ).fetchone()
        return self._user(row) if row else None

    def get_profile(self, telegram_user_id: int) -> BotProfile | None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                "SELECT year, school, major, entry_year FROM bot_profile WHERE telegram_user_id = ?",
                (telegram_user_id,),
            ).fetchone()
        return (
            BotProfile(row["year"], row["school"], row["major"], row["entry_year"])
            if row
            else None
        )

    def set_profile(self, telegram_user_id: int, profile: BotProfile) -> None:
        with self._transaction() as connection:
            self._set_profile(connection, telegram_user_id, profile)

    def _set_profile(
        self,
        connection: sqlite3.Connection,
        telegram_user_id: int,
        profile: BotProfile,
    ) -> None:
        connection.execute(
            """
            INSERT INTO bot_profile (telegram_user_id, year, school, major, entry_year, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(telegram_user_id) DO UPDATE SET
                year = excluded.year, school = excluded.school,
                major = excluded.major, entry_year = excluded.entry_year,
                updated_at = excluded.updated_at
            """,
            (
                telegram_user_id,
                profile.year,
                profile.school,
                profile.major,
                profile.entry_year,
                self._now(),
            ),
        )

    def clear_profile(self, telegram_user_id: int) -> None:
        with self._transaction() as connection:
            connection.execute(
                "DELETE FROM bot_profile WHERE telegram_user_id = ?",
                (telegram_user_id,),
            )

    def deactivate_user(self, telegram_user_id: int) -> None:
        with self._transaction() as connection:
            self._deactivate(connection, telegram_user_id)

    def _deactivate(
        self, connection: sqlite3.Connection, telegram_user_id: int
    ) -> None:
        connection.execute(
            """
            UPDATE bot_user SET active = 0, inactive_at = ?
            WHERE telegram_user_id = ?
            """,
            (self._now(), telegram_user_id),
        )

    def delete_user(self, telegram_user_id: int) -> None:
        with self._transaction() as connection:
            batch_ids = self._user_batch_ids(connection, telegram_user_id)
            connection.execute(
                "DELETE FROM bot_user WHERE telegram_user_id = ?",
                (telegram_user_id,),
            )
            self._complete_empty_batches(connection, batch_ids, self._now())

    def subscribe(self, telegram_user_id: int, target: SubscriptionTarget) -> bool:
        with self._transaction() as connection:
            cursor = connection.execute(
                """
                INSERT OR IGNORE INTO subscription(
                    telegram_user_id, semester, course_code, section_code, created_at
                ) VALUES (?, ?, ?, ?, ?)
                """,
                (
                    telegram_user_id,
                    target.semester,
                    target.course_code,
                    target.section_code,
                    self._now(),
                ),
            )
            return cursor.rowcount == 1

    def add_watch(self, telegram_user_id: int, target: SubscriptionTarget) -> bool:
        """Add a UI watch; a course watch replaces that course's section watches.

        A section watch never narrows an existing whole-course watch.
        """
        with self._transaction() as connection:
            return self._add_watch(connection, telegram_user_id, target)

    def _add_watch(
        self,
        connection: sqlite3.Connection,
        telegram_user_id: int,
        target: SubscriptionTarget,
    ) -> bool:
        current = self._course_section_codes(
            connection,
            telegram_user_id,
            target.semester,
            target.course_code,
        )
        if not target.is_course and "" in current:
            return False
        if target.is_course:
            connection.execute(
                """
                DELETE FROM subscription
                WHERE telegram_user_id = ? AND semester = ? AND course_code = ?
                  AND section_code <> ''
                """,
                (telegram_user_id, target.semester, target.course_code),
            )
        cursor = connection.execute(
            """
            INSERT OR IGNORE INTO subscription(
                telegram_user_id, semester, course_code, section_code, created_at
            ) VALUES (?, ?, ?, ?, ?)
            """,
            (
                telegram_user_id,
                target.semester,
                target.course_code,
                target.section_code,
                self._now(),
            ),
        )
        return cursor.rowcount == 1

    def connect_site(
        self,
        telegram_user_id: int,
        token_hash: str,
        *,
        semester: str,
        watches: list[SubscriptionTarget],
        choice: ListChoice,
        profile: BotProfile | None,
        alerts: bool | None = None,
        previous_hash: str | None = None,
    ) -> None:
        """Connect one browser and settle its list with Telegram's, all or nothing.

        ``watches`` is the browser's list for ``semester``; other terms stay as they
        are. Kept watches keep their row, so alerts already waiting for them still go
        out. ``profile`` is saved only if Telegram has none. ``alerts`` says whether the
        bot can write to the user, if known. ``previous_hash`` is a session this replaces.
        """
        now = self._now()
        with self._transaction() as connection:
            # A private chat shares its id with the user.
            self._touch(connection, telegram_user_id, telegram_user_id)
            if alerts:
                self._activate(connection, telegram_user_id)
            elif alerts is False:
                self._deactivate(connection, telegram_user_id)
            if choice == "browser":
                rows = connection.execute(
                    """
                    SELECT subscription_id, semester, course_code, section_code
                    FROM subscription WHERE telegram_user_id = ? AND semester = ?
                    """,
                    (telegram_user_id, semester),
                ).fetchall()
                connection.executemany(
                    "DELETE FROM subscription WHERE subscription_id = ?",
                    [
                        (row["subscription_id"],)
                        for row in rows
                        if self._target(row) not in watches
                    ],
                )
            if choice != "telegram":
                for target in watches:
                    self._add_watch(connection, telegram_user_id, target)
            has_profile = connection.execute(
                "SELECT 1 FROM bot_profile WHERE telegram_user_id = ?",
                (telegram_user_id,),
            ).fetchone()
            if profile is not None and has_profile is None:
                self._set_profile(connection, telegram_user_id, profile)
            connection.execute(
                "DELETE FROM site_session WHERE token_hash = ?", (previous_hash,)
            )
            connection.execute(
                """
                INSERT INTO site_session(
                    token_hash, telegram_user_id, created_at, last_used_at
                ) VALUES (?, ?, ?, ?)
                """,
                (token_hash, telegram_user_id, now, now),
            )

    def use_site_session(self, token_hash: str) -> int | None:
        """The user a browser is connected to, or None if its session ended."""
        now = self._clock().astimezone(UTC)
        with closing(self._connect()) as connection:
            row = connection.execute(
                """
                SELECT telegram_user_id, last_used_at FROM site_session
                WHERE token_hash = ? AND last_used_at >= ?
                """,
                (token_hash, (now - SITE_SESSION_MAX_AGE).isoformat()),
            ).fetchone()
        if row is None:
            return None
        if row["last_used_at"] < (now - SITE_SESSION_TOUCH_INTERVAL).isoformat():
            with self._transaction() as connection:
                connection.execute(
                    "UPDATE site_session SET last_used_at = ? WHERE token_hash = ?",
                    (now.isoformat(), token_hash),
                )
        return row["telegram_user_id"]

    def end_site_session(self, token_hash: str) -> None:
        with self._transaction() as connection:
            connection.execute(
                "DELETE FROM site_session WHERE token_hash = ?", (token_hash,)
            )

    @staticmethod
    def _course_section_codes(
        connection: sqlite3.Connection,
        telegram_user_id: int,
        semester: str,
        course_code: str,
    ) -> set[str]:
        rows = connection.execute(
            """
            SELECT section_code FROM subscription
            WHERE telegram_user_id = ? AND semester = ? AND course_code = ?
            """,
            (telegram_user_id, semester, course_code),
        ).fetchall()
        return {row["section_code"] for row in rows}

    def unsubscribe(self, telegram_user_id: int, target: SubscriptionTarget) -> bool:
        with self._transaction() as connection:
            cursor = connection.execute(
                """
                DELETE FROM subscription
                WHERE telegram_user_id = ? AND semester = ?
                  AND course_code = ? AND section_code = ?
                """,
                (
                    telegram_user_id,
                    target.semester,
                    target.course_code,
                    target.section_code,
                ),
            )
            return cursor.rowcount == 1

    def unsubscribe_course(
        self, telegram_user_id: int, target: SubscriptionTarget
    ) -> list[SubscriptionTarget]:
        """Stop watching a course and its sections; return the watches removed."""
        with self._transaction() as connection:
            rows = connection.execute(
                """
                DELETE FROM subscription
                WHERE telegram_user_id = ? AND semester = ? AND course_code = ?
                RETURNING semester, course_code, section_code
                """,
                (telegram_user_id, target.semester, target.course_code),
            ).fetchall()
        return [self._target(row) for row in rows]

    def clear_subscriptions(self, telegram_user_id: int) -> int:
        with self._transaction() as connection:
            cursor = connection.execute(
                "DELETE FROM subscription WHERE telegram_user_id = ?",
                (telegram_user_id,),
            )
            return cursor.rowcount

    def list_subscriptions(self, telegram_user_id: int) -> list[SubscriptionTarget]:
        with closing(self._connect()) as connection:
            rows = connection.execute(
                """
                SELECT semester, course_code, section_code
                FROM subscription WHERE telegram_user_id = ?
                ORDER BY semester, course_code, section_code
                """,
                (telegram_user_id,),
            ).fetchall()
        return [self._target(row) for row in rows]

    def operational_stats(self) -> dict[str, int]:
        """Return aggregate bot health counts without exposing user identifiers."""
        with closing(self._connect()) as connection:
            row = connection.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM bot_user) AS users,
                    (SELECT COUNT(*) FROM bot_user WHERE active = 1) AS active_users,
                    (SELECT COUNT(*) FROM delivery
                     WHERE status IN ('pending', 'retry', 'sending'))
                        AS pending_deliveries
                """
            ).fetchone()
        return {
            "users": row["users"],
            "active_users": row["active_users"],
            "pending_deliveries": row["pending_deliveries"],
        }

    def effective_subscriptions(
        self, telegram_user_id: int, semester: str
    ) -> list[SubscriptionTarget]:
        targets = [
            target
            for target in self.list_subscriptions(telegram_user_id)
            if target.semester == semester
        ]
        course_codes = {target.course_code for target in targets if target.is_course}
        return [
            target
            for target in targets
            if target.is_course or target.course_code not in course_codes
        ]

    def effective_batch_subscriptions(
        self, batch_id: int, telegram_user_id: int
    ) -> list[SubscriptionTarget]:
        """Return staged targets that the user still subscribes to."""
        with closing(self._connect()) as connection:
            rows = connection.execute(
                """
                SELECT bs.semester, bs.course_code, bs.section_code
                FROM batch_subscription bs
                JOIN subscription current
                  ON current.subscription_id = bs.subscription_id
                 AND current.telegram_user_id = bs.telegram_user_id
                WHERE bs.batch_id = ? AND bs.telegram_user_id = ?
                ORDER BY bs.course_code, bs.section_code
                """,
                (batch_id, telegram_user_id),
            ).fetchall()
        targets = [self._target(row) for row in rows]
        course_codes = {target.course_code for target in targets if target.is_course}
        return [
            target
            for target in targets
            if target.is_course or target.course_code not in course_codes
        ]

    def stage_batch(
        self,
        semester: str,
        previous_snapshot_id: int,
        current_snapshot_id: int,
    ) -> NotificationBatch:
        now = self._now()
        with self._transaction() as connection:
            inserted = connection.execute(
                """
                INSERT OR IGNORE INTO notification_batch(
                    semester, previous_snapshot_id, current_snapshot_id, created_at
                ) VALUES (?, ?, ?, ?)
                """,
                (semester, previous_snapshot_id, current_snapshot_id, now),
            )
            row = connection.execute(
                """
                SELECT * FROM notification_batch
                WHERE semester = ? AND previous_snapshot_id = ?
                  AND current_snapshot_id = ?
                """,
                (semester, previous_snapshot_id, current_snapshot_id),
            ).fetchone()
            if inserted.rowcount != 1:
                return self._batch(row)
            connection.execute(
                """
                INSERT OR IGNORE INTO batch_recipient(
                    batch_id, telegram_user_id, private_chat_id
                )
                SELECT ?, u.telegram_user_id, u.private_chat_id
                FROM bot_user u
                WHERE u.active = 1 AND EXISTS (
                    SELECT 1 FROM subscription s
                    WHERE s.telegram_user_id = u.telegram_user_id
                      AND s.semester = ?
                )
                """,
                (row["batch_id"], semester),
            )
            connection.execute(
                """
                INSERT OR IGNORE INTO batch_subscription(
                    batch_id, subscription_id, telegram_user_id,
                    semester, course_code, section_code
                )
                SELECT ?, s.subscription_id, s.telegram_user_id, s.semester,
                       s.course_code, s.section_code
                FROM subscription s
                JOIN bot_user u ON u.telegram_user_id = s.telegram_user_id
                WHERE u.active = 1 AND s.semester = ?
                """,
                (row["batch_id"], semester),
            )
        return self._batch(row)

    def watchers(self, semester: str) -> dict[int, list[SubscriptionTarget]]:
        """Each active user's watches in one term, without covered section watches."""
        with closing(self._connect()) as connection:
            users = connection.execute(
                """
                SELECT DISTINCT u.telegram_user_id FROM bot_user u
                JOIN subscription s ON s.telegram_user_id = u.telegram_user_id
                WHERE u.active = 1 AND s.semester = ?
                """,
                (semester,),
            ).fetchall()
        return {
            row["telegram_user_id"]: self.effective_subscriptions(
                row["telegram_user_id"], semester
            )
            for row in users
        }

    def stage_updates(self, announcement: str, copies: list[PersonalCopy]) -> None:
        """Store copies that wait for ``release_updates``; replaces earlier ones."""
        now = self._now()
        with self._transaction() as connection:
            connection.execute(
                "DELETE FROM personal_update WHERE announcement = ? AND released = 0",
                (announcement,),
            )
            connection.executemany(
                """
                INSERT INTO personal_update(
                    telegram_user_id, announcement, watches, html, silent,
                    next_attempt_at
                )
                SELECT telegram_user_id, ?, ?, ?, ?, ? FROM bot_user
                WHERE telegram_user_id = ? AND active = 1
                """,
                [
                    (
                        announcement,
                        json.dumps(
                            [
                                (t.semester, t.course_code, t.section_code)
                                for t in copy.watches
                            ]
                        ),
                        copy.html,
                        int(copy.silent),
                        now,
                        copy.telegram_user_id,
                    )
                    for copy in copies
                ],
            )

    def release_updates(self, announcement: str) -> None:
        """Let the bot send an announcement's copies; its channel post is out."""
        with self._transaction() as connection:
            connection.execute(
                "UPDATE personal_update SET released = 1 WHERE announcement = ?",
                (announcement,),
            )

    def due_update(self) -> PersonalUpdate | None:
        """The next copy to send. Drops those whose reader left or stopped watching."""
        while True:
            with closing(self._connect()) as connection:
                row = connection.execute(
                    """
                    SELECT p.*, u.private_chat_id, u.active FROM personal_update p
                    JOIN bot_user u USING (telegram_user_id)
                    WHERE p.released = 1 AND p.next_attempt_at <= ?
                    ORDER BY p.update_id LIMIT 1
                    """,
                    (self._now(),),
                ).fetchone()
            if row is None:
                return None
            concerned = {
                SubscriptionTarget(*watch) for watch in json.loads(row["watches"])
            }
            if row["active"] and not concerned.isdisjoint(
                self.list_subscriptions(row["telegram_user_id"])
            ):
                return PersonalUpdate(
                    update_id=row["update_id"],
                    telegram_user_id=row["telegram_user_id"],
                    private_chat_id=row["private_chat_id"],
                    html=row["html"],
                    silent=bool(row["silent"]),
                    attempt_count=row["attempt_count"],
                )
            self.finish_update(row["update_id"])

    def retry_update(self, update_id: int, *, delay_seconds: float) -> None:
        due = self._clock().astimezone(UTC) + timedelta(seconds=delay_seconds)
        with self._transaction() as connection:
            connection.execute(
                """
                UPDATE personal_update
                SET attempt_count = attempt_count + 1, next_attempt_at = ?
                WHERE update_id = ?
                """,
                (due.isoformat(), update_id),
            )

    def finish_update(self, update_id: int) -> None:
        with self._transaction() as connection:
            connection.execute(
                "DELETE FROM personal_update WHERE update_id = ?", (update_id,)
            )

    def get_batch(self, batch_id: int) -> NotificationBatch | None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                "SELECT * FROM notification_batch WHERE batch_id = ?", (batch_id,)
            ).fetchone()
        return self._batch(row) if row else None

    def mark_channel_succeeded(self, batch_id: int) -> None:
        with self._transaction() as connection:
            connection.execute(
                """
                UPDATE notification_batch
                SET channel_succeeded_at = COALESCE(channel_succeeded_at, ?)
                WHERE batch_id = ?
                """,
                (self._now(), batch_id),
            )

    def activate_batch(self, batch_id: int) -> None:
        now = self._now()
        with self._transaction() as connection:
            batch = connection.execute(
                "SELECT * FROM notification_batch WHERE batch_id = ?", (batch_id,)
            ).fetchone()
            if batch is None:
                raise KeyError(f"Unknown notification batch {batch_id}")
            if batch["channel_succeeded_at"] is None:
                raise ValueError("Channel delivery must succeed before activation")
            connection.execute(
                """
                INSERT OR IGNORE INTO delivery(
                    batch_id, telegram_user_id, private_chat_id,
                    next_attempt_at, updated_at
                )
                SELECT batch_id, telegram_user_id, private_chat_id, ?, ?
                FROM batch_recipient WHERE batch_id = ?
                """,
                (now, now, batch_id),
            )
            connection.execute(
                """
                UPDATE notification_batch
                SET status = 'deliverable', deliverable_at = COALESCE(deliverable_at, ?)
                WHERE batch_id = ? AND status = 'pending'
                """,
                (now, batch_id),
            )
            has_delivery = connection.execute(
                "SELECT 1 FROM delivery WHERE batch_id = ? LIMIT 1", (batch_id,)
            ).fetchone()
            if has_delivery is None:
                connection.execute(
                    """
                    UPDATE notification_batch
                    SET status = 'complete', completed_at = ?
                    WHERE batch_id = ?
                    """,
                    (now, batch_id),
                )

    def list_pending_batches(self) -> list[NotificationBatch]:
        with closing(self._connect()) as connection:
            rows = connection.execute(
                """
                SELECT * FROM notification_batch
                WHERE status = 'pending' ORDER BY batch_id
                """
            ).fetchall()
        return [self._batch(row) for row in rows]

    def list_deliveries(self, batch_id: int) -> list[Delivery]:
        with closing(self._connect()) as connection:
            rows = connection.execute(
                "SELECT * FROM delivery WHERE batch_id = ? ORDER BY delivery_id",
                (batch_id,),
            ).fetchall()
        return [self._delivery(row) for row in rows]

    def claim_due_delivery(self, *, lease_seconds: int) -> Delivery | None:
        now = self._clock().astimezone(UTC)
        now_text = now.isoformat()
        lease_text = (now + timedelta(seconds=lease_seconds)).isoformat()
        with self._transaction() as connection:
            row = connection.execute(
                """
                SELECT * FROM delivery
                WHERE (
                    status IN ('pending', 'retry') AND next_attempt_at <= ?
                ) OR (
                    status = 'sending' AND lease_expires_at <= ?
                )
                ORDER BY next_attempt_at, delivery_id LIMIT 1
                """,
                (now_text, now_text),
            ).fetchone()
            if row is None:
                return None
            connection.execute(
                """
                UPDATE delivery SET status = 'sending', lease_expires_at = ?, updated_at = ?
                WHERE delivery_id = ?
                """,
                (lease_text, now_text, row["delivery_id"]),
            )
            claimed = connection.execute(
                "SELECT * FROM delivery WHERE delivery_id = ?",
                (row["delivery_id"],),
            ).fetchone()
        return self._delivery(claimed)

    def record_chunk_sent(self, delivery_id: int, *, next_chunk_index: int) -> None:
        with self._transaction() as connection:
            connection.execute(
                """
                UPDATE delivery SET next_chunk_index = ?, updated_at = ?
                WHERE delivery_id = ? AND status = 'sending'
                """,
                (next_chunk_index, self._now(), delivery_id),
            )

    def retry_delivery(
        self, delivery_id: int, *, delay_seconds: float, category: str
    ) -> None:
        now = self._clock().astimezone(UTC)
        with self._transaction() as connection:
            connection.execute(
                """
                UPDATE delivery
                SET status = 'retry', attempt_count = attempt_count + 1,
                    next_attempt_at = ?, lease_expires_at = NULL,
                    error_category = ?, updated_at = ?
                WHERE delivery_id = ?
                """,
                (
                    (now + timedelta(seconds=delay_seconds)).isoformat(),
                    category,
                    now.isoformat(),
                    delivery_id,
                ),
            )

    def finish_delivery(
        self, delivery_id: int, *, status: str, category: str | None = None
    ) -> None:
        if status not in {"sent", "skipped", "permanent_failed"}:
            raise ValueError(f"Invalid terminal delivery status: {status}")
        with self._transaction() as connection:
            connection.execute(
                """
                UPDATE delivery
                SET status = ?, lease_expires_at = NULL,
                    error_category = COALESCE(?, error_category), updated_at = ?
                WHERE delivery_id = ?
                """,
                (status, category, self._now(), delivery_id),
            )
            # Seats moved somewhere in this batch, so check the user's pinned list.
            connection.execute(
                """
                UPDATE live_list SET due_at = '' WHERE message_id IS NOT NULL
                    AND telegram_user_id = (
                        SELECT telegram_user_id FROM delivery WHERE delivery_id = ?
                    )
                """,
                (delivery_id,),
            )
            batch_row = connection.execute(
                "SELECT batch_id FROM delivery WHERE delivery_id = ?",
                (delivery_id,),
            ).fetchone()
            if batch_row:
                remaining = connection.execute(
                    """
                    SELECT 1 FROM delivery
                    WHERE batch_id = ? AND status NOT IN ('sent', 'skipped', 'permanent_failed')
                    LIMIT 1
                    """,
                    (batch_row["batch_id"],),
                ).fetchone()
                if remaining is None:
                    connection.execute(
                        """
                        UPDATE notification_batch
                        SET status = 'complete', completed_at = ?
                        WHERE batch_id = ?
                        """,
                        (self._now(), batch_row["batch_id"]),
                    )

    def record_alert(
        self,
        telegram_user_id: int,
        semester: str,
        message_id: int,
        sections: tuple[AlertSection, ...],
    ) -> None:
        with self._transaction() as connection:
            connection.execute(
                """
                INSERT OR REPLACE INTO sent_alert(
                    telegram_user_id, message_id, semester, sections, sent_at
                )
                SELECT telegram_user_id, ?, ?, ?, ? FROM bot_user
                WHERE telegram_user_id = ?
                """,
                (
                    message_id,
                    semester,
                    json.dumps([astuple(section) for section in sections]),
                    self._now(),
                    telegram_user_id,  # who may have deleted their data meanwhile
                ),
            )

    def recent_alerts(
        self, telegram_user_id: int, semester: str, delivery_id: int | None = None
    ) -> list[SentAlert]:
        """Alerts new enough to rewrite; older ones are buried in the chat.

        Includes those ``delivery_id`` closed, so a retry sees the same alerts.
        """
        cutoff = (self._clock().astimezone(UTC) - ALERT_REWRITE_AGE).isoformat()
        with closing(self._connect()) as connection:
            rows = connection.execute(
                """
                SELECT message_id, sections FROM sent_alert
                WHERE telegram_user_id = ? AND semester = ? AND sent_at >= ?
                  AND (closed_by IS NULL OR closed_by = ?)
                ORDER BY message_id
                """,
                (telegram_user_id, semester, cutoff, delivery_id),
            ).fetchall()
        return [
            SentAlert(
                row["message_id"],
                tuple(AlertSection(*item) for item in json.loads(row["sections"])),
            )
            for row in rows
        ]

    def close_alert(
        self, telegram_user_id: int, message_id: int, delivery_id: int
    ) -> None:
        """Every seat an alert offered is gone, so later fills don't change it."""
        with self._transaction() as connection:
            connection.execute(
                """
                UPDATE sent_alert SET closed_by = ?
                WHERE telegram_user_id = ? AND message_id = ?
                """,
                (delivery_id, telegram_user_id, message_id),
            )

    def forget_alert(self, telegram_user_id: int, message_id: int) -> None:
        """Stop rewriting an alert: it is gone, or shows something else now."""
        with self._transaction() as connection:
            connection.execute(
                "DELETE FROM sent_alert WHERE telegram_user_id = ? AND message_id = ?",
                (telegram_user_id, message_id),
            )

    def want_live_list(self, telegram_user_id: int) -> None:
        """Ask for a pinned list, unless there is one or the user removed it."""
        with self._transaction() as connection:
            connection.execute(
                """
                INSERT OR IGNORE INTO live_list(telegram_user_id, due_at)
                SELECT telegram_user_id, '' FROM bot_user WHERE telegram_user_id = ?
                """,
                (telegram_user_id,),
            )

    def live_list_id(self, telegram_user_id: int) -> int | None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                "SELECT message_id FROM live_list WHERE telegram_user_id = ?",
                (telegram_user_id,),
            ).fetchone()
        return row["message_id"] if row else None

    def claim_live_list(self) -> LiveList | None:
        """Lease the next list to check, until ``finish_live_list``."""
        now = self._clock().astimezone(UTC)
        lease = (now + LIVE_LIST_LEASE).isoformat()
        with self._transaction() as connection:
            row = connection.execute(
                """
                SELECT l.*, u.private_chat_id FROM live_list l
                JOIN bot_user u USING (telegram_user_id)
                WHERE l.due_at <= ? AND u.active = 1
                ORDER BY l.due_at LIMIT 1
                """,
                (now.isoformat(),),
            ).fetchone()
            if row is None:
                return None
            connection.execute(
                "UPDATE live_list SET due_at = ? WHERE telegram_user_id = ?",
                (lease, row["telegram_user_id"]),
            )
        return LiveList(
            row["telegram_user_id"],
            row["private_chat_id"],
            row["message_id"],
            row["shown"],
            lease,
        )

    def finish_live_list(self, live: LiveList) -> None:
        """The list is up to date, unless something changed since it was claimed."""
        with self._transaction() as connection:
            connection.execute(
                """
                UPDATE live_list SET due_at = NULL
                WHERE telegram_user_id = ? AND due_at = ?
                """,
                (live.telegram_user_id, live.lease),
            )

    def record_live_list(
        self,
        telegram_user_id: int,
        message_id: int | None,
        shown: str | None,
        *,
        was: int | None = None,
    ) -> None:
        """What the list shows now, or None for one the user removed.

        ``was`` skips the change if another list has replaced that one meanwhile.
        """
        with self._transaction() as connection:
            if (
                was is not None
                and not connection.execute(
                    "SELECT 1 FROM live_list WHERE telegram_user_id = ? AND message_id = ?",
                    (telegram_user_id, was),
                ).fetchone()
            ):
                return
            connection.execute(
                """
                INSERT INTO live_list(telegram_user_id, message_id, shown)
                SELECT telegram_user_id, ?, ? FROM bot_user WHERE telegram_user_id = ?
                ON CONFLICT(telegram_user_id) DO UPDATE SET
                    message_id = excluded.message_id, shown = excluded.shown,
                    due_at = IIF(excluded.message_id IS NULL, NULL, due_at)
                """,
                (message_id, shown, telegram_user_id),
            )

    def retry_live_list(self, telegram_user_id: int, *, delay_seconds: float) -> None:
        due = self._clock().astimezone(UTC) + timedelta(seconds=delay_seconds)
        with self._transaction() as connection:
            connection.execute(
                "UPDATE live_list SET due_at = ? WHERE telegram_user_id = ?",
                (due.isoformat(), telegram_user_id),
            )

    def end_live_list(self, telegram_user_id: int) -> None:
        with self._transaction() as connection:
            connection.execute(
                "DELETE FROM live_list WHERE telegram_user_id = ?", (telegram_user_id,)
            )

    def cleanup(
        self, *, completed_batch_days: int, inactive_user_days: int
    ) -> tuple[int, int]:
        """Delete expired completed delivery history and inactive bot accounts."""
        now = self._clock().astimezone(UTC)
        batch_cutoff = (now - timedelta(days=completed_batch_days)).isoformat()
        user_cutoff = (now - timedelta(days=inactive_user_days)).isoformat()
        with self._transaction() as connection:
            connection.execute(
                "DELETE FROM site_session WHERE last_used_at < ?",
                ((now - SITE_SESSION_MAX_AGE).isoformat(),),
            )
            connection.execute(
                "DELETE FROM sent_alert WHERE sent_at < ?",
                ((now - ALERT_REWRITE_AGE).isoformat(),),
            )
            batches = connection.execute(
                """
                DELETE FROM notification_batch
                WHERE status = 'complete' AND completed_at < ?
                """,
                (batch_cutoff,),
            ).rowcount
            expired_users = connection.execute(
                """
                SELECT telegram_user_id FROM bot_user
                WHERE active = 0 AND inactive_at < ?
                  AND NOT EXISTS (
                      SELECT 1 FROM subscription
                      WHERE subscription.telegram_user_id = bot_user.telegram_user_id
                  )
                """,
                (user_cutoff,),
            ).fetchall()
            batch_ids = {
                batch_id
                for row in expired_users
                for batch_id in self._user_batch_ids(
                    connection, row["telegram_user_id"]
                )
            }
            users = connection.execute(
                """
                DELETE FROM bot_user
                WHERE active = 0 AND inactive_at < ?
                  AND NOT EXISTS (
                      SELECT 1 FROM subscription
                      WHERE subscription.telegram_user_id = bot_user.telegram_user_id
                  )
                """,
                (user_cutoff,),
            ).rowcount
            self._complete_empty_batches(connection, batch_ids, now.isoformat())
        return batches, users

    @staticmethod
    def _user_batch_ids(
        connection: sqlite3.Connection, telegram_user_id: int
    ) -> set[int]:
        rows = connection.execute(
            """
            SELECT batch_id FROM batch_recipient WHERE telegram_user_id = ?
            UNION
            SELECT batch_id FROM delivery WHERE telegram_user_id = ?
            """,
            (telegram_user_id, telegram_user_id),
        ).fetchall()
        return {int(row["batch_id"]) for row in rows}

    @staticmethod
    def _complete_empty_batches(
        connection: sqlite3.Connection, batch_ids: set[int], now: str
    ) -> None:
        for batch_id in batch_ids:
            remaining = connection.execute(
                "SELECT 1 FROM delivery WHERE batch_id = ? LIMIT 1", (batch_id,)
            ).fetchone()
            if remaining is None:
                connection.execute(
                    """
                    UPDATE notification_batch
                    SET status = 'complete', completed_at = COALESCE(completed_at, ?)
                    WHERE batch_id = ? AND status = 'deliverable'
                    """,
                    (now, batch_id),
                )

    @staticmethod
    def _user(row: sqlite3.Row) -> BotUser:
        return BotUser(
            row["telegram_user_id"], row["private_chat_id"], bool(row["active"])
        )

    @staticmethod
    def _target(row: sqlite3.Row) -> SubscriptionTarget:
        return SubscriptionTarget(
            row["semester"], row["course_code"], row["section_code"]
        )

    @staticmethod
    def _batch(row: sqlite3.Row) -> NotificationBatch:
        return NotificationBatch(
            row["batch_id"],
            row["semester"],
            row["previous_snapshot_id"],
            row["current_snapshot_id"],
            row["status"],
            row["channel_succeeded_at"] is not None,
        )

    @staticmethod
    def _delivery(row: sqlite3.Row) -> Delivery:
        return Delivery(
            row["delivery_id"],
            row["batch_id"],
            row["telegram_user_id"],
            row["private_chat_id"],
            row["status"],
            row["attempt_count"],
            row["next_chunk_index"],
            row["error_category"],
        )
