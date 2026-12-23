"""Read and interpret pre-registration forecasts without training dependencies."""

from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from ..priorities.download import load_latest
from ..priorities.rules import (
    CourseRules,
    RoundResult,
    combined_course_rules,
    course_aliases,
    resolve_course_code,
    tiers_digest,
)
from . import OPENING, SLOTS

FORECAST_SCHEMA_VERSION = 1
LIVE_SCHEMA_VERSION = 1
REASON_ORDER = ("live", "history", "new", "seats", "demand", "priority", "popular")

Verdict = Literal[
    "permission only", "not open to you", "likely open", "risky", "likely full"
]


def _probability(value: Any) -> bool:
    return type(value) in (int, float) and 0 <= value <= 1


def _nonnegative_number(value: Any) -> bool:
    return type(value) in (int, float) and 0 <= value <= 2**53 - 1


def _valid_reason(fact: Any) -> bool:
    if not isinstance(fact, dict) or not isinstance(fact.get("code"), str):
        return False
    match fact["code"]:
        case "history":
            term = fact.get("term")
            return (
                isinstance(term, str)
                and bool(term.strip())
                and fact.get("match") in ("instructor", "course")
                and fact.get("fullBy") in (None, OPENING, *SLOTS)
                and all(isinstance(fact.get(key, ""), str) for key in ("as", "prof"))
            )
        case "seats":
            cap = fact.get("cap")
            return (
                _nonnegative_number(cap)
                and int(cap) == cap
                and _nonnegative_number(fact.get("prevCap"))
            )
        case "new":
            level = fact.get("level")
            return isinstance(fact.get("dept", ""), str) and (
                level is None or (_nonnegative_number(level) and level % 100 == 0)
            )
        case "popular":
            return isinstance(fact.get("prof", ""), str) and _probability(
                fact.get("share")
            )
        case _:
            return True


def validate_forecast(value: Any, semester: str) -> dict[str, Any]:
    """Validate the schema shared by the raw forecast and the published blob."""
    if (
        not isinstance(value, dict)
        or type(value.get("schemaVersion")) not in (int, float)
        or value["schemaVersion"] != FORECAST_SCHEMA_VERSION
    ):
        raise ValueError("Unsupported forecast schema version")
    if value.get("semester") != semester:
        raise ValueError("Forecast semester does not match")
    for field in ("builtAt", "model"):
        if not isinstance(value.get(field), str) or not value[field]:
            raise ValueError(f"Invalid forecast {field}")

    thresholds = value.get("thresholds")
    if not isinstance(thresholds, dict) or not _probability(thresholds.get("fillsBy")):
        raise ValueError("Invalid forecast thresholds.fillsBy")
    for number in ("1", "2", "3"):
        cuts = thresholds.get(number)
        if (
            not isinstance(cuts, list)
            or len(cuts) != 2
            or not _probability(cuts[0])
            or not (
                (number == "1" and cuts[1] is None)
                or (_probability(cuts[1]) and cuts[0] <= cuts[1])
            )
        ):
            raise ValueError(f"Invalid forecast thresholds.{number}")

    if value.get("slots") != list(SLOTS):
        raise ValueError("Invalid forecast slots")
    programs = value.get("programs")
    if not isinstance(programs, dict) or any(
        not isinstance(majors, list)
        or not all(isinstance(major, str) for major in majors)
        for majors in programs.values()
    ):
        raise ValueError("Invalid forecast programs")
    courses = value.get("courses")
    if not isinstance(courses, dict):
        raise ValueError("Invalid forecast courses")  # noqa: TRY004
    for code, course in courses.items():
        if (
            not isinstance(course, dict)
            or not isinstance(course.get("sections"), dict)
            or any(
                type(course.get(key)) is not bool for key in ("permission", "changed")
            )
            or type(course.get("tiersChanged", False)) is not bool
        ):
            raise ValueError(f"Invalid forecast course {code}")
        for key in ("p1", "p2"):
            counts = course.get(key)
            if (
                not isinstance(counts, list)
                or len(counts) != 4
                or any(
                    not _nonnegative_number(count) or int(count) != count
                    for count in counts
                )
            ):
                raise ValueError(f"Invalid forecast {code}.{key}")
        for section_code, section in course["sections"].items():
            if (
                not isinstance(section, dict)
                or not isinstance(section.get("p"), list)
                or len(section["p"]) != len(SLOTS)
                or not all(map(_probability, section["p"]))
                or not isinstance(section.get("reasons"), list)
                or not all(map(_valid_reason, section["reasons"]))
            ):
                raise ValueError(f"Invalid forecast section {code} {section_code}")
    return value


def live_forecast_path(root: Path, slug: str) -> Path:
    return root / "forecasts" / f"{slug}.live.json"


