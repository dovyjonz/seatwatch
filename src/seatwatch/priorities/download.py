"""Refresh priority PDFs and keep per-semester archives."""

import fcntl
import io
import json
import ssl
from datetime import datetime, timedelta
from pathlib import Path
from typing import cast

import httpx

from ..config import Semester
from ..core.exceptions import FileProcessingError
from .parse import ParsedPriorities, PriorityDocument, parse_pdf


def in_registration_window(semester: Semester, now: datetime) -> bool:
    def local_time(text: str) -> datetime:
        value = datetime.fromisoformat(text)
        return value if value.tzinfo else value.replace(tzinfo=now.tzinfo)

    slots = [
        local_time(when) for group in semester.priorities.values() for when, _ in group
    ]
    deadlines = [local_time(when) for when, _ in semester.deadlines]
    return bool(
        slots and deadlines and min(slots) - timedelta(days=14) <= now <= max(deadlines)
    )


def download_pdf(url: str, ca_bundle: str | None) -> bytes:
    # Match the enrollment downloader's verified TLS and 30-second timeout.
    verify: ssl.SSLContext | bool = True
    if ca_bundle:
        if not Path(ca_bundle).is_file():
            raise FileProcessingError(
                f"data_source.ca_bundle {ca_bundle} does not exist; "
                "run scripts/fetch_registrar_ca.sh on the host"
            )
        verify = ssl.create_default_context(cafile=ca_bundle)
    with httpx.Client(verify=verify) as client:
        response = client.get(url, timeout=30.0)
        response.raise_for_status()
        return response.content


def load_latest(directory: Path) -> PriorityDocument | None:
    try:
        return cast(
            "PriorityDocument",
            json.loads((directory / "latest.json").read_text(encoding="utf-8")),
        )
    except FileNotFoundError:
        return None


def save_priorities(
    directory: Path,
    semester: str,
    parsed: ParsedPriorities,
    fetched_at: datetime,
    created_at: str | None,
    *,
    pdf: bytes | None = None,
    archived: bool = False,
) -> bool:
    document: PriorityDocument = {
        "schemaVersion": 1,
        "semester": semester,
        "fetchedAt": None if archived else fetched_at.isoformat(timespec="seconds"),
        "pdfCreatedAt": created_at,
        "programs": parsed.programs,
        "courses": parsed.courses,
    }
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / ".write.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if pdf is not None and (latest := load_latest(directory)):
            content_keys = ("schemaVersion", "semester", "programs", "courses")
            if all(latest[key] == document[key] for key in content_keys):
                return False

        stamp = fetched_at
        while True:
            prefix = stamp.strftime("%Y%m%dT%H%M%S")
            pdf_path = directory / f"{prefix}.pdf"
            archive = directory / f"{prefix}.json"
            if not pdf_path.exists() and not archive.exists():
                break
            stamp += timedelta(seconds=1)

        payload = (
            json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
        )
        pending = directory / ".latest.json.tmp"
        try:
            if pdf is not None:
                pdf_path.write_bytes(pdf)
            archive.write_text(payload, encoding="utf-8")
            pending.write_text(payload, encoding="utf-8")
            pending.replace(directory / "latest.json")
        except OSError:
            pending.unlink(missing_ok=True)
            archive.unlink(missing_ok=True)
            if pdf is not None:
                pdf_path.unlink(missing_ok=True)
            raise
    return True


def refresh_semester(
    directory: Path,
    semester: str,
    url: str,
    ca_bundle: str | None,
    now: datetime,
) -> tuple[ParsedPriorities, bool]:
    pdf = download_pdf(url, ca_bundle)
    with io.BytesIO(pdf) as source:
        parsed, created_at = parse_pdf(source)
    changed = save_priorities(directory, semester, parsed, now, created_at, pdf=pdf)
    return parsed, changed
