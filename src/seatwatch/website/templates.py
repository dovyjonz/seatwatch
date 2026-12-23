"""Template loading and HTML assembly for website generation."""

import json
import logging
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlencode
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
from .nuspace import nuspace_course_url
from .updates import SiteUpdate

logger = logging.getLogger(__name__)

TEMPLATES_DIR = Path(__file__).parent / "templates"
COURSE_ENTRY = "src/pages/course.ts"
COURSES_ENTRY = "src/pages/courses.ts"
OVERVIEW_ENTRY = "src/pages/overview.ts"
UPDATES_ENTRY = "src/pages/updates.ts"
HEADER_ENTRY = "src/components/header.ts"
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


def _prior_year_term(semester: str, published: list[str]) -> tuple[str, str] | None:
    season, _, year = semester.partition(" ")
    if not year.isdecimal():
        return None
    previous = f"{season} {int(year) - 1}"
    return (semester_to_slug(previous), previous) if previous in published else None


def _format_astana_timestamp(value: str | None) -> str | None:
    if not value:
        return None
    timestamp = datetime.fromisoformat(value.replace(" ", "T"))
    if timestamp.tzinfo is not None:
        timestamp = timestamp.astimezone(ASTANA_TIMEZONE)
    return f"{timestamp.day} {timestamp.strftime('%b')}, {timestamp.strftime('%H:%M')}"


def _get_asset_info(
    entry: str, manifest_path: Path | None = None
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
                        "ibm-plex-sans-latin-600-normal-",
                    )
                ):
                    fonts[asset] = None

        collect(info)
        return info.get("file"), tuple(styles), tuple(modules), tuple(fonts)
    except Exception:
        logger.exception("Error reading Vite manifest path=%s", manifest_path)
        return None, (), (), ()


@dataclass(frozen=True)
class PageShell:
    """The parts of a semester's pages that do not vary from page to page."""

    js_file: str | None
    css_file: str | None
    css_files: tuple[str, ...] = ()
    modulepreloads: tuple[str, ...] = ()
    font_preloads: tuple[str, ...] = ()


def build_page_shell(
    *,
    manifest_path: Path | None = None,
    entry: str,
) -> PageShell:
    """Resolve the Vite assets shared by pages using the same entry."""
    js_file, styles, modules, fonts = _get_asset_info(entry, manifest_path)
    return PageShell(
        js_file,
        next(iter(styles), None),
        styles,
        modules,
        fonts,
    )


