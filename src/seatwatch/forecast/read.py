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
REASON_ORDER = ("history", "new", "seats", "demand", "priority", "popular")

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
    return forecast


def read_publication_forecast(
    root: Path, slug: str, semester: str
) -> dict[str, Any] | None:
    path = forecast_path(root, slug)
    try:
        forecast = load_forecast(path, semester)
    except FileNotFoundError:
        return None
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
    return section["p"][SLOTS.index(slot)] if slot in SLOTS else None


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
    return next(
        (
            slot
            for slot, p in zip(SLOTS, section["p"], strict=True)
            if p >= thresholds["fillsBy"]
        ),
        None,
    )


def fills_by_text(full_by: str | None, your_slot: str | None) -> str:
    if full_by is None:
        return "usually has seats"
    if your_slot == OPENING:
        return "usually still open at your slot, fills later"
    if your_slot not in SLOTS:
        return f"usually fills by {full_by}"
    if SLOTS.index(full_by) <= SLOTS.index(your_slot):
        return "often full by the time your slot opens"
    return "usually still open at your slot, fills later"


def _demand(
    course: dict[str, Any], slot: str | None, capacity: int | None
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
        text = f"About {ahead} students with earlier priority register before your slot"
        return f"{text}, for {capacity} seats" if capacity is not None else text
    return "No earlier priority group before your slot" if sum(p1) else None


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
        precedent = f" as {history['as']}" if history.get("as") else ""
        professor = (
            f" with {history['prof']}"
            if history.get("match") == "instructor" and history.get("prof")
            else " (other professor)"
        )
        outcome = (
            f"full by {history['fullBy']}"
            if history.get("fullBy")
            else "seats left through P3"
        )
        wording["history"] = (
            f"Last {history['term'].split()[0]}{precedent}{professor}: {outcome}"
        )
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
            f"New course: estimated from similar {group + ' ' if group else ''}courses, so less certain"
        )
    if seats := facts.get("seats"):
        direction = "down" if seats["cap"] < seats["prevCap"] else "up"
        previous_capacity = seats["prevCap"]
        if int(previous_capacity) == previous_capacity:
            previous_capacity = int(previous_capacity)
        current_capacity = int(seats["cap"])
        wording["seats"] = (
            f"{current_capacity} seats, {direction} from {previous_capacity} last {season}"
        )
        if capacity is None:
            capacity = current_capacity
    slot = (
        slot_result["slot"]
        if slot_result and slot_result["status"] == "round"
        else None
    )
    if demand := _demand(course, slot, capacity):
        wording["demand"] = demand
    if course["changed"]:
        wording["priority"] = f"Priority list changed since last {season}"
    if (popular := facts.get("popular")) and popular.get("prof"):
        wording["popular"] = f"{popular['prof']}'s sections usually fill in round 1"
    return [wording[code] for code in REASON_ORDER if code in wording][
        : max(0, min(limit, 3))
    ]
