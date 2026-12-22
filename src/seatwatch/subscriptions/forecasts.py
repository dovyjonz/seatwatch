"""Read private watch forecasts against current priorities and enrollment."""

import asyncio
import logging
from collections.abc import Callable, Collection
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any

from ..availability import calculate_availability, is_full, normalize_section_type
from ..forecast.read import (
    Verdict,
    apply_live_forecast,
    fills_by,
    forecast_path,
    forecast_timestamp_text,
    live_forecast_path,
    load_forecast,
    load_live_forecast,
    priority_directory,
    reasons,
    slot_probability,
    tiers_changed,
    verdict,
)
from ..priorities.download import load_latest
from ..priorities.parse import PriorityDocument
from ..priorities.rules import (
    RoundResult,
    combined_course_rules,
    course_aliases,
    course_round,
    resolve_course_code,
)
from ..registration import get_priority_milestones, reader_opening
from ..website.config import semester_sort_key, semester_to_slug
from .catalog import CatalogProvider, SubscriptionCatalog
from .models import BotProfile, SubscriptionTarget

logger = logging.getLogger(__name__)


@lru_cache(maxsize=32)
def _load_forecast(
    path: Path,
    semester: str,
    _mtime_ns: int,
    live_path: Path,
    live_mtime_ns: int | None,
) -> dict[str, Any] | None:
    try:
        forecast = load_forecast(path, semester)
    except (OSError, ValueError):
        logger.warning("Could not read forecast for %s", semester)
        return None
    if live_mtime_ns is None:
        return forecast
    try:
        return apply_live_forecast(forecast, load_live_forecast(live_path, semester))
    except (OSError, ValueError):
        logger.warning("Could not read live forecast for %s", semester)
        return forecast


@lru_cache(maxsize=32)
def _load_priorities(path: Path, _mtime_ns: int) -> PriorityDocument | None:
    try:
        return load_latest(path.parent)
    except (OSError, ValueError):
        logger.warning("Could not read priorities for %s", path.parent.name)
        return None


@dataclass(frozen=True)
class WatchForecast:
    timestamp_text: str
    slot: str | None
    opens_at: datetime | None
    verdict: Verdict | None = None
    live_state: str | None = None
    fills_by: str | None = None
    show_fills_by: bool = False
    reasons: tuple[str, ...] = ()


