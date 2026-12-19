"""Configuration helpers for website generation."""

import base64
import hashlib
import re
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

from seatwatch.config import get_settings, get_timezone
from seatwatch.registration import get_priority_milestones


def semester_to_slug(semester: str) -> str:
    """Convert semester display name to URL slug.

    "Summer 2026" -> "summer-2026"
    """
    return semester.lower().replace(" ", "-")


def course_to_slug(course_code: str) -> str:
    """Convert course code to URL-friendly slug.

    "CSCI 101" -> "csci-101"
    "MATH 201A" -> "math-201a"
    "ANT 214/SOC 214" -> "ant-214soc-214"
    """
    slug = course_code.lower().replace(" ", "-")
    # Remove filesystem-unsafe characters (/, \, :, *, ?, ", <, >, |)
    slug = re.sub(r'[/\\:*?"<>|]', "", slug)
    return slug


_SEMESTER_PATTERN = re.compile(r"^(Fall|Spring|Summer) (\d{4})$")


def semester_sort_key(semester: str) -> tuple[int, int]:
    """Return the Fall-Spring-Summer academic-year position."""
    match = _SEMESTER_PATTERN.fullmatch(semester.strip())
    if match is None:
        raise ValueError(f"unrecognized semester label: {semester!r}")
    term, year_text = match.groups()
    year = int(year_text)
    if term == "Fall":
        return year, 0
    return year - 1, 1 if term == "Spring" else 2


def get_configured_semesters(*, newest_first: bool = True) -> list[str]:
    """Return canonical semesters with registrar sources from settings."""
    configured = [
        label
        for label, value in get_settings().semesters.items()
        if value.registrar_url
        and value.registrar_url.strip()
        and _SEMESTER_PATTERN.fullmatch(label)
    ]
    return sorted(configured, key=semester_sort_key, reverse=newest_first)


def semester_key_map() -> dict[str, str]:
    """Return CLI keys derived from configured canonical semester labels."""
    return {
        semester.replace(" ", "").lower(): semester
        for semester in get_configured_semesters()
    }


def get_registrar_url(semester: str) -> str:
    """Return the configured registrar source for one canonical semester."""
    value = get_settings().semesters.get(semester)
    url = value.registrar_url if value else None
    if not url or not url.strip():
        raise ValueError(f"no registrar source configured for {semester!r}")
    return url.strip()


def get_registrar_files(semester: str) -> dict[str, str]:
    """Return the registrar's public PDF addresses for one canonical semester.

    The term ID comes from the configured schedule address. The poller and
    ``priorities refresh`` keep their own addresses.
    """
    termid = parse_qs(urlsplit(get_registrar_url(semester)).query).get("termid", [""])[
        0
    ]
    if not termid.isdecimal():
        raise ValueError(f"no registrar term ID configured for {semester!r}")
    base = "https://registrar.nu.edu.kz/registrar_downloads/json?method=printDocument"
    return {
        key: f"{base}&name={name}&termid={termid}&academiclevel=1"
        for key, name in (
            ("sections", "school_schedule_by_term"),
            ("priorities", "course_requirements"),
        )
    }


# Default output directory
OUTPUT_DIR = Path(__file__).parent.parent.parent.parent / "frontend" / "public"


# Settings-dependent constants
BASE_URL: str = get_settings().website.base_url
WEB_ANALYTICS_TOKEN: str = get_settings().website.web_analytics_token


def _inline_script_source(name: str) -> str:
    """Return the CSP source that allows one inline script template."""
    script = (Path(__file__).parent / "templates" / name).read_text(encoding="utf-8")
    digest = hashlib.sha256(script.strip().encode()).digest()
    return f"'sha256-{base64.b64encode(digest).decode()}'"


_INLINE_SCRIPT_SOURCES = tuple(
    _inline_script_source(name)
    for name in ("asset-retry.js.jinja", "theme-init.js.jinja")
)


def content_security_policy(*, header: bool) -> str:
    """Return the page CSP; ``header=True`` adds the directives a meta tag ignores.

    The Telegram Mini App needs Telegram's script, the bot's API origin, and, for
    Telegram Web, permission to be framed by it.
    """
    miniapp = get_settings().website.miniapp_api_url
    scripts = ["'self'", "https://static.cloudflareinsights.com"]
    connect = ["'self'", "https://cloudflareinsights.com"]
    if miniapp:
        parts = urlsplit(miniapp)
        scripts.append("https://telegram.org")
        connect.append(f"{parts.scheme}://{parts.netloc}")
    scripts.extend(_INLINE_SCRIPT_SOURCES)
    directives = [
        "default-src 'self'",
        f"script-src {' '.join(scripts)}",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        f"connect-src {' '.join(connect)}",
        "object-src 'none'",
        "base-uri 'self'",
    ]
    if header:
        directives.append(
            "frame-ancestors https://web.telegram.org"
            if miniapp
            else "frame-ancestors 'none'"
        )
    directives.append("form-action 'self'")
    if header:
        directives.append("upgrade-insecure-requests")
    return "; ".join(directives)


def get_milestones(semester: str) -> list[dict[str, Any]]:
    """Load visible registration slots and deadline cells in time order."""
    settings = get_settings()
    registrar_timezone = get_timezone(settings)
    sem_data = settings.semesters.get(semester)

    slots = [
        {
            **milestone,
            "kind": "slot",
            "round": f"P{milestone['priority']}",
            "group": milestone["label"],
        }
        for milestone in get_priority_milestones(semester)
        if not milestone["label"].startswith("_")
    ]
    deadlines = [
        {
            "time": _serialize_registrar_time(time, registrar_timezone),
            "label": label,
            "kind": "deadline",
            "round": None,
            "group": None,
        }
        for time, label in (sem_data.deadlines if sem_data else [])
        if not label.startswith("_")
    ]
    return sorted(slots + deadlines, key=lambda milestone: milestone["time"])


def _serialize_registrar_time(time_str: str, timezone) -> str:
    """Serialize configured registrar times with an explicit UTC offset."""
    from datetime import datetime

    value = datetime.fromisoformat(time_str)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone)
    return value.isoformat()


# Key mapping for JSON minification (verbose -> short)
# Used to reduce generated file size by ~15-20%
KEY_MAP: dict[str, str] = {
    "snapshotIdx": "i",
    "enrollment": "e",
    "capacity": "c",
    "fill": "f",
    "currentEnrollment": "ce",
    "currentCapacity": "cc",
    "currentFill": "cf",
    "averageFill": "af",
    "averageHistory": "ah",
    "history": "h",
    "sections": "s",
    "department": "d",
    "instructor": "in",
    "timestamp": "ts",
    "sectionId": "sid",
    "overallFill": "of",
    "lastReportTime": "lrt",
    "snapshots": "sn",
    "courses": "cr",
    "semester": "sem",
    "semesters": "sems",
    "activeSemester": "as",
    "semesterData": "sd",
    "milestonesData": "md",
    "isFilled": "if",
    "type": "t",
    "title": "ti",
    # Event/changelog keys
    "events": "ev",
    "eventType": "et",
    "sectionCode": "sc",
    "oldValue": "ov",
    "newValue": "nv",
    "snapshotTimestamp": "st",
}
