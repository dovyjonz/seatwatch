"""Tests for doctor diagnostics."""

from __future__ import annotations

import shutil
import sqlite3
import subprocess
from contextlib import closing
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from pydantic import SecretStr
from telegram import ChatMemberAdministrator
from telegram.error import BadRequest, NetworkError

from seatwatch.data.checkpointed_state import CHECKPOINTED_SCHEMA_VERSION
from seatwatch.data.database_manager import DatabaseManager
from seatwatch.main import create_parser, handle_doctor_command
from seatwatch.operational import (
    _ca_bundle_checks,
    _database_checks,
    build_doctor_report,
)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("state", "exit_code", "message"),
    [
        ("allowed", 0, "The bot can post in the Telegram channel."),
        ("missing", 2, "Telegram channel unavailable. Check TELEGRAM_CHAT_ID."),
        (
            "denied",
            3,
            "The bot cannot post. Grant it permission to post in the channel.",
        ),
        (
            "offline",
            1,
            "Could not check Telegram posting permissions. Check the connection and configuration.",
        ),
    ],
)
async def test_telegram_doctor(state, exit_code, message, capsys, make_settings):
    token, channel_id, bot_id, title = (
        "123:private-token",
        -1001234567890,
        123456789,
        "Private title",
    )
    settings = make_settings(
        telegram_bot_token=SecretStr(token),
        telegram_chat_id=SecretStr(str(channel_id)),
    )
    bot = MagicMock(id=bot_id)
    bot.get_chat = AsyncMock(
        return_value=MagicMock(type="channel", id=channel_id, title=title)
    )
    bot.get_chat_member = AsyncMock(
        return_value=MagicMock(
            spec=ChatMemberAdministrator, can_post_messages=state == "allowed"
        )
    )
    if state == "missing":
        bot.get_chat.side_effect = BadRequest(f"Chat not found: {channel_id}")
    if state == "offline":
        bot.get_chat.side_effect = NetworkError(
            f"{token} {channel_id} {bot_id} {title}"
        )

    args = create_parser().parse_args(["doctor", "--telegram"])
    with (
        patch("seatwatch.operational.get_settings", return_value=settings),
        patch("seatwatch.operational.Bot") as bot_class,
    ):
        bot_class.return_value.__aenter__.return_value = bot
        assert await handle_doctor_command(args) == exit_code

    captured = capsys.readouterr()
    assert captured.out.strip() == message
    assert captured.err == ""
    for secret in (token, str(channel_id), str(bot_id), title):
        assert secret not in captured.out + captured.err
    bot.get_chat.assert_awaited_once_with(str(channel_id))
    if state in {"allowed", "denied"}:
        bot.get_chat_member.assert_awaited_once_with(channel_id, bot_id)
    bot.send_message.assert_not_called()


def test_doctor_shows_active_term_status(tmp_path, previous_snapshot, current_snapshot):
    _write_required_inputs(tmp_path)
    db = DatabaseManager(
        db_path=str(tmp_path / "data/enrollment_spring_2024.db"),
        semester="Spring 2024",
    )
    baseline = db.store_enrollment_snapshot(previous_snapshot)
    db.add_reporting_log(baseline.snapshot_id, changes_were_found=False)
    latest = db.store_enrollment_snapshot(current_snapshot)
    db.record_unchanged_observation("2024-01-15 10:45:00")

    assert build_doctor_report(tmp_path)["active_term"] == {
        "term": "Spring 2024",
        "last_successful_poll": "2024-01-15 10:45:00",
        "last_changed_snapshot": current_snapshot.timestamp,
        "last_reported_snapshot": previous_snapshot.timestamp,
        "changes_waiting": True,
    }
    db.add_reporting_log(latest.snapshot_id, changes_were_found=True)
    assert build_doctor_report(tmp_path)["active_term"]["changes_waiting"] is False


def _write_required_inputs(root: Path) -> None:
    (root / "frontend/node_modules/.bin").mkdir(parents=True)
    (root / "data").mkdir()
    (root / ".node-version").write_text("24.18.0\n", encoding="utf-8")
    (root / ".python-version").write_text("3.13.5\n", encoding="utf-8")
    (root / "settings.toml").write_text(
        '[directories]\ndata_storage = "data"\nlogs = "logs"\n',
        encoding="utf-8",
    )
    for relative in (
        "pyproject.toml",
        "uv.lock",
        "frontend/package.json",
        "frontend/package-lock.json",
    ):
        path = root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("{}\n", encoding="utf-8")
    for tool in ("vite", "playwright"):
        (root / f"frontend/node_modules/.bin/{tool}").touch()


