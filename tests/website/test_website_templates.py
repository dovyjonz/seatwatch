import base64
import hashlib
import json
from unittest.mock import patch

import pytest

from seatwatch.config import get_settings
from seatwatch.services.website_service import WebsiteService
from seatwatch.website.config import content_security_policy
from seatwatch.website.nuspace import nuspace_course_url
from seatwatch.website.templates import (
    PageShell,
    build_courses_page,
    build_not_found_page,
    build_semester_page,
)


def manifest(tmp_path):
    path = tmp_path / "manifest.json"
    path.write_text(
        json.dumps(
            {
                "src/pages/overview.ts": {
                    "file": "overview-test.js",
                    "css": ["overview-test.css"],
                    "imports": ["_shell-test.js"],
                },
                "src/pages/courses.ts": {
                    "file": "courses-test.js",
                    "imports": ["_shell-test.js"],
                },
                "_shell-test.js": {"file": "shell-test.js", "css": ["shell-test.css"]},
                "src/components/header.ts": {
                    "file": "header-test.js",
                    "imports": ["_shell-test.js"],
                },
                "src/pages/course.ts": {
                    "file": "course-test.js",
                    "css": ["course-test.css"],
                    "imports": ["_shared.js"],
                },
                "_shared.js": {
                    "file": "shared-test.js",
                    "css": ["shared-test.css"],
                    "assets": ["ibm-plex-sans-latin-400-normal-test.woff2"],
                },
            }
        )
    )
    return path


def course_state(*, archived=False):
    return {
        "hash": "obLD1OX2",
        "kind": "course",
        "semester": "Fall 2026",
        "semesterSlug": "fall-2026",
        "slug": "ant-140",
        "code": "ANT 140",
        "title": "Introduction to Anthropology",
        "course": {"department": "ANT"},
        "status": "removed" if archived else "current",
        "archived": archived,
        "availability": {
            "sentence": "1 registration place available. Limited by labs.",
        },
        "priority": {
            "compact": "P2 · Y4+",
            "full": "Priority 2 - Year 4+",
            "current": {
                "label": "Y4+",
                "time": "2026-08-13T09:00:00+05:00",
                "priority": "2",
            },
            "next": {
                "label": "Y3",
                "time": "2026-08-13T11:00:00+05:00",
                "priority": "2",
            },
        },
    }


def test_courses_shell_uses_its_entry_and_clean_route(tmp_path):
    path = tmp_path / "manifest.json"
    path.write_text(
        json.dumps(
            {
                "src/pages/courses.ts": {
                    "file": "courses-test.js",
                    "css": ["courses-test.css"],
                    "imports": ["header"],
                },
                "header": {"file": "header-test.js", "css": ["header-test.css"]},
            }
        )
    )
    html = build_courses_page(
        "Fall 2026", semesters=["Fall 2026", "Summer 2026"], manifest_path=path
    )

    assert 'href="https://seatwatch.fyi/semesters/fall-2026/courses/"' in html
    assert 'href="/semesters/fall-2026/courses/" aria-current="page"' in html
    assert 'data-manifest-url="/data/fall-2026/manifest.json"' in html
    assert 'src="/assets/courses-test.js"' in html
    assert 'rel="modulepreload" href="/assets/header-test.js"' in html
    assert 'href="/assets/courses-test.css"' in html
    assert 'href="/assets/header-test.css"' in html
    assert 'id="courses-terms"' not in html
    assert 'href="/semesters/summer-2026/courses/"' in html
    assert 'id="global-search"' in html
    assert "<h1>Courses</h1>" in html
    assert 'aria-label="Course filters"' in html
    assert 'id="course-results"' in html


@pytest.mark.parametrize(
    ("previous", "expected"), [("Fall 2025", True), ("Fall 2024", False)]
)
def test_course_shells_link_only_the_same_term_one_year_earlier(
    tmp_path, previous, expected
):
    semesters = ["Spring 2027", "Fall 2026", "Spring 2026", previous]
    path = manifest(tmp_path)
    course = build_semester_page(
        {},
        [],
        "Fall 2026",
        semesters=semesters,
        manifest_path=path,
        course_state=course_state(),
    )
    courses = build_courses_page("Fall 2026", semesters=semesters, manifest_path=path)
    for html in (course, courses):
        assert (
            'data-previous-manifest-url="/data/fall-2025/manifest.json"' in html
        ) is expected
        assert 'data-previous-manifest-url="/data/fall-2024/manifest.json"' not in html


