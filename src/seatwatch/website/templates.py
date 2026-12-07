"""Template loading and HTML assembly for website generation."""

import json
import logging
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from jinja2 import Environment, FileSystemLoader

from ..config import get_settings
from .config import (
    BASE_URL,
    WEB_ANALYTICS_TOKEN,
    content_security_policy,
    get_configured_semesters,
    semester_sort_key,
    semester_to_slug,
)

logger = logging.getLogger(__name__)

TEMPLATES_DIR = Path(__file__).parent / "templates"
COURSE_ENTRY = "src/pages/course.ts"
# Output is frontend/public. Assets are in frontend/public/assets.
# We need to find manifest relative to this file.
REPO_ROOT = Path(__file__).parent.parent.parent.parent
ASSETS_DIR = REPO_ROOT / "frontend" / "public" / "assets"
MANIFEST_PATH = ASSETS_DIR / ".vite" / "manifest.json"
ASTANA_TIMEZONE = ZoneInfo("Asia/Almaty")

# Initialize Jinja2 environment
env = Environment(
    loader=FileSystemLoader(TEMPLATES_DIR),
    autoescape=True,
    trim_blocks=True,
    lstrip_blocks=True,
)


def _format_astana_timestamp(value: str | None) -> str | None:
    if not value:
        return None
    timestamp = datetime.fromisoformat(value.replace(" ", "T"))
    if timestamp.tzinfo is not None:
        timestamp = timestamp.astimezone(ASTANA_TIMEZONE)
    return f"{timestamp.day} {timestamp.strftime('%b')}, {timestamp.strftime('%H:%M')} Astana time"


def _get_asset_info(
    entry: str = "src/main.js", manifest_path: Path | None = None
) -> tuple[str | None, tuple[str, ...], tuple[str, ...], tuple[str, ...]]:
    """Resolve an entry's script, stylesheets, module preloads and font preloads."""
    manifest_path = manifest_path or MANIFEST_PATH
    if not manifest_path.exists():
        logger.warning("Vite manifest not found path=%s", manifest_path)
        return None, (), (), ()

    try:
        manifest = json.loads(manifest_path.read_text())
        info = manifest.get(entry)
        if not info:
            return None, (), (), ()

        seen = {entry}
        styles: dict[str, None] = {}
        modules: dict[str, None] = {}
        fonts: dict[str, None] = {}

        def collect(chunk: dict[str, Any]) -> None:
            for key in chunk.get("imports", []):
                if key in seen:
                    continue
                seen.add(key)
                imported = manifest[key]
                modules[imported["file"]] = None
                collect(imported)
            for css in chunk.get("css", []):
                styles[css] = None
            for asset in chunk.get("assets", []):
                if asset.endswith(".woff2") and asset.startswith(
                    (
                        "ibm-plex-sans-latin-400-normal-",
                        "ibm-plex-sans-condensed-latin-600-normal-",
                    )
                ):
                    fonts[asset] = None

        collect(info)
        return info.get("file"), tuple(styles), tuple(modules), tuple(fonts)
    except Exception:
        logger.exception("Error reading Vite manifest path=%s", manifest_path)
        return None, (), (), ()


def _build_nav_html(current_semester: str, semesters: list[str] | None = None) -> str:
    """Build semester navigation HTML."""
    nav_items = []
    for sem in semesters if semesters is not None else get_configured_semesters():
        url = f"/semesters/{semester_to_slug(sem)}/"
        active = (
            ' class="semester-nav-link active" aria-current="page"'
            if sem == current_semester
            else ' class="semester-nav-link"'
        )
        nav_items.append(f'<a href="{url}"{active}>{sem}</a>')
    return "\n            ".join(nav_items)


@dataclass(frozen=True)
class PageShell:
    """The parts of a semester's pages that do not vary from page to page."""

    js_file: str | None
    css_file: str | None
    nav_html: str
    css_files: tuple[str, ...] = ()
    modulepreloads: tuple[str, ...] = ()
    font_preloads: tuple[str, ...] = ()


def build_page_shell(
    semester: str,
    *,
    manifest_path: Path | None = None,
    semesters: list[str] | None = None,
    entry: str = "src/main.js",
) -> PageShell:
    """Read the Vite manifest and render the navigation once for a semester."""
    js_file, styles, modules, fonts = _get_asset_info(entry, manifest_path)
    return PageShell(
        js_file,
        next(iter(styles), None),
        _build_nav_html(semester, semesters),
        styles,
        modules,
        fonts,
    )


