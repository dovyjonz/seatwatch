"""Read-only operational diagnostics and structured tooling baselines."""

from __future__ import annotations

import hashlib
import json
import platform
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import tomllib
from contextlib import closing
from pathlib import Path
from typing import Any

from telegram import Bot, ChatMemberAdministrator, ChatMemberOwner
from telegram.constants import ChatType
from telegram.error import BadRequest, Forbidden, InvalidToken

from .config import get_settings
from .data.checkpointed_state import CHECKPOINTED_SCHEMA_VERSION
from .data.database_manager import DatabaseManager
from .data.snapshot_comparator import SnapshotComparator
from .reporting.report_formatter import ReportFormatter

ROOT = Path(__file__).resolve().parents[2]
CA_EXPIRY_WARNING_DAYS = 30
_PEM_BLOCK = re.compile(
    r"-----BEGIN CERTIFICATE-----.+?-----END CERTIFICATE-----", re.DOTALL
)


def _check(name: str, status: str, message: str, **details: object) -> dict[str, Any]:
    return {"name": name, "status": status, "message": message, **details}


def _command_version(command: str, *args: str) -> str | None:
    executable = shutil.which(command)
    if executable is None:
        return None
    result = subprocess.run(
        [executable, *args],
        check=False,
        capture_output=True,
        text=True,
        timeout=10,
    )
    return (result.stdout or result.stderr).strip().splitlines()[0]


def _tool_checks(root: Path) -> list[dict[str, Any]]:
    checks = [
        _check(
            "tool:python",
            "pass",
            platform.python_version(),
            executable=sys.executable,
        )
    ]
    for command, args in (
        ("uv", ("--version",)),
        ("jj", ("--version",)),
        ("node", ("--version",)),
        ("npm", ("--version",)),
    ):
        version = _command_version(command, *args)
        checks.append(
            _check(
                f"tool:{command}",
                "pass" if version else ("warn" if command == "jj" else "fail"),
                version or "not found on PATH",
            )
        )

    node_pin = (root / ".node-version").read_text(encoding="utf-8").strip()
    installed_node = _command_version("node", "--version")
    checks.append(
        _check(
            "tool:node-pin",
            "pass" if installed_node == f"v{node_pin}" else "fail",
            f"expected v{node_pin}; found {installed_node or 'missing'}",
        )
    )
    return checks