def test_semester_shell_uses_root_absolute_assets_and_versioned_metadata(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(
        get_settings().website, "preview_base_url", "https://example.test/cards"
    )
    html = build_semester_page(
        {"cr": {"ANT 140": {}}, "lrt": "2026-08-12T10:00:00+05:00"},
        [],
        "Fall 2026",
        manifest_path=manifest(tmp_path),
        semesters=["Fall 2026"],
        preview_state={"hash": "obLD1OX2"},
    )

    assert (
        'property="og:image" content="https://example.test/cards/semester/fall-2026/obLD1OX2.png"'
        in html
    )
    assert 'href="/assets/overview-test.css"' in html
    assert 'href="/assets/shell-test.css"' in html
    assert html.index("/assets/shell-test.css") < html.index(
        "/assets/overview-test.css"
    )
    assert 'rel="modulepreload" href="/assets/shell-test.js"' in html
    assert 'src="/assets/overview-test.js"' in html
    assert 'data-manifest-url="/data/fall-2026/manifest.json"' in html
    assert '<h1 class="sr-only">Fall 2026 overview</h1>' in html
    assert 'id="overview-loading"' in html
    assert 'id="overview-content"' in html
    assert 'id="overview-slots"' in html
    assert 'id="courseGrid"' not in html
    assert 'data-preview-hash="obLD1OX2"' in html
    assert 'content="https://seatwatch.fyi/semesters/fall-2026/?v=obLD1OX2"' in html
    assert '<meta name="robots" content="noindex, nofollow">' in html


def test_overview_compares_the_most_recent_older_same_season(tmp_path):
    html = build_semester_page(
        {},
        [],
        "Fall 2026",
        manifest_path=manifest(tmp_path),
        semesters=["Fall 2027", "Fall 2026", "Spring 2026", "Fall 2024", "Fall 2023"],
    )

    assert 'data-is-latest="false"' in html
    assert 'data-previous-manifest-url="/data/fall-2024/manifest.json"' in html


def test_course_shell_uses_its_own_entry_and_versioned_canonical(tmp_path):
    html = build_semester_page(
        {"cr": {}, "lrt": "2026-08-12T10:00:00+05:00"},
        [],
        "Fall 2026",
        manifest_path=manifest(tmp_path),
        semesters=["Fall 2026", "Summer 2026", "Spring 2026", "Fall 2025"],
        course_state=course_state(),
    )

    assert 'data-initial-course="ANT 140"' in html
    assert 'data-manifest-url="/data/fall-2026/manifest.json"' in html
    assert 'data-page-archived="false"' in html
    assert 'data-preview-hash="obLD1OX2"' in html

    url = "https://seatwatch.fyi/courses/fall-2026/ant-140/?v=obLD1OX2"
    assert f'<link rel="canonical" href="{url}">' in html
    assert f'<meta property="og:url" content="{url}">' in html
    assert (
        "https://bot.seatwatch.fyi/preview/course/fall-2026/ant-140/obLD1OX2.png"
    ) in html
    assert (
        'content="Introduction to Anthropology. 1 registration place available. '
        'Limited by labs."' in html
    )
    assert 'class="page page--course"' in html
    assert html.count('<h1 class="course-title">') == 1
    assert "modalOverlay" not in html
    assert 'href="/semesters/fall-2026/courses/?d=ANT"' in html
    assert 'value="fall-2025" aria-pressed="false"' in html
    assert 'name="term" value="summer-2026"' not in html
    assert 'href="/assets/course-test.css"' in html
    assert 'href="/assets/shared-test.css"' in html
    assert 'rel="modulepreload" href="/assets/shared-test.js"' in html
    assert 'href="/assets/ibm-plex-sans-latin-400-normal-test.woff2"' in html
    assert 'src="/assets/course-test.js"' in html


def test_removed_course_shell_keeps_preview_and_links_to_courses(tmp_path):
    html = build_semester_page(
        {},
        [],
        "Fall 2026",
        manifest_path=manifest(tmp_path),
        semesters=["Fall 2026", "Spring 2026"],
        course_state=course_state(archived=True),
    )

    assert 'data-page-archived="true"' in html
    assert 'data-preview-hash="obLD1OX2"' in html
    assert 'content="https://seatwatch.fyi/courses/fall-2026/ant-140/"' in html
    assert 'id="course-unavailable" class="state-message">' in html
    assert "ANT 140 isn't offered in Fall 2026." in html
    assert (
        'href="/semesters/fall-2026/courses/" class="action">Browse Courses</a>' in html
    )
    assert html.count('name="term" value=') == 1


def test_bundle_refresh_replaces_imported_assets_on_every_page(tmp_path):
    manifest_path = tmp_path / "assets" / ".vite" / "manifest.json"
    manifest_path.parent.mkdir(parents=True)
    manifest_path.write_text(manifest(tmp_path).read_text())
    semesters = ["Fall 2026"]
    pages = {
        "overview": build_semester_page(
            {}, [], "Fall 2026", manifest_path=manifest_path, semesters=semesters
        ),
        "course": build_semester_page(
            {},
            [],
            "Fall 2026",
            course_state=course_state(),
            manifest_path=manifest_path,
            semesters=semesters,
        ),
        "courses": build_courses_page(
            "Fall 2026", manifest_path=manifest_path, semesters=semesters
        ),
        "header": build_not_found_page(semesters, manifest_path=manifest_path),
    }
    for entry, html in pages.items():
        (tmp_path / f"{entry}.html").write_text(html)
    manifest_path.write_text(manifest_path.read_text().replace("-test.", "-new."))

    service = WebsiteService(output_dir=tmp_path)
    assert service._patch_asset_hashes_in_html()

    for entry in pages:
        html = (tmp_path / f"{entry}.html").read_text()
        assert "-test." not in html
        assert f'src="/assets/{entry}-new.js"' in html
        shared = "shared" if entry == "course" else "shell"
        assert f'href="/assets/{shared}-new.js"' in html
        assert f'href="/assets/{shared}-new.css"' in html
    course_html = (tmp_path / "course.html").read_text()
    assert 'href="/assets/ibm-plex-sans-latin-400-normal-new.woff2"' in course_html


def test_live_semester_address_carries_its_preview_version(tmp_path):
    html = build_semester_page(
        {"cr": {}, "lrt": None},
        [],
        "Fall 2026",
        manifest_path=manifest(tmp_path),
        semesters=["Fall 2026"],
        preview_state={"hash": "obLD1OX2"},
    )

    url = "https://seatwatch.fyi/semesters/fall-2026/?v=obLD1OX2"
    assert f'<link rel="canonical" href="{url}">' in html
    assert f'<meta property="og:url" content="{url}">' in html


@pytest.mark.parametrize(
    ("code", "course"),
    [
        ("ANT 140", "ANT+140"),
        ("CHEM 189c", "CHEM+189C"),
        ("ANT 214/SOC 214", "ANT+214"),
        ("TUR 180/LING 180", "LING+180"),
        ("ZZZZ 999", None),
    ],
)
def test_nuspace_link_uses_a_code_nuspace_knows(code, course):
    expected = course and f"https://courses.nuspace.kz/stats?course={course}"
    assert nuspace_course_url(code) == expected


def test_archived_semester_uses_unversioned_og_url_and_page_state(tmp_path):
    html = build_semester_page(
        {"cr": {}, "lrt": None},
        [],
        "Spring 2026",
        manifest_path=manifest(tmp_path),
        semesters=["Fall 2026", "Spring 2026"],
        preview_state={
            "hash": "obLD1OX2",
            "archived": True,
            "courseCount": 391,
            "sectionCount": 846,
            "fullSectionCount": 142,
        },
    )

    assert 'data-page-archived="true"' in html
    assert 'content="https://seatwatch.fyi/semesters/spring-2026/"' in html
    assert "/semesters/spring-2026/?v=" not in html
    assert "142 sections were full at the final update" in html


def test_not_found_page_uses_latest_routes_and_is_only_allowed_at_root(tmp_path):
    assets = tmp_path / "assets"
    assets.mkdir()
    for name in ("header-test.js", "shell-test.js", "shell-test.css"):
        (assets / name).touch()
    manifest_path = manifest(assets)
    html = build_not_found_page(
        ["Fall 2026", "Spring 2026"], manifest_path=manifest_path
    )

    assert '<main id="main-content" class="page page--not-found"' in html
    assert "<h1>Page not found</h1>" in html
    assert 'href="/semesters/fall-2026/">Open Overview</a>' in html
    assert 'href="/semesters/fall-2026/courses/"' in html

    (tmp_path / "404.html").write_text(html)
    service = WebsiteService(output_dir=tmp_path)
    assert service.validate_public_output() == []
    (assets / "404.html").write_text(html)
    assert service.validate_public_output() == ["Obsolete HTML route: assets/404.html"]


def test_not_found_page_without_published_semesters(tmp_path):
    html = build_not_found_page([], manifest_path=manifest(tmp_path))

    assert '<main id="main-content" class="page page--not-found"' in html
    assert "<h1>Page not found</h1>" in html
    assert "/semesters/" not in html
    assert "data-manifest-url" not in html


def test_web_analytics_beacon_is_present_only_with_a_configured_token(tmp_path):
    token = "0123456789abcdef0123456789abcdef"
    args = ({"cr": {}}, [], "Fall 2026")

    with patch("seatwatch.website.templates.WEB_ANALYTICS_TOKEN", token):
        html = build_semester_page(*args, manifest_path=manifest(tmp_path))
    assert f'data-cf-beacon=\'{{"token": "{token}"}}\'' in html
    assert "static.cloudflareinsights.com/beacon.min.js" in html

    html = build_semester_page(*args, manifest_path=manifest(tmp_path))
    assert "beacon.min.js" not in html


def test_mini_app_wiring_is_present_only_with_a_configured_api(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings().website, "miniapp_api_url", "")
    args = ({"cr": {}}, [], "Fall 2026")

    html = build_semester_page(*args, manifest_path=manifest(tmp_path))
    assert '<meta name="miniapp-api"' not in html
    assert "telegram.org" not in html

    api = "https://bot.example.test/miniapp"
    with patch.object(get_settings().website, "miniapp_api_url", api):
        html = build_semester_page(*args, manifest_path=manifest(tmp_path))
    assert f'<meta name="miniapp-api" content="{api}">' in html
    assert (
        "script-src &#39;self&#39; https://static.cloudflareinsights.com https://telegram.org"
        in html
    )
    assert (
        "connect-src &#39;self&#39; https://cloudflareinsights.com https://bot.example.test;"
        in html
    )


def test_inline_scripts_are_allowed_by_both_policies(tmp_path):
    html = build_semester_page(
        {"cr": {}}, [], "Fall 2026", manifest_path=manifest(tmp_path)
    )
    before_styles = html.partition('<link rel="stylesheet"')[0]
    retry, theme = (
        part.partition("</script>")[0] for part in before_styles.split("<script>")[1:]
    )
    assert "seatwatch.assetRetry" in retry
    assert "seatwatch.theme" in theme
    for script in (retry, theme):
        digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
        assert f"&#39;sha256-{digest}&#39;" in html
        assert f"'sha256-{digest}'" in content_security_policy(header=True)


def test_course_term_menu_lists_every_term_newest_first_and_marks_gaps(tmp_path):
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps({}))
    state = {
        "semester": "Fall 2026",
        "semesterSlug": "fall-2026",
        "code": "CSCI 101",
        "slug": "csci-101",
        "hash": "abcdefgh",
        "availability": {"sentence": "Open"},
    }
    html = build_semester_page(
        {},
        [],
        "Fall 2026",
        manifest_path=path,
        semesters=["Fall 2026", "Summer 2026", "Spring 2025"],
        course_state=state,
        shell=PageShell("main.js", "main.css"),
        offered_terms={
            "Fall 2026": frozenset(["CSCI 101"]),
            "Summer 2026": frozenset(),
            "Spring 2025": frozenset(["CSCI 101"]),
        },
    )

    menu = html.split('id="terms"')[1].split("</details>")[0]
    assert (
        menu.index("Fall 2026") < menu.index("Summer 2026") < menu.index("Spring 2025")
    )
    assert 'href="/courses/fall-2026/csci-101/" aria-current="page"' in menu
    assert 'href="/semesters/summer-2026/courses/?q=CSCI+101"' in menu
    assert menu.count("Not offered") == 1
    assert 'href="/courses/spring-2025/csci-101/"' in menu
