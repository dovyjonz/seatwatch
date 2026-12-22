"""Checksum computation for incremental website updates."""

import hashlib
import json
from pathlib import Path
from typing import Any

from seatwatch.config import get_settings
from seatwatch.data.database_manager import DatabaseManager
from seatwatch.forecast.read import (
    forecast_path,
    live_forecast_path,
    priority_directory,
)

from . import static_manifest, tags
from .config import (
    OUTPUT_DIR,
    get_configured_semesters,
    get_milestones,
    semester_to_slug,
)
from .updates import updates_log

CHECKSUMS_FILE = OUTPUT_DIR / ".checksums.json"


def _file_hash(path: Path) -> str:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except FileNotFoundError:
        return ""


def compute_semester_hash(
    semester: str,
    *,
    publication_semesters: list[str],
    database: DatabaseManager | None = None,
    milestones: list[dict[str, Any]] | None = None,
    archived: bool = False,
    offered_terms: dict[str, frozenset[str]] | None = None,
) -> str:
    """
    Compute a hash representing everything a semester's pages are built from.

    Combines the snapshot count and last snapshot timestamp with the semester's
    milestones, archived state, published term menu, and publication schemas,
    so their changes regenerate the pages even when no snapshot changed.
    Counting snapshots is fast and avoids loading all enrollment data.

    Call this before reading the data being published: a snapshot stored while
    the build runs then makes the next run regenerate instead of being recorded
    as already published.
    """
    db = database or DatabaseManager(semester=semester)
    with db.get_connection() as conn:
        row = conn.execute(
            "SELECT count(*), max(observed_at) FROM state_snapshot"
        ).fetchone()
        snapshot_count = row[0] if row else 0
        last_timestamp = row[1] if row else "none"

    if milestones is None:
        milestones = get_milestones(semester)
    milestone_state = json.dumps(milestones, sort_keys=True, separators=(",", ":"))
    published_ids = [semester_to_slug(label) for label in publication_semesters]
    data_root = Path(get_settings().directories.data_storage)
    slug = semester_to_slug(semester)
    priorities_hash = _file_hash(priority_directory(data_root, slug) / "latest.json")
    tag_inputs = (
        [
            tags.TAGS_SCHEMA_VERSION,
            *(
                (path.name, _file_hash(path))
                for path in sorted(tags.TABLES.iterdir())
                if path.suffix in {".csv", ".toml"}
            ),
        ]
        if priorities_hash
        else []
    )
    hash_input = (
        f"{semester}:{snapshot_count}:{last_timestamp}:"
        f"{'archived' if archived else 'current'}:{milestone_state}:"
        f"{json.dumps(published_ids, separators=(',', ':'))}:"
        f"{static_manifest.SUMMARY_SCHEMA_VERSION}:"
        f"{static_manifest.DEPARTMENT_SCHEMA_VERSION}:"
        f"{static_manifest.MANIFEST_VERSION}:"
        f"{static_manifest.COURSE_INDEX_SCHEMA_VERSION}:"
        f"{static_manifest.PUBLICATION_REVISION}:"
        f"{_file_hash(forecast_path(data_root, slug))}:"
        f"{priorities_hash}:"
        f"{_file_hash(live_forecast_path(data_root, slug))}:"
        f"{_file_hash(updates_log(data_root, slug))}"
    )
    if offered_terms:
        hash_input += json.dumps(
            {term: sorted(codes) for term, codes in offered_terms.items()},
            sort_keys=True,
            separators=(",", ":"),
        )
    if tag_inputs:
        hash_input += json.dumps(tag_inputs, separators=(",", ":"))
    return hashlib.md5(hash_input.encode()).hexdigest()[:12]


def load_checksums(checksums_file: Path | None = None) -> dict[str, str]:
    """Load stored checksums from file."""
    checksums_file = checksums_file or CHECKSUMS_FILE
    if not checksums_file.exists():
        return {}
    try:
        return json.loads(checksums_file.read_text())
    except (json.JSONDecodeError, OSError):
        return {}


def save_checksums(
    checksums: dict[str, str], checksums_file: Path | None = None
) -> None:
    """Save checksums to file."""
    checksums_file = checksums_file or CHECKSUMS_FILE
    checksums_file.parent.mkdir(parents=True, exist_ok=True)
    content = json.dumps(checksums, indent=2)
    if checksums_file.is_file() and checksums_file.read_text() == content:
        return
    checksums_file.write_text(content)


def get_semesters_needing_update(
    force: bool = False,
    checksums_file: Path | None = None,
    *,
    semesters: list[str] | None = None,
    offered_terms: dict[str, frozenset[str]] | None = None,
) -> list[str]:
    """
    Determine which semesters need their pages regenerated.

    Args:
        force: If True, return all semesters regardless of checksums

    Returns:
        List of semester names needing update
    """
    candidates = semesters if semesters is not None else get_configured_semesters()
    if force:
        return list(candidates)

    stored = load_checksums(checksums_file or CHECKSUMS_FILE)
    needs_update = []

    for position, semester in enumerate(candidates):
        # Candidates are newest first; every semester but the newest is archived.
        current_hash = compute_semester_hash(
            semester,
            publication_semesters=candidates,
            archived=position > 0,
            offered_terms=offered_terms,
        )
        stored_hash = stored.get(semester)

        if current_hash != stored_hash:
            needs_update.append(semester)

    return needs_update


def update_checksum(
    semester: str, checksum: str, checksums_file: Path | None = None
) -> None:
    """Record the checksum computed before a semester's data was read."""
    checksums_file = checksums_file or CHECKSUMS_FILE
    checksums = load_checksums(checksums_file)
    checksums[semester] = checksum
    save_checksums(checksums, checksums_file)