def _configuration_checks(root: Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    required = [
        root / "settings.toml",
        root / "pyproject.toml",
        root / "uv.lock",
        root / "frontend/package.json",
        root / "frontend/package-lock.json",
    ]
    checks = [
        _check(
            f"config:{path.relative_to(root)}",
            "pass" if path.is_file() else "fail",
            "present" if path.is_file() else "missing",
        )
        for path in required
    ]
    settings: dict[str, Any] = {}
    settings_path = root / "settings.toml"
    if settings_path.is_file():
        try:
            settings = tomllib.loads(settings_path.read_text(encoding="utf-8"))
            checks.append(_check("config:settings-parse", "pass", "valid TOML"))
        except (OSError, tomllib.TOMLDecodeError) as error:
            checks.append(_check("config:settings-parse", "fail", str(error)))

    env_path = root / ".env"
    checks.append(
        _check(
            "config:.env",
            "pass" if env_path.is_file() else "warn",
            "present"
            if env_path.is_file()
            else "absent; optional integrations disabled",
        )
    )
    return checks, settings


def _writable_check(name: str, path: Path) -> dict[str, Any]:
    if path.exists() and not path.is_dir():
        return _check(
            name,
            "fail",
            "exists but is not a directory",
            path=str(path),
        )
    probe_dir = path if path.is_dir() else path.parent
    while not probe_dir.exists() and probe_dir != probe_dir.parent:
        probe_dir = probe_dir.parent
    try:
        with tempfile.NamedTemporaryFile(prefix=".doctor-", dir=probe_dir):
            pass
    except OSError as error:
        return _check(name, "fail", str(error), path=str(path))
    status = "pass" if path.exists() else "warn"
    message = "writable" if path.exists() else f"creatable under {probe_dir}"
    return _check(name, status, message, path=str(path))


def _doctor_data_dir(root: Path, settings: dict[str, Any]) -> Path:
    if root == ROOT:
        try:
            return Path(get_settings().directories.data_storage)
        except (OSError, ValueError):
            pass  # Keep local diagnostics available when settings cannot load.
    return root / settings.get("directories", {}).get("data_storage", "data")


def _database_checks(root: Path, settings: dict[str, Any]) -> list[dict[str, Any]]:
    data_dir = _doctor_data_dir(root, settings)
    databases = sorted(data_dir.glob("enrollment*.db")) if data_dir.is_dir() else []
    if not databases:
        return [_check("database:discovery", "warn", "no enrollment databases found")]

    checks: list[dict[str, Any]] = []
    for database in databases:
        try:
            display_path = str(database.relative_to(root))
        except ValueError:
            display_path = str(database)
        try:
            uri = f"{database.resolve().as_uri()}?mode=ro"
            with closing(sqlite3.connect(uri, uri=True)) as connection:
                integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
                schema_version = connection.execute("PRAGMA user_version").fetchone()[0]
                foreign_key_issues = len(
                    connection.execute("PRAGMA foreign_key_check").fetchall()
                )
            status = (
                "fail"
                if integrity != "ok" or foreign_key_issues
                else "pass"
                if schema_version == CHECKPOINTED_SCHEMA_VERSION
                else "warn"
            )
            checks.append(
                _check(
                    f"database:{display_path}",
                    status,
                    f"integrity={integrity}; schema={schema_version}; "
                    f"foreign_key_issues={foreign_key_issues}",
                    path=display_path,
                    integrity=integrity,
                    schema_version=schema_version,
                    expected_schema_version=CHECKPOINTED_SCHEMA_VERSION,
                    foreign_key_issues=foreign_key_issues,
                )
            )
        except sqlite3.Error as error:
            checks.append(_check(f"database:{display_path}", "fail", str(error)))
    return checks


def _ca_bundle_checks(root: Path, settings: dict[str, Any]) -> list[dict[str, Any]]:
    """Warn when a certificate in the pinned ``ca_bundle`` expires soon."""
    configured = settings.get("data_source", {}).get("ca_bundle")
    if not configured:
        return []
    bundle = root / configured
    name = "tls:ca_bundle"
    if not bundle.is_file():
        return [_check(name, "warn", "configured ca_bundle file is missing")]
    openssl = shutil.which("openssl")
    if openssl is None:
        return [_check(name, "warn", "openssl not found; expiry not checked")]
    blocks = _PEM_BLOCK.findall(bundle.read_text(encoding="utf-8", errors="replace"))
    if not blocks:
        return [_check(name, "fail", "ca_bundle contains no certificates")]

    window = CA_EXPIRY_WARNING_DAYS * 86400
    expiring: list[str] = []
    for index, block in enumerate(blocks, start=1):
        result = subprocess.run(
            [openssl, "x509", "-noout", "-enddate", "-checkend", str(window)],
            input=block,
            check=False,
            capture_output=True,
            text=True,
            timeout=10,
        )
        if result.returncode not in (0, 1):
            return [_check(name, "fail", f"certificate {index} is not valid PEM")]
        if result.returncode == 1:
            enddate = next(
                (
                    line.removeprefix("notAfter=")
                    for line in result.stdout.splitlines()
                    if line.startswith("notAfter=")
                ),
                "unknown",
            )
            expiring.append(f"#{index} (notAfter {enddate})")
    if expiring:
        return [
            _check(
                name,
                "warn",
                f"expires within {CA_EXPIRY_WARNING_DAYS} days: {', '.join(expiring)}; "
                "re-run scripts/fetch_registrar_ca.sh",
            )
        ]
    return [
        _check(
            name,
            "pass",
            f"{len(blocks)} certificate(s); none expire within "
            f"{CA_EXPIRY_WARNING_DAYS} days",
        )
    ]


def build_doctor_report(root: Path = ROOT) -> dict[str, Any]:
    """Collect bounded diagnostics without printing secrets or mutating databases."""
    checks = _tool_checks(root)
    config_checks, settings = _configuration_checks(root)
    checks.extend(config_checks)

    directories = settings.get("directories", {})
    for key in ("data_storage", "raw_downloads", "text_reports", "logs"):
        configured = directories.get(key)
        if configured:
            checks.append(_writable_check(f"path:{key}", root / configured))
    checks.append(_writable_check("path:generated-site", root / "frontend/public"))

    frontend_bin = root / "frontend/node_modules/.bin"
    for tool in ("vite", "playwright"):
        executable = frontend_bin / tool
        checks.append(
            _check(
                f"frontend:{tool}",
                "pass" if executable.is_file() else "fail",
                "installed" if executable.is_file() else "run npm ci --prefix frontend",
            )
        )

    checks.extend(_ca_bundle_checks(root, settings))
    checks.extend(_database_checks(root, settings))
    counts = {
        status: sum(check["status"] == status for check in checks)
        for status in ("pass", "warn", "fail")
    }
    return {
        "format": 1,
        "ok": counts["fail"] == 0,
        "summary": counts,
        "checks": checks,
        "active_term": _active_term_status(_doctor_data_dir(root, settings)),
    }


def _active_term_status(data_dir: Path) -> dict[str, Any] | None:
    freshest = None
    for semester, path in DatabaseManager.get_semester_databases(str(data_dir)).items():
        try:
            db = DatabaseManager(db_path=str(path), semester=semester, read_only=True)
            last_seen = db.get_latest_snapshot_last_seen_at()
            if last_seen and (freshest is None or last_seen > freshest[0]):
                freshest = last_seen, db
        except sqlite3.Error:
            continue  # The integrity checks report the database error.
        except FileNotFoundError:
            continue
    if freshest is None:
        return None

    last_seen, db = freshest
    latest_id = db.get_latest_snapshot_id()
    if latest_id is None:
        return None
    latest = db.get_snapshot_data(latest_id)
    if latest is None:
        return None
    reported_id = db.get_last_reported_snapshot_id()
    reported = db.get_snapshot_data(reported_id) if reported_id else None
    baseline_id = reported_id or db.get_first_snapshot_id()
    waiting = False
    if baseline_id is not None and baseline_id != latest_id:
        baseline = reported or db.get_snapshot_data(baseline_id)
        if baseline:
            comparison = SnapshotComparator().compare_snapshots(latest, baseline)
            waiting = ReportFormatter().has_reportable_changes(comparison)
    return {
        "term": latest.semester,
        "last_successful_poll": last_seen,
        "last_changed_snapshot": latest.timestamp,
        "last_reported_snapshot": reported.timestamp if reported else None,
        "changes_waiting": waiting,
    }


async def check_telegram_posting() -> tuple[int, str]:
    """Check channel permissions using only read-only Telegram methods."""
    missing_channel = "Telegram channel unavailable. Check TELEGRAM_CHAT_ID."
    missing_rights = "The bot cannot post. Grant it permission to post in the channel."
    try:
        settings = get_settings()
        token, channel = settings.telegram_bot_token, settings.telegram_chat_id
        if channel is None:
            return 2, missing_channel
        if token is None:
            return 1, "Telegram bot token missing. Set TELEGRAM_BOT_TOKEN."
        # Entering the context calls getMe and caches the bot's identity.
        async with Bot(token=token.get_secret_value()) as bot:
            try:
                chat = await bot.get_chat(channel.get_secret_value())
            except BadRequest:
                return 2, missing_channel
            if chat.type != ChatType.CHANNEL:
                return 2, missing_channel
            try:
                member = await bot.get_chat_member(chat.id, bot.id)
            except BadRequest:
                return 3, missing_rights
            if isinstance(member, ChatMemberOwner) or (
                isinstance(member, ChatMemberAdministrator) and member.can_post_messages
            ):
                return 0, "The bot can post in the Telegram channel."
            return 3, missing_rights
    except Forbidden:
        return 3, missing_rights
    except InvalidToken:
        return 1, "Telegram rejected the bot token. Check TELEGRAM_BOT_TOKEN."
    except Exception:
        return (
            1,
            "Could not check Telegram posting permissions. Check the connection and configuration.",
        )


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(payload: dict[str, Any], output: Path) -> None:
    """Write a stable JSON representation to a requested artifact path."""
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n")
