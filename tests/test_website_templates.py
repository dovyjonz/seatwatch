import json
from unittest.mock import patch

from seatwatch.config import get_settings
from seatwatch.services.website_service import WebsiteService
from seatwatch.website.templates import (
    _build_nav_html,
    build_not_found_page,
    build_semester_page,
)


def manifest(tmp_path):
    path = tmp_path / "manifest.json"
    path.write_text(
        json.dumps(
            {
                "src/main.js": {"file": "main-test.js", "css": ["main-test.css"]},
                "src/pages/overview.ts": {
                    "file": "overview-test.js",
                    "css": ["overview-test.css"],
                    "imports": ["_shell-test.js"],
                },
                "_shell-test.js": {"file": "shell-test.js", "css": ["shell-test.css"]},
                "src/components/header.ts": {
                    "file": "header-test.js",
                    "imports": ["_shell-test.js"],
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


def test_navigation_uses_publishable_clean_semester_routes():
    html = _build_nav_html("Fall 2026", ["Fall 2026", "Summer 2026", "Spring 2026"])

    assert 'href="/semesters/fall-2026/"' in html
    assert 'href="/semesters/summer-2026/"' in html
    assert html.count('aria-current="page"') == 1


def test_semester_shell_uses_root_absolute_assets_and_versioned_metadata(tmp_path):
    html = build_semester_page(
        {"cr": {"ANT 140": {}}, "lrt": "2026-08-12T10:00:00+05:00"},
        [],
        "Fall 2026",
        manifest_path=manifest(tmp_path),
        semesters=["Fall 2026"],
        preview_state={"hash": "obLD1OX2"},
    )

    assert 'href="/assets/overview-test.css"' in html
    assert 'href="/assets/shell-test.css"' in html
    assert html.index("/assets/shell-test.css") < html.index(
        "/assets/overview-test.css"
    )
    assert 'rel="modulepreload" href="/assets/shell-test.js"' in html
    assert 'src="/assets/overview-test.js"' in html
    assert "main-test" not in html
    assert 'data-manifest-url="/data/fall-2026/manifest.json"' in html
    assert '<h1 class="visually-hidden">Fall 2026 registration</h1>' in html
    assert "<h2>So far</h2>" in html
    assert "<h2>Seats taken by slot</h2>" in html
    assert 'id="overview-slots"' in html
    assert 'id="courseGrid"' not in html
    assert 'data-preview-hash="obLD1OX2"' in html
    assert "/semesters/fall-2026/?v=" not in html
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


def test_course_shell_opens_existing_modal_and_uses_clean_canonical(tmp_path):
    html = build_semester_page(
        {"cr": {}, "lrt": "2026-08-12T10:00:00+05:00"},
        [],
        "Fall 2026",
        manifest_path=manifest(tmp_path),
        semesters=["Fall 2026"],
        course_state=course_state(),
    )

    assert 'data-initial-course="ANT 140"' in html
    assert 'src="/assets/main-test.js"' in html
    assert 'id="modalOverlay"' in html
    assert 'data-preview-state-url="/data/previews/course/obLD1OX2.json"' in html
    assert (
        '<link rel="canonical" href="https://seatwatch.fyi/courses/fall-2026/ant-140/">'
        in html
    )
    assert "/courses/fall-2026/ant-140/?v=obLD1OX2" in html
    assert (
        "https://seatwatch.fyi/preview/course/fall-2026/ant-140/obLD1OX2.png"
    ) in html
    assert (
        'content="Introduction to Anthropology. 1 registration place available. '
        'Limited by labs."' in html
    )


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
    assert "<h1>Page not found.</h1>" in html
    assert '<a href="/semesters/fall-2026/">Overview</a>' in html
    assert '<a href="/semesters/fall-2026/courses/">Courses</a>' in html

    (tmp_path / "404.html").write_text(html)
    service = WebsiteService(output_dir=tmp_path)
    assert service.validate_public_output() == []
    (assets / "404.html").write_text(html)
    assert service.validate_public_output() == ["Obsolete HTML route: assets/404.html"]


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
    assert 'name="miniapp-api"' not in html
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