def validate_live_forecast(value: Any, semester: str) -> dict[str, Any]:
    if (
        not isinstance(value, dict)
        or type(value.get("schemaVersion")) is not int
        or value["schemaVersion"] != LIVE_SCHEMA_VERSION
        or value.get("semester") != semester
        or not isinstance(value.get("forecastBuiltAt"), str)
        or not value["forecastBuiltAt"]
        or not isinstance(value.get("courses"), dict)
    ):
        raise ValueError("Invalid live forecast")
    as_of = value.get("asOf")
    slots = (OPENING, *SLOTS)
    if not isinstance(as_of, dict) or as_of.get("slot") not in slots[:-1]:
        raise ValueError("Invalid live forecast slot")
    timestamp = as_of.get("snapshotAt")
    if (
        not isinstance(timestamp, str)
        or datetime.fromisoformat(timestamp).tzinfo is None
    ):
        raise ValueError("Invalid live forecast snapshot time")
    later = slots[slots.index(as_of["slot"]) + 1 :]
    for sections in value["courses"].values():
        if not isinstance(sections, dict):
            raise ValueError("Invalid live forecast courses")  # noqa: TRY004
        for section in sections.values():
            if (
                not isinstance(section, dict)
                or not _nonnegative_number(section.get("fill"))
                or type(section.get("sibFull")) is not int
                or type(section.get("siblings")) is not int
                or not 0 <= section["sibFull"] <= section["siblings"] < 2**53
                or section["siblings"] == 0
                or not isinstance(section.get("p"), dict)
                or not section["p"]
                or not all(
                    slot in later and _probability(p)
                    for slot, p in section["p"].items()
                )
            ):
                raise ValueError("Invalid live forecast section")
    return value


def load_live_forecast(path: Path, semester: str) -> dict[str, Any] | None:
    try:
        return validate_live_forecast(json.loads(path.read_bytes()), semester)
    except FileNotFoundError:
        return None


def apply_live_forecast(
    forecast: dict[str, Any], live: dict[str, Any] | None
) -> dict[str, Any]:
    if live is None or live["forecastBuiltAt"] != forecast["builtAt"]:
        return forecast
    for code, sections in live["courses"].items():
        if course := forecast["courses"].get(code):
            for sec, update in sections.items():
                if section := course["sections"].get(sec):
                    section["live"] = update
                    forecast["asOf"] = live["asOf"]
    return forecast


def forecast_timestamp_text(forecast: dict[str, Any]) -> str:
    if as_of := forecast.get("asOf"):
        snapshot = datetime.fromisoformat(as_of["snapshotAt"])
        return f"Updated {snapshot.day} {snapshot:%b %H:%M}"
    built = datetime.fromisoformat(forecast["builtAt"])
    return f"Forecast from {built.day} {built:%b}"


def forecast_path(root: Path, slug: str) -> Path:
    return root / "forecasts" / f"{slug}.json"


def priority_directory(root: Path, slug: str) -> Path:
    return root / "priorities" / slug


def tiers_changed(course: dict[str, Any], live_rules: CourseRules) -> bool:
    return course["tiersDigest"] != tiers_digest(live_rules)


def load_forecast(path: Path, semester: str) -> dict[str, Any]:
    forecast = validate_forecast(json.loads(path.read_bytes()), semester)
    for code, course in forecast["courses"].items():
        digest = course.get("tiersDigest")
        if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{12}", digest):
            raise ValueError(f"Invalid forecast tiersDigest for {code}")
    slots = (OPENING, *SLOTS)
    models = forecast.get("live", {})
    if not isinstance(models, dict):
        raise ValueError("Invalid live forecast coefficients")  # noqa: TRY004
    for opened, targets in models.items():
        if opened not in slots[:-1] or not isinstance(targets, dict):
            raise ValueError("Invalid live forecast model slot")
        for target, weights in targets.items():
            if (
                target not in slots[slots.index(opened) + 1 :]
                or not isinstance(weights, list)
                or len(weights) != 8
                or not all(
                    type(weight) in (int, float) and abs(weight) < 1e12
                    for weight in weights
                )
            ):
                raise ValueError("Invalid live forecast coefficients")
    return forecast


def read_publication_forecast(
    root: Path, slug: str, semester: str
) -> dict[str, Any] | None:
    path = forecast_path(root, slug)
    try:
        forecast = load_forecast(path, semester)
    except FileNotFoundError:
        return None
    forecast.pop("live", None)
    priorities = load_latest(priority_directory(root, slug))
    rules = priorities["courses"] if priorities is not None else {}
    aliases = course_aliases(rules.keys())
    for code, course in forecast["courses"].items():
        course.pop("tiersChanged", None)
        if priorities is not None:
            live_rules = combined_course_rules(
                rules, resolve_course_code(code, aliases)
            )
            if tiers_changed(course, live_rules):
                course["tiersChanged"] = True
        del course["tiersDigest"]
    return forecast


def slot_probability(section: dict[str, Any], slot: str | None) -> float | None:
    if slot == OPENING:
        return 0.0
    if slot in SLOTS:
        return (
            section.get("live", {})
            .get("p", {})
            .get(slot, section["p"][SLOTS.index(slot)])
        )
    return None