class SubscriptionForecasts:
    def __init__(
        self,
        root: Path,
        semesters: Collection[str],
        catalog: CatalogProvider,
        *,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self.root = root
        self.semesters = sorted(semesters, key=semester_sort_key, reverse=True)
        self.catalog = catalog
        self.clock = clock

    def forecast(self, semester: str) -> dict[str, Any] | None:
        slug = semester_to_slug(semester)
        path = forecast_path(self.root, slug)
        try:
            mtime_ns = path.stat().st_mtime_ns
        except FileNotFoundError:
            return None
        live_path = live_forecast_path(self.root, slug)
        try:
            live_mtime_ns = live_path.stat().st_mtime_ns
        except FileNotFoundError:
            live_mtime_ns = None
        except OSError:
            logger.warning("Could not read live forecast for %s", semester)
            live_mtime_ns = None
        return _load_forecast(path, semester, mtime_ns, live_path, live_mtime_ns)

    def _priorities(self, semester: str) -> PriorityDocument | None:
        path = priority_directory(self.root, semester_to_slug(semester)) / "latest.json"
        try:
            return _load_priorities(path, path.stat().st_mtime_ns)
        except FileNotFoundError:
            return None

    def programs(self, active: str | None) -> dict[str, tuple[str, ...]]:
        semesters = dict.fromkeys(
            [active, *self.semesters] if active else self.semesters
        )
        for semester in semesters:
            priorities = self._priorities(semester)
            programs = priorities["programs"] if priorities else {}
            if not programs:
                programs = (self.forecast(semester) or {}).get("programs", {})
            if programs:
                return {
                    school: (
                        *[major for major in programs[school] if major != "Undeclared"],
                        "Undeclared",
                    )
                    for school in sorted(programs, key=str.casefold)
                }
        return {}

    async def for_watches(
        self,
        targets: list[SubscriptionTarget],
        profile: BotProfile | None,
        active_catalog: SubscriptionCatalog | None,
    ) -> dict[SubscriptionTarget, WatchForecast]:
        forecasts = {}
        for semester in dict.fromkeys(target.semester for target in targets):
            forecast = await asyncio.to_thread(self.forecast, semester)
            if forecast is None:
                continue
            catalog = active_catalog
            if catalog is None or catalog.snapshot.semester != semester:
                catalog = await self.catalog(semester)
            if catalog is None:
                continue
            forecasts.update(
                await asyncio.to_thread(
                    self._predict,
                    catalog,
                    forecast,
                    [target for target in targets if target.semester == semester],
                    profile,
                )
            )
        return forecasts

    def _predict(
        self,
        catalog: SubscriptionCatalog,
        forecast: dict[str, Any],
        targets: list[SubscriptionTarget],
        profile: BotProfile | None,
    ) -> dict[SubscriptionTarget, WatchForecast]:
        semester = catalog.snapshot.semester
        priorities = self._priorities(semester)
        rules = priorities["courses"] if priorities else {}
        rule_aliases = course_aliases(rules.keys())
        courses = forecast["courses"]
        forecast_aliases = course_aliases(courses.keys())
        milestones = get_priority_milestones(semester)
        all_rounds = {
            int(item["priority"]) for item in milestones if item["label"] == "ALL"
        }
        slot_times: dict[str, datetime] = {
            f"P{item['priority']}"
            + (
                f" {item['label']}" if item["label"] != "ALL" else ""
            ): datetime.fromisoformat(item["time"])
            for item in sorted(milestones, key=lambda item: item["time"])
            if not item["label"].startswith("_")  # hidden: speeds up polling only
        }
        now = self.clock()
        timestamp_text = forecast_timestamp_text(forecast)
        results = {}
        for target in targets:
            live_course = catalog.course(target.course_code)
            code = resolve_course_code(target.course_code, forecast_aliases)
            if live_course is None or code is None:
                continue
            course: dict[str, Any] = courses[code]
            rule_code = resolve_course_code(code, rule_aliases)
            live_rules = combined_course_rules(rules, rule_code)
            if priorities is not None:
                course = {**course, "tiersChanged": tiers_changed(course, live_rules)}
            result = None
            if profile and profile.school and profile.major:
                result = course_round(
                    live_rules if rule_code else None,
                    {
                        "year": profile.year,
                        "school": profile.school,
                        "major": profile.major,
                        "undeclared": profile.undeclared,
                    },
                    all_rounds=all_rounds,
                )
            slot = result["slot"] if result else None
            opens_at = None
            is_open = False
            if (
                profile
                and result
                and result["round"]
                and (
                    opening := reader_opening(
                        slot_times, profile.year, result["round"], now
                    )
                )
            ):
                slot, opens_at, is_open = opening
                result = RoundResult(
                    status=result["status"], round=int(slot[1]), slot=slot
                )
            # No forecasts for sections without seats.
            candidates = [
                section
                for code, section in live_course.sections.items()
                if code in course["sections"] and section.capacity > 0
            ]
            if target.is_course:
                availability = calculate_availability(
                    {
                        code: {
                            "t": section.section_type,
                            "ce": section.enrollment,
                            "cc": section.capacity,
                        }
                        for code, section in live_course.sections.items()
                    }
                )
                live_full = availability["available"] == 0
                candidates = [
                    section
                    for section in candidates
                    if normalize_section_type(section.section_type)
                    in availability["limitingTypes"]
                    and (live_full or section.enrollment < section.capacity)
                ]
            else:
                candidates = [
                    section
                    for section in candidates
                    if section.section_id == target.section_code
                ]
                live_full = bool(
                    candidates
                    and is_full(candidates[0].enrollment, candidates[0].capacity)
                )
            if not candidates:
                continue
            section = min(
                candidates,
                key=lambda item: (
                    slot_probability(course["sections"][item.section_id], slot) or 0
                ),
            )
            live_state = "full now" if live_full else None
            if live_state is None and is_open:
                live_state = "open now"
            label = verdict(
                result,
                course,
                section.section_id,
                now,
                live_full,
                thresholds=forecast["thresholds"],
                opens_at=opens_at,
            )
            show_fills_by = (
                not target.is_course
                and live_state is None
                and label
                not in (
                    "not open to you",
                    "permission only",
                )
            )
            results[target] = WatchForecast(
                timestamp_text,
                slot,
                opens_at,
                label,
                live_state,
                fills_by(course["sections"][section.section_id], forecast["thresholds"])
                if show_fills_by
                else None,
                show_fills_by,
                tuple(
                    reasons(
                        result,
                        course,
                        section.section_id,
                        semester=semester,
                        capacity=section.capacity,
                    )
                )
                if label
                else (),
            )
        return results