def _term_menu(
    published: list[str],
    page: str,
    *,
    course_state: dict[str, Any] | None = None,
    offered_terms: dict[str, frozenset[str]] | None = None,
    current: str,
) -> list[dict[str, Any]]:
    """List every published term, newest first, with where choosing it leads."""
    menu = []
    for label in sorted(published, key=semester_sort_key, reverse=True):
        slug = semester_to_slug(label)
        offered = True
        if course_state:
            code = course_state["code"]
            offered = offered_terms is None or code in offered_terms.get(
                label, frozenset()
            )
            href = (
                f"/courses/{slug}/{course_state['slug']}/"
                if offered
                else f"/semesters/{slug}/courses/?{urlencode({'q': code})}"
            )
        elif page == "courses":
            href = f"/semesters/{slug}/courses/"
        else:
            href = f"/semesters/{slug}/"
        menu.append(
            {
                "label": label,
                "href": href,
                "current": label == current,
                "offered": offered,
            }
        )
    return menu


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
    later_term: str | None = None,
    offered_terms: dict[str, frozenset[str]] | None = None,
    shell: PageShell | None = None,
    latest_update: SiteUpdate | None = None,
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
    published = semesters if semesters is not None else get_configured_semesters()
    page_context: dict[str, Any]
    if course_state:
        if shell is None:
            shell = build_page_shell(
                manifest_path=manifest_path,
                entry=COURSE_ENTRY,
            )
        page_context = dict(js_file=shell.js_file, css_file=shell.css_file)
        course_slug = course_state["slug"]
        canonical_url = f"{BASE_URL}/courses/{sem_slug}/{course_slug}/"
        archived = bool(course_state.get("archived"))
        if not archived:
            canonical_url += f"?v={course_state['hash']}"
        title = f"{course_state['code']}: {semester} SeatWatch"
        course_title = course_state.get("title", "")
        availability = course_state["availability"]["sentence"]
        description_parts = [
            value.rstrip(".") for value in (course_title, availability) if value
        ]
        description = ". ".join(description_parts) + "."
        image_url = (
            f"{get_settings().website.preview_base_url}/course/{sem_slug}/{course_slug}/"
            f"{course_state['hash']}.png"
        )
        image_alt = f"{course_state['code']} enrollment preview for {semester}"
        previous = _prior_year_term(semester, published)
        department = course_state.get("course", {}).get("department") or ""
        page_context |= {
            "design_page": "course",
            "semester_slug": sem_slug,
            "published_semesters": [
                (semester_to_slug(label), label) for label in published
            ],
            "is_latest": not published or semester == published[0],
            "previous_term": previous,
            "later_term": (semester_to_slug(later_term), later_term)
            if later_term
            else None,
            "course_slug": course_slug,
            "term_menu": _term_menu(
                published,
                "course",
                course_state=course_state,
                offered_terms=offered_terms,
                current=semester,
            ),
            "previous_manifest_url": f"/data/{previous[0]}/manifest.json"
            if previous
            else None,
            "course_title": course_title,
            "nuspace_url": nuspace_course_url(course_state["code"]),
            "department": department,
            "course_removed": course_state.get("status") == "removed",
            "css_files": shell.css_files,
            "modulepreloads": shell.modulepreloads,
            "font_preloads": shell.font_preloads,
        }
    else:
        season, _, _ = semester.partition(" ")
        previous = next(
            (
                candidate
                for candidate in published
                if candidate.startswith(f"{season} ") and candidate < semester
            ),
            None,
        )
        js, styles, modules, fonts = _get_asset_info(OVERVIEW_ENTRY, manifest_path)
        page_context = dict(
            design_page="overview",
            semester_slug=sem_slug,
            published_semesters=[
                (semester_to_slug(label), label) for label in published
            ],
            is_latest=not published or semester == published[0],
            term_menu=_term_menu(published, "overview", current=semester),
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
        if state.get("hash") and not state.get("archived"):
            canonical_url += f"?v={state['hash']}"
        image_url = (
            f"{get_settings().website.preview_base_url}/semester/{sem_slug}/{state['hash']}.png"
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
        telegram_connect_url=get_settings().telegram_connect_url,
        canonical_url=canonical_url,
        og_url=canonical_url,
        image_url=image_url,
        image_alt=image_alt,
        initial_course=course_state.get("code") if course_state else None,
        preview_hash=(course_state.get("hash") if course_state else state.get("hash")),
        archived=bool(
            course_state.get("archived") if course_state else state.get("archived")
        ),
        latest_update=latest_update,
        **page_context,
    )


def build_not_found_page(semesters: list[str], *, manifest_path: Path) -> str:
    """Render the Static Assets 404 with links to the latest published semester."""
    semester = semesters[0] if semesters else None
    slug = semester_to_slug(semester) if semester else None
    js, styles, modules, fonts = _get_asset_info(HEADER_ENTRY, manifest_path)
    return env.get_template("404.html.jinja").render(
        design_page="not-found",
        page_title="Page not found | SeatWatch",
        page_description="Page not found.",
        semester=semester,
        semester_slug=slug,
        published_semesters=[(semester_to_slug(label), label) for label in semesters],
        term_menu=_term_menu(semesters, "overview", current=semester or ""),
        manifest_filename=f"/data/{slug}/manifest.json" if slug else None,
        csp=content_security_policy(header=False),
        asset_base_url="/assets/",
        js_file=js,
        css_files=styles,
        modulepreloads=modules,
        font_preloads=fonts,
        miniapp_api_url=get_settings().website.miniapp_api_url,
        telegram_connect_url=get_settings().telegram_connect_url,
    )


def build_courses_page(
    semester: str,
    *,
    semesters: list[str],
    manifest_path: Path | None = None,
) -> str:
    """Render the Courses route with its own Vite entry and shared header."""
    slug = semester_to_slug(semester)
    previous = _prior_year_term(semester, semesters)
    js, styles, modules, fonts = _get_asset_info(COURSES_ENTRY, manifest_path)
    return env.get_template("courses.html.jinja").render(
        design_page="courses",
        page_title=f"All courses: {semester} SeatWatch",
        page_description=f"Browse courses and seat availability for {semester}.",
        semester=semester,
        semester_slug=slug,
        published_semesters=[(semester_to_slug(label), label) for label in semesters],
        term_menu=_term_menu(semesters, "courses", current=semester),
        manifest_filename=f"/data/{slug}/manifest.json",
        previous_manifest_url=(
            f"/data/{previous[0]}/manifest.json" if previous else None
        ),
        canonical_url=f"{BASE_URL}/semesters/{slug}/courses/",
        js_file=js,
        css_files=styles,
        modulepreloads=modules,
        font_preloads=fonts,
        asset_base_url="/assets/",
        web_analytics_token=WEB_ANALYTICS_TOKEN,
        csp=content_security_policy(header=False),
        miniapp_api_url=get_settings().website.miniapp_api_url,
        telegram_connect_url=get_settings().telegram_connect_url,
    )


def build_updates_page(
    semester: str,
    updates: list[SiteUpdate],
    *,
    semesters: list[str],
    manifest_path: Path | None = None,
) -> str:
    """Render the channel updates of a term as static HTML."""
    slug = semester_to_slug(semester)
    js, styles, modules, fonts = _get_asset_info(UPDATES_ENTRY, manifest_path)
    return env.get_template("updates.html.jinja").render(
        design_page="updates",
        page_title=f"Updates: {semester} SeatWatch",
        page_description=f"Changes to priorities, forecasts and dates for {semester}.",
        semester=semester,
        semester_slug=slug,
        updates=updates,
        published_semesters=[(semester_to_slug(label), label) for label in semesters],
        term_menu=_term_menu(semesters, "updates", current=semester),
        manifest_filename=f"/data/{slug}/manifest.json",
        canonical_url=f"{BASE_URL}/semesters/{slug}/updates/",
        js_file=js,
        css_files=styles,
        modulepreloads=modules,
        font_preloads=fonts,
        asset_base_url="/assets/",
        web_analytics_token=WEB_ANALYTICS_TOKEN,
        csp=content_security_policy(header=False),
        miniapp_api_url=get_settings().website.miniapp_api_url,
        telegram_connect_url=get_settings().telegram_connect_url,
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