def verdict(
    slot_result: RoundResult | None,
    course: dict[str, Any] | None,
    section: str,
    now: datetime,
    live_full: bool,
    *,
    thresholds: dict[str, Any],
    opens_at: datetime | None = None,
) -> Verdict | None:
    prediction = course["sections"].get(section) if course is not None else None
    if prediction is None or live_full or slot_result is None:
        return None
    match slot_result["status"]:
        case "permission":
            return "permission only"
        case "notListed":
            return "not open to you"
        case "unknown":
            return None
    if opens_at is not None and opens_at <= now:
        return None
    slot = slot_result["slot"]
    if slot == OPENING:
        return "likely open"
    p = slot_probability(prediction, slot)
    if p is None:
        return None
    open_cut, full_cut = thresholds[str(slot_result["round"])]
    if p < open_cut:
        return "likely open"
    if full_cut is not None and p >= full_cut:
        return "likely full"
    return "risky"


def fills_by(section: dict[str, Any], thresholds: dict[str, Any]) -> str | None:
    for slot in SLOTS:
        p = slot_probability(section, slot)
        if p is not None and p >= thresholds["fillsBy"]:
            return slot
    return None


def fills_by_text(
    full_by: str | None, outcome: str | None, your_slot: str | None
) -> str | None:
    if outcome and outcome not in ("likely open", "risky", "likely full"):
        return None
    if not full_by:
        return None if outcome == "likely full" else "Might not fill"
    if not outcome:
        return f"Often full by {full_by}"
    at = SLOTS.index(your_slot) if your_slot in SLOTS else -1
    by = SLOTS.index(full_by)
    agrees = (
        by > at if outcome == "likely open" else outcome == "likely full" and by <= at
    )
    return f"Often full by {full_by}" if agrees else None


def _demand(
    course: dict[str, Any], section: str, slot: str | None, capacity: int | None
) -> str | None:
    if course.get("tiersChanged") or slot not in SLOTS:
        return None
    p1, p2 = course["p1"], course["p2"]
    index = SLOTS.index(slot)
    if index < 3:
        ahead = sum(p1[3 - index :])
    else:
        ahead = sum(p1) + sum(p2[7 - index :])
    if ahead:
        step = 100 if ahead >= 1000 else 10 if ahead >= 100 else 1
        count = int(ahead / step + 0.5) * step
        text = f"About {count:,} students can register before you."
        return (
            f"{text} {section} has {capacity:,} seats."
            if capacity is not None
            else text
        )
    return "No other students are expected to register before you." if sum(p1) else None


def reasons(
    slot_result: RoundResult | None,
    course: dict[str, Any] | None,
    section: str,
    limit: int = 3,
    *,
    semester: str,
    capacity: int | None = None,
) -> list[str]:
    if course is None or (prediction := course["sections"].get(section)) is None:
        return []
    facts = {fact["code"]: fact for fact in prediction["reasons"]}
    season = semester.split()[0]
    wording = {}
    if history := facts.get("history"):
        course_code = f" under {history['as']}" if history.get("as") else ""
        sections = (
            f"the sections taught by {history['prof']}"
            if history.get("match") == "instructor" and history.get("prof")
            else "similar sections"
        )
        outcome = (
            f"at least half of {sections}{course_code} were full by {history['fullBy']}"
            if history.get("fullBy")
            else f"fewer than half of {sections}{course_code} were full at any slot"
        )
        wording["history"] = f"In {history['term']}, {outcome}."
    elif new := facts.get("new"):
        group = " ".join(
            filter(
                None,
                [
                    new.get("dept"),
                    f"{int(new['level'])}-level" if new.get("level") else "",
                ],
            )
        )
        wording["new"] = (
            f"{section} has no history to compare with, so the estimate uses similar {group + ' ' if group else ''}courses."
        )
    if seats := facts.get("seats"):
        previous_capacity = seats["prevCap"]
        if int(previous_capacity) == previous_capacity:
            previous_capacity = int(previous_capacity)
        current_capacity = int(seats["cap"])
        wording["seats"] = (
            f"{section} has {current_capacity:,} seats. Similar sections averaged {previous_capacity:,} last {season}."
        )
    slot = (
        slot_result["slot"]
        if slot_result and slot_result["status"] == "round"
        else None
    )
    if (live := prediction.get("live")) and (slot is None or slot in live["p"]):
        percent = int(live["fill"] * 100 + 0.5)
        wording["live"] = (
            f"At the last forecast update, {section} was {percent}% full and "
            f"{live['sibFull']} of {live['siblings']} sections were full."
        )
    if demand := _demand(course, section, slot, None if seats else capacity):
        wording["demand"] = demand
    if course["changed"]:
        wording["priority"] = (
            f"The priority list changed since last {season}, so the forecast is less certain."
        )
    if (popular := facts.get("popular")) and popular.get("prof"):
        wording["popular"] = (
            f"At least half of {popular['prof']}'s past sections were full when P2 opened."
        )
    return [wording[code] for code in REASON_ORDER if code in wording][
        : max(0, min(limit, 3))
    ]
