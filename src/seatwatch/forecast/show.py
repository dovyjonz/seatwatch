"""Render the forecast for a student profile using the current priority list."""

from __future__ import annotations

from argparse import Namespace
from datetime import datetime
from pathlib import Path

from ..availability import is_full
from ..config import get_settings, get_timezone
from ..data.database_manager import DatabaseManager
from ..priorities.download import load_latest
from ..priorities.rules import (
    Profile,
    combined_course_rules,
    course_aliases,
    course_round,
    resolve_course_code,
)
from ..registration import get_priority_milestones
from ..website.config import semester_sort_key, semester_to_slug
from .read import (
    apply_live_forecast,
    fills_by,
    fills_by_text,
    forecast_path,
    forecast_timestamp_text,
    live_forecast_path,
    load_forecast,
    load_live_forecast,
    priority_directory,
    slot_probability,
    verdict,
)


def show(args: Namespace) -> None:
    semester = args.semester.strip()
    semester_sort_key(semester)
    slug = semester_to_slug(semester)
    root = Path(get_settings().directories.data_storage)
    forecast = apply_live_forecast(
        load_forecast(forecast_path(root, slug), semester),
        load_live_forecast(live_forecast_path(root, slug), semester),
    )
    priorities = load_latest(priority_directory(root, slug))
    rules = priorities["courses"] if priorities is not None else {}
    rule_aliases = course_aliases(rules.keys())
    profile: Profile | None = None
    if args.school and args.major:
        undeclared = args.major.casefold() == "undeclared"
        profile = {
            "school": args.school,
            "major": None if undeclared else args.major,
            "year": args.year,
            "undeclared": undeclared,
        }

    milestones = get_priority_milestones(semester)
    all_rounds = {
        int(item["priority"]) for item in milestones if item["label"] == "ALL"
    }
    opens_at = {
        f"P{item['priority']}"
        + (
            f" {item['label']}" if item["label"] != "ALL" else ""
        ): datetime.fromisoformat(item["time"])
        for item in milestones
    }
    now = datetime.now(get_timezone())
    thresholds = forecast["thresholds"]
    courses = forecast["courses"]
    if args.course:
        aliases = {
            alias.upper(): code
            for alias, code in course_aliases(courses.keys()).items()
        }
        selected = resolve_course_code(" ".join(args.course.upper().split()), aliases)
        if selected is None:
            raise ValueError(f"{args.course}: no forecast for {semester}")
        courses = {selected: courses[selected]}

    snapshot = None
    if semester in DatabaseManager.get_semester_databases(str(root)):
        db = DatabaseManager.create_read_only_for_semester(semester, str(root))
        if (snapshot_id := db.get_latest_snapshot_id()) is not None:
            snapshot = db.get_snapshot_data(snapshot_id)

    rows = []
    for code, course in sorted(courses.items()):
        rule_code = resolve_course_code(code, rule_aliases)
        result = None
        if profile is not None:
            course_rules = (
                combined_course_rules(rules, rule_code) if rule_code else None
            )
            result = course_round(course_rules, profile, all_rounds=all_rounds)
        slot = result["slot"] if result else None
        slot_label = (
            (slot or result["status"]) if result else "set your program for your slot"
        )
        if priorities is None:
            slot_label = "unknown"
        live_course = snapshot.courses.get(code) if snapshot else None
        for section_code, section in sorted(course["sections"].items()):
            live = live_course.sections.get(section_code) if live_course else None
            if live is not None and live.capacity <= 0:
                continue  # No forecasts for sections without seats.
            full = live is not None and is_full(live.enrollment, live.capacity)
            opened = opens_at.get(slot) if slot else None
            label = verdict(
                result,
                course,
                section_code,
                now,
                full,
                thresholds=thresholds,
                opens_at=opened,
            )
            if full:
                label = "full now"
            elif opened is not None and opened <= now and live is not None:
                label = "open now"
            full_by = fills_by(section, thresholds)
            p = slot_probability(section, slot)
            rows.append(
                (
                    p if p is not None else -1,
                    (
                        code,
                        section_code,
                        (live.instructor or "—") if live else "—",
                        str(live.capacity) if live else "—",
                        slot_label,
                        label or "—",
                        fills_by_text(full_by, label, slot) or "—",
                    ),
                )
            )

    print(forecast_timestamp_text(forecast))
    headers = (
        "Course",
        "Section",
        "Instructor",
        "Seats",
        "Your slot",
        "Verdict",
        "Fills by",
    )
    table = [headers, *(row for _, row in sorted(rows, key=lambda entry: -entry[0]))]
    widths = [max(map(len, column)) for column in zip(*table, strict=True)]
    for row in table:
        print(
            "  ".join(
                value.ljust(width) for value, width in zip(row, widths, strict=True)
            ).rstrip()
        )