def build_semester_page(
    data: dict[str, Any],
    milestones: list[dict[str, str]],
    semester: str,
    *,
    minify_assets: bool = False,
    manifest_path: Path | None = None,
    semesters: list[str] | None = None,
    preview_state: dict[str, Any] | None = None,
    course_state: dict[str, Any] | None = None,
    shell: PageShell | None = None,
) -> str:
    """
    Build HTML for a single semester page using Jinja2 templates.

    Pass a ``shell`` from :func:`build_page_shell` when rendering many pages of
    one semester so the manifest is read once instead of once per page.
    """
    # The deployed frontend starts from the stable semester manifest pointer.
    sem_slug = semester_to_slug(semester)
    manifest_filename = f"/data/{sem_slug}/manifest.json"
    canonical_url = f"{BASE_URL}/semesters/{sem_slug}/"
    page_context: dict[str, Any]
    if course_state:
        if shell is None:
            shell = build_page_shell(
                semester,
                manifest_path=manifest_path,
                semesters=semesters,
                entry=COURSE_ENTRY,
            )
        last_report_time = data.get("lrt")
        last_updated = (
            f"Last updated {datetime.fromisoformat(last_report_time):%Y-%m-%d %H:%M}"
            if last_report_time
            else "Last updated N/A"
        )
        page_context = dict(
            js_file=shell.js_file,
            css_file=shell.css_file,
            nav_html=shell.nav_html,
            last_updated=last_updated,
        )
        course_slug = course_state["slug"]
        canonical_url = f"{BASE_URL}/courses/{sem_slug}/{course_slug}/"
        archived = bool(course_state.get("archived"))
        og_url = (
            canonical_url if archived else f"{canonical_url}?v={course_state['hash']}"
        )
        title = f"{course_state['code']}: {semester} SeatWatch"
        course_title = course_state.get("title", "")
        availability = course_state["availability"]["sentence"]
        description_parts = [
            value.rstrip(".") for value in (course_title, availability) if value
        ]
        description = ". ".join(description_parts) + "."
        image_url = (
            f"{BASE_URL}/preview/course/{sem_slug}/{course_slug}/"
            f"{course_state['hash']}.png"
        )
        image_alt = f"{course_state['code']} enrollment preview for {semester}"
        published = semesters if semesters is not None else get_configured_semesters()
        season, _ = semester.split()
        previous = max(
            (
                label
                for label in published
                if label.startswith(f"{season} ")
                and semester_sort_key(label) < semester_sort_key(semester)
            ),
            key=semester_sort_key,
            default=None,
        )
        department = course_state.get("course", {}).get("department") or ""
        page_context |= {
            "design_page": "course",
            "semester_slug": sem_slug,
            "published_semesters": [
                (semester_to_slug(label), label) for label in published
            ],
            "is_latest": not published or semester == published[0],
            "previous_term": (semester_to_slug(previous), previous)
            if previous
            else None,
            "course_title": course_title,
            "department": department,
            "course_removed": course_state.get("status") == "removed",
            "css_files": shell.css_files,
            "modulepreloads": shell.modulepreloads,
            "font_preloads": shell.font_preloads,
        }
    else:
        published = semesters if semesters is not None else get_configured_semesters()
        season, _, _ = semester.partition(" ")
        previous = next(
            (
                candidate
                for candidate in published
                if candidate.startswith(f"{season} ") and candidate < semester
            ),
            None,
        )
        js, styles, modules, fonts = _get_asset_info(
            "src/pages/overview.ts", manifest_path
        )
        page_context = dict(
            design_page="overview",
            semester_slug=sem_slug,
            published_semesters=[
                (semester_to_slug(label), label) for label in published
            ],
            is_latest=not published or semester == published[0],
            previous_manifest_url=(
                f"/data/{semester_to_slug(previous)}/manifest.json"
                if previous
                else None
            ),
            js_file=js,
            css_files=styles,
            modulepreloads=modules,
            font_preloads=fonts,
        )
        state = preview_state or {}
        title = f"{semester}: SeatWatch"
        if state.get("archived"):
            description = (
                f"Registration closed. Historical data for {state.get('courseCount', 0)} "
                f"courses and {state.get('sectionCount', 0)} sections. "
                f"{state.get('fullSectionCount', 0)} sections were full at the final update."
            )
        else:
            updated = _format_astana_timestamp(state.get("updated"))
            description = (
                f"{state.get('courseCount', len(data.get('cr', {})))} courses, "
                f"{state.get('sectionCount', 0)} sections, "
                f"{state.get('fullSectionCount', 0)} full sections; "
                f"{state.get('openSeats', 0)} seats open"
                f"{', updated ' + updated if updated else ''}."
            )
        og_url = canonical_url
        image_url = (
            f"{BASE_URL}/preview/semester/{sem_slug}/{state['hash']}.png"
            if state.get("hash")
            else f"{BASE_URL}/previews/root.png"
        )
        image_alt = f"SeatWatch overview for {semester}"

    # Render template
    template = env.get_template(
        "course.html.jinja" if course_state else "semester.html.jinja"
    )
    return template.render(
        page_title=title,
        page_description=description,
        semester=semester,
        manifest_filename=manifest_filename,
        asset_base_url="/assets/",
        web_analytics_token=WEB_ANALYTICS_TOKEN,
        csp=content_security_policy(header=False),
        miniapp_api_url=get_settings().website.miniapp_api_url,
        canonical_url=canonical_url,
        og_url=og_url,
        image_url=image_url,
        image_alt=image_alt,
        initial_course=course_state.get("code") if course_state else None,
        preview_state_url=(
            f"/data/previews/course/{course_state['hash']}.json"
            if course_state
            else None
        ),
        preview_hash=(course_state.get("hash") if course_state else state.get("hash")),
        archived=bool(
            course_state.get("archived") if course_state else state.get("archived")
        ),
        **page_context,
    )