def test_database_diagnostics_report_integrity_and_schema(tmp_path: Path):
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    database = DatabaseManager(
        db_path=str(data_dir / "enrollment_fall_2026.db"),
        semester="Fall 2026",
    )

    checks = _database_checks(tmp_path, {"directories": {"data_storage": "data"}})

    assert database.db_path.exists()
    assert checks[0]["status"] == "pass"
    assert checks[0]["integrity"] == "ok"
    assert checks[0]["schema_version"] == CHECKPOINTED_SCHEMA_VERSION


def test_database_diagnostics_fail_for_corrupt_database(tmp_path: Path):
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    (data_dir / "enrollment_bad.db").write_bytes(b"not sqlite")

    checks = _database_checks(tmp_path, {"directories": {"data_storage": "data"}})

    assert checks[0]["status"] == "fail"


@pytest.mark.parametrize(
    ("schema_version", "status"), [(3, "pass"), (2, "warn"), (99, "warn")]
)
def test_database_diagnostics_recognize_expected_schema(
    tmp_path: Path, schema_version: int, status: str
):
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    database = DatabaseManager(db_path=str(data_dir / "enrollment_fall_2026.db"))
    with closing(sqlite3.connect(database.db_path)) as connection:
        connection.execute(f"PRAGMA user_version = {schema_version}")

    check = _database_checks(tmp_path, {})[0]

    assert check["status"] == status
    assert check["expected_schema_version"] == 3


def test_doctor_report_summarizes_failures(tmp_path: Path):
    _write_required_inputs(tmp_path)
    with patch(
        "seatwatch.operational._tool_checks",
        return_value=[{"name": "tool:test", "status": "fail", "message": "missing"}],
    ):
        report = build_doctor_report(tmp_path)

    assert report["ok"] is False
    assert report["summary"]["fail"] == 1


def test_doctor_report_warns_when_jj_is_missing(tmp_path: Path, monkeypatch):
    _write_required_inputs(tmp_path)
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for tool, version in {"node": "v24.18.0", "uv": "0.11.0", "npm": "11.0.0"}.items():
        executable = bin_dir / tool
        executable.write_text(f"#!/bin/sh\necho {version}\n", encoding="utf-8")
        executable.chmod(0o755)
    monkeypatch.setenv("PATH", str(bin_dir))

    report = build_doctor_report(tmp_path)

    assert report["ok"] is True
    (jj_check,) = [check for check in report["checks"] if check["name"] == "tool:jj"]
    assert jj_check["status"] == "warn"
    assert jj_check["message"] == "not found on PATH"


def test_schema_version_is_stored_in_new_databases(tmp_path: Path):
    database = DatabaseManager(db_path=str(tmp_path / "schema.db"))

    with sqlite3.connect(database.db_path) as connection:
        version = connection.execute("PRAGMA user_version").fetchone()[0]

    assert version == CHECKPOINTED_SCHEMA_VERSION


def _make_cert(directory: Path, days: int) -> str:
    key, cert = directory / "k.pem", directory / "c.pem"
    subprocess.run(
        [
            "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", str(key), "-out", str(cert), "-subj", "/CN=test-ca",
            "-days", str(days),
        ],
        check=True,
        capture_output=True,
    )  # fmt: skip
    return cert.read_text(encoding="utf-8")


@pytest.mark.skipif(shutil.which("openssl") is None, reason="openssl required")
def test_ca_bundle_expiry_warning(tmp_path: Path):
    settings = {"data_source": {"ca_bundle": "bundle.pem"}}

    assert _ca_bundle_checks(tmp_path, {}) == []

    (tmp_path / "bundle.pem").write_text(_make_cert(tmp_path, 5), encoding="utf-8")
    (soon,) = _ca_bundle_checks(tmp_path, settings)
    assert soon["status"] == "warn"
    assert "fetch_registrar_ca.sh" in soon["message"]

    (tmp_path / "bundle.pem").write_text(_make_cert(tmp_path, 365), encoding="utf-8")
    (fine,) = _ca_bundle_checks(tmp_path, settings)
    assert fine["status"] == "pass"

    (tmp_path / "bundle.pem").write_text("not a cert\n", encoding="utf-8")
    (bad,) = _ca_bundle_checks(tmp_path, settings)
    assert bad["status"] == "fail"
