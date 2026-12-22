"""Extract and apply a live forecast using only the frozen file and SQLite."""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from datetime import datetime, timedelta
from math import exp, log
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TYPE_CHECKING, NamedTuple

from seatwatch.config import get_settings, get_timezone
from seatwatch.data.checkpointed_state import (
    CHECKPOINTED_SCHEMA_VERSION,
    CheckpointedStateStore,
)
from seatwatch.registration import get_priority_milestones
from seatwatch.website.config import semester_to_slug

from . import OPENING, SLOTS
from .read import LIVE_SCHEMA_VERSION, forecast_path, live_forecast_path, load_forecast
from .timeline import SECTION_CHANGES

if TYPE_CHECKING:
    from seatwatch.config import Settings
    from seatwatch.models import EnrollmentSnapshot

UPDATE_DELAY = timedelta(minutes=30)
POLL_DELAY = timedelta(minutes=20)
FEATURE_NAMES = (
    "l_fill",
    "l_gain",
    "l_cap_change",
    "l_full",
    "l_sib_full",
    "l_course_fill",
)
PAIRS = tuple(
    (opened, later)
    for index, opened in enumerate((OPENING, *SLOTS))
    for later in SLOTS[index:]
)


class LiveFeatures(NamedTuple):
    values: tuple[float, ...]
    siblings_full: int
    siblings: int


def registration_slots(semester: str, settings: Settings) -> dict[str, datetime]:
    """Every opening of a semester as a registrar wall time, in time order."""
    timezone = get_timezone(settings)
    slots = {}
    for item in get_priority_milestones(semester, settings=settings):
        if item["label"].startswith("_"):
            continue  # hidden: speeds up polling only
        slot = f"P{item['priority']}"
        if item["label"] != "ALL":
            slot += f" {item['label']}"
        slots[slot] = (
            datetime.fromisoformat(item["time"])
            .astimezone(timezone)
            .replace(tzinfo=None)
        )
    return dict(sorted(slots.items(), key=lambda entry: entry[1]))


def configured_slots(semester: str, settings: Settings) -> dict[str, datetime]:
    """The openings the forecast covers."""
    slots = registration_slots(semester, settings)
    return {slot: at for slot, at in slots.items() if slot in (OPENING, *SLOTS)}


def active_slot(
    slots: dict[str, datetime], now: datetime
) -> tuple[str, datetime] | None:
    return next(
        ((slot, starts) for slot, starts in reversed(slots.items()) if starts <= now),
        None,
    )


def snapshot_index(store: CheckpointedStateStore) -> dict[datetime, int]:
    with store.connection() as connection:
        version = connection.execute("PRAGMA user_version").fetchone()[0]
        if version != CHECKPOINTED_SCHEMA_VERSION:
            raise ValueError(
                f"{store.path}: expected an enrollment "
                f"v{CHECKPOINTED_SCHEMA_VERSION} database"
            )
        return {
            datetime.fromisoformat(row["observed_at"]): row["snapshot_id"]
            for row in connection.execute(
                "SELECT snapshot_id, observed_at FROM state_snapshot ORDER BY sequence_no"
            )
        }


type SectionKey = tuple[str, str]


class SectionBaseline(NamedTuple):
    capacity: int
    enrollment: int


def pre_registration(
    store: CheckpointedStateStore, index: dict[datetime, int], opens: datetime
) -> dict[SectionKey, SectionBaseline]:
    cutoff = opens - timedelta(minutes=1)
    before = max((t for t in index if t < cutoff), default=None)
    if before is None:
        return {}
    # The frozen model uses the last positive-capacity observation of each
    # section. Keep that baseline even if the section temporarily disappears.
    query = (
        SECTION_CHANGES
        + """
        , ranked AS (
            SELECT section_id, enr, cap,
                   ROW_NUMBER() OVER (PARTITION BY section_id ORDER BY sequence_no DESC) AS rank
            FROM changes
            WHERE cap > 0 AND sequence_no <= (
                SELECT sequence_no FROM state_snapshot WHERE snapshot_id = ?
            )
        )
        SELECT course_code, section_code, enr, cap
        FROM ranked JOIN section_catalog USING (section_id)
        JOIN course_catalog USING (course_id)
        WHERE rank = 1
    """
    )
    with store.connection() as connection:
        initial = {
            (row["course_code"], row["section_code"]): SectionBaseline(
                row["cap"], row["enr"]
            )
            for row in connection.execute(query, (index[before],))
        }
        if cutoff in index:
            # Research gain uses the observation at or before the cutoff.
            for row in connection.execute(query, (index[cutoff],)):
                key = row["course_code"], row["section_code"]
                if key in initial:
                    initial[key] = SectionBaseline(initial[key].capacity, row["enr"])
    return initial