def build_not_found_page(semesters: list[str], *, manifest_path: Path) -> str:
    """Render the Static Assets 404 with links to the latest published semester."""
    semester = semesters[0]
    slug = semester_to_slug(semester)
    js, styles, modules, fonts = _get_asset_info(
        "src/components/header.ts", manifest_path
    )
    return env.get_template("404.html.jinja").render(
        design_page="not-found",
        page_title="Page not found | SeatWatch",
        page_description="Page not found.",
        semester=semester,
        semester_slug=slug,
        published_semesters=[(semester_to_slug(label), label) for label in semesters],
        manifest_filename=f"/data/{slug}/manifest.json",
        csp=content_security_policy(header=False),
        asset_base_url="/assets/",
        js_file=js,
        css_files=styles,
        modulepreloads=modules,
        font_preloads=fonts,
    )


def build_courses_page(
    semester: str,
    *,
    semesters: list[str],
    manifest_path: Path | None = None,
) -> str:
    """Render the Courses route with its own Vite entry and shared header."""
    slug = semester_to_slug(semester)
    js, styles, modules, fonts = _get_asset_info("src/pages/courses.ts", manifest_path)
    return env.get_template("courses.html.jinja").render(
        design_page="courses",
        page_title=f"All courses: {semester} SeatWatch",
        page_description=f"Browse courses and seat availability for {semester}.",
        semester=semester,
        semester_slug=slug,
        published_semesters=[(semester_to_slug(label), label) for label in semesters],
        manifest_filename=f"/data/{slug}/manifest.json",
        canonical_url=f"{BASE_URL}/semesters/{slug}/courses/",
        js_file=js,
        css_files=styles,
        modulepreloads=modules,
        font_preloads=fonts,
        asset_base_url="/assets/",
        web_analytics_token=WEB_ANALYTICS_TOKEN,
        csp=content_security_policy(header=False),
        miniapp_api_url=get_settings().website.miniapp_api_url,
    )


def build_redirect_index(latest_semester: str) -> str:
    """
    Build index.html that redirects to the latest semester.
    """
    latest_url = f"/semesters/{semester_to_slug(latest_semester)}/"
    canonical_url = f"{BASE_URL}/"
    description = "See historical and frequently updated undergraduate course data."
    image_url = f"{BASE_URL}/previews/root.png"
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="robots" content="noindex, nofollow">
    <meta http-equiv="refresh" content="0; url={latest_url}">
    <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='8' fill='%23ff9100'/></svg>">
    <title>SeatWatch</title>
    <meta name="description" content="{description}">
    <link rel="canonical" href="{canonical_url}">
    <meta property="og:type" content="website">
    <meta property="og:title" content="SeatWatch">
    <meta property="og:description" content="{description}">
    <meta property="og:url" content="{canonical_url}">
    <meta property="og:image" content="{image_url}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="SeatWatch">
    <meta name="twitter:card" content="summary_large_image">
</head>
<body>
    <p>Redirecting to <a href="{latest_url}">{latest_semester}</a>...</p>
</body>
</html>
'''
