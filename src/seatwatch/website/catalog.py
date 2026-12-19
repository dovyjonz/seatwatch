"""Storage-backed publication catalog for configured semesters."""

from __future__ import annotations

import logging
import sqlite3
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

from seatwatch.data.database_manager import DatabaseManager

from .config import get_configured_semesters, get_registrar_url

logger = logging.getLogger(__name__)


class CatalogDatabase(Protocol):
    def latest_snapshot_has_courses(self, semester: str) -> bool: ...
    def latest_course_codes(self) -> frozenset[str]: ...


@dataclass(frozen=True)
class PublishedSemester:
    label: str
    registrar_url: str
    database: CatalogDatabase


DatabaseFactory = Callable[[str], Any]


def _existing_database_labels() -> set[str]:
    return set(DatabaseManager.get_semester_databases())


def later_course_terms(
    catalog: list[PublishedSemester],
) -> dict[str, tuple[str, frozenset[str]]]:
    """Index the next published same-season term and its current offerings."""
    next_by_season: dict[str, PublishedSemester] = {}
    result: dict[str, tuple[str, frozenset[str]]] = {}
    for entry in sorted(catalog, key=lambda entry: entry.label, reverse=True):
        season = entry.label.split()[0]
        later = next_by_season.get(season)
        if later:
            result[entry.label] = later.label, later.database.latest_course_codes()
        next_by_season[season] = entry
    return result


def offered_course_terms(
    catalog: list[PublishedSemester],
) -> dict[str, frozenset[str]]:
    """Index every published term's current course codes for the Course page menu."""
    return {entry.label: entry.database.latest_course_codes() for entry in catalog}


def build_publication_catalog(
    *,
    database_factory: DatabaseFactory | None = None,
    existing_labels: set[str] | None = None,
) -> list[PublishedSemester]:
    """Return newest-first semesters whose latest stored snapshot is publishable."""
    labels = (
        existing_labels if existing_labels is not None else _existing_database_labels()
    )
    factory = database_factory or (lambda semester: DatabaseManager(semester=semester))
    catalog: list[PublishedSemester] = []
    for semester in get_configured_semesters():
        if semester not in labels:
            continue
        try:
            database = factory(semester)
            if not database.latest_snapshot_has_courses(semester):
                continue
        except sqlite3.Error:
            logger.warning(
                "Skipping %s: its database could not be read", semester, exc_info=True
            )
            continue
        catalog.append(
            PublishedSemester(
                label=semester,
                registrar_url=get_registrar_url(semester),
                database=database,
            )
        )
    return catalog