def live_features(
    snapshot: EnrollmentSnapshot,
    baseline: dict[SectionKey, SectionBaseline],
) -> dict[SectionKey, LiveFeatures]:
    # Include all current siblings, even if they were added after the freeze.
    siblings = defaultdict(list)
    for code, course in snapshot.courses.items():
        for sec, section in course.sections.items():
            if section.capacity > 0:
                siblings[(code.split("/")[0].strip(), section.section_type)].append(
                    (code, sec, section)
                )

    result = {}
    for group in siblings.values():
        fills = [section.enrollment / section.capacity for _, _, section in group]
        full = sum(fill >= 1 for fill in fills)
        mean = sum(fills) / len(fills)
        for (code, sec, section), fill in zip(group, fills, strict=True):
            initial = baseline.get((code, sec))
            if initial is None:
                continue
            if initial.capacity <= 0:
                continue
            values = (
                fill,
                (section.enrollment - initial.enrollment) / section.capacity,
                section.capacity / initial.capacity - 1,
                float(fill >= 1),
                full / len(group),
                mean,
            )
            result[code, sec] = LiveFeatures(values, full, len(group))
    return result


def live_logit(p: float) -> float:
    # The deployed frozen file stores probabilities to two decimal places.
    p = min(1 - 1e-6, max(1e-6, round(p, 2)))
    return log(p / (1 - p))


def live_probability(
    p: float, features: LiveFeatures, coefficients: list[float]
) -> float:
    score = coefficients[0] + sum(
        value * weight
        for value, weight in zip(
            (live_logit(p), *features.values), coefficients[1:], strict=True
        )
    )
    tail = exp(-abs(score))
    return round(1 / (1 + tail) if score >= 0 else tail / (1 + tail), 2)


def run_live(semester: str, *, now: datetime | None = None) -> None:
    settings = get_settings()
    timezone = get_timezone(settings)
    now = now or datetime.now(timezone)
    if now.tzinfo is not None:
        now = now.astimezone(timezone)
    local_now = now.replace(tzinfo=None)
    slots = configured_slots(semester, settings)
    active = active_slot(slots, local_now)
    if active is None:
        raise ValueError(f"{semester}: no registration slot has opened")
    slot, starts = active
    if slot == next(reversed(slots)):
        raise ValueError(f"{semester}: the last registration slot has opened")
    if local_now < starts + UPDATE_DELAY:
        raise ValueError(f"{semester}: wait until 30 minutes after {slot} opened")

    root = Path(settings.directories.data_storage)
    slug = semester_to_slug(semester)
    frozen_path = forecast_path(root, slug)
    forecast = load_forecast(frozen_path, semester)
    coefficients = {
        target: weights
        for target, weights in forecast.get("live", {}).get(slot, {}).items()
        if target in slots and slots[target] > starts
    }
    store = CheckpointedStateStore(
        root / f"enrollment_{slug.replace('-', '_')}.db",
        initialize=False,
        read_only=True,
    )
    index = snapshot_index(store)
    if not index:
        raise ValueError(f"{semester}: no enrollment snapshots")
    snapshot_at = max(index)
    courses = {}
    if coefficients:
        snapshot = store.reconstruct_snapshot(index[snapshot_at])
        baseline = pre_registration(store, index, slots[OPENING])
        features = live_features(snapshot, baseline)
        for code, course in forecast["courses"].items():
            sections = {}
            for sec, section in course["sections"].items():
                if (facts := features.get((code, sec))) is not None:
                    sections[sec] = {
                        "p": {
                            target: live_probability(
                                section["p"][SLOTS.index(target)], facts, weights
                            )
                            for target, weights in coefficients.items()
                        },
                        "fill": facts.values[0],
                        "sibFull": facts.siblings_full,
                        "siblings": facts.siblings,
                    }
            if sections:
                courses[code] = sections
    as_of = snapshot_at.replace(tzinfo=timezone).isoformat()
    payload = {
        "schemaVersion": LIVE_SCHEMA_VERSION,
        "semester": semester,
        "forecastBuiltAt": forecast["builtAt"],
        "asOf": {"slot": slot, "snapshotAt": as_of},
        "courses": courses,
    }
    encoded = json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    ).encode()
    digest = hashlib.sha256(encoded).hexdigest()
    path = live_forecast_path(root, slug)
    archive_dir = path.parent / "live" / slug
    archive_dir.mkdir(parents=True, exist_ok=True)
    # A single snapshot can cover more than one slot when enrollment is unchanged.
    archive = archive_dir / f"{as_of}-{slot.replace(' ', '-')}.json"
    with TemporaryDirectory(dir=archive_dir) as directory:
        staged = Path(directory)
        (staged / "archive.json").write_bytes(encoded)
        (staged / "digest").write_text(f"{digest}  {archive.name}\n", encoding="utf-8")
        (staged / "latest.json").write_bytes(encoded)
        (staged / "archive.json").replace(archive)
        (staged / "digest").replace(archive.with_suffix(".sha256"))
        (staged / "latest.json").replace(path)
    print(f"{semester}: used {slot} at {as_of}, {len(coefficients)} live slot models")
    print(f"{digest}  {path}")
