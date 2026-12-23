"""Tests for the website service."""

from __future__ import annotations

import json
import logging
import os
import subprocess
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest

pytestmark = pytest.mark.unit

from seatwatch.config import get_settings
from seatwatch.data.database_manager import DatabaseManager
from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.services.website_service import WebsiteService
from seatwatch.website.checksums import compute_semester_hash, load_checksums
from seatwatch.website.templates import PageShell


@pytest.fixture(autouse=True)
def publishable_catalog():
    with (
        patch(
            "seatwatch.services.website_service.build_publication_catalog",
            return_value=[
                SimpleNamespace(
                    label="Summer 2026",
                    database=SimpleNamespace(latest_course_codes=frozenset),
                )
            ],
        ),
        patch(
            "seatwatch.services.website_service.get_registrar_files",
            return_value={
                "sections": "https://registrar.test/sections",
                "priorities": "https://registrar.test/priorities",
            },
        ),
    ):
        yield


def test_isolated_generation_leaves_default_private_artifacts_untouched(
    tmp_path: Path,
) -> None:
    default_output = tmp_path / "default-public"
    isolated_output = tmp_path / "isolated-public"
    protected = default_output / "data" / "enrollment_summer_2025.db"
    protected.parent.mkdir(parents=True)
    protected.write_bytes(b"private-database-sentinel")
    before = protected.read_bytes()
    service = WebsiteService(output_dir=isolated_output)

    def generate_semester(*_args, **_kwargs):
        page = isolated_output / "summer2025.html"
        page.write_text("<html></html>")
        return page, 1.0

    with (
        patch("seatwatch.services.website_service.OUTPUT_DIR", default_output),
        patch.object(service, "is_any_semester_active", return_value=True),
        patch.object(service, "build_frontend_assets", return_value=True),
        patch.object(service, "generate_semester_page", side_effect=generate_semester),
        patch(
            "seatwatch.services.website_service.get_semesters_needing_update",
            return_value=["Summer 2025"],
        ),
    ):
        assert service.generate(force=True) is True
        assert service.deploy() is False

    assert (isolated_output / "index.html").is_file()
    assert (isolated_output / "_headers").is_file()
    assert (isolated_output / "robots.txt").is_file()
    assert protected.read_bytes() == before


def test_build_frontend_assets_fails_fast_when_dependencies_are_stale(tmp_path, caplog):
    caplog.set_level(logging.INFO)
    service = WebsiteService()
    service.website_assets_dir = tmp_path

    node_modules = tmp_path / "node_modules"
    node_modules.mkdir()
    installed_lock = node_modules / ".package-lock.json"
    package_lock = tmp_path / "package-lock.json"
    package_json = tmp_path / "package.json"

    installed_lock.write_text("{}")
    package_lock.write_text("{}")
    package_json.write_text("{}")

    os.utime(installed_lock, (100, 100))
    os.utime(package_lock, (200, 200))
    os.utime(package_json, (200, 200))

    with patch("subprocess.run") as run:
        assert service.build_frontend_assets() is False

    run.assert_not_called()
    assert "npm ci --prefix frontend" in caplog.text


def test_build_frontend_assets_fails_fast_when_node_modules_is_missing(
    tmp_path, caplog
):
    caplog.set_level(logging.INFO)
    service = WebsiteService()
    service.website_assets_dir = tmp_path
    (tmp_path / "package.json").write_text("{}")

    with patch("subprocess.run") as run:
        assert service.build_frontend_assets() is False

    run.assert_not_called()
    assert "npm ci --prefix frontend" in caplog.text


@pytest.mark.parametrize("node_options", [None, "--max-old-space-size=768"])
def test_build_frontend_assets_only_builds_when_dependencies_are_current(
    tmp_path, monkeypatch, node_options
):
    service = WebsiteService()
    service.website_assets_dir = tmp_path
    if node_options is None:
        monkeypatch.delenv("NODE_OPTIONS", raising=False)
    else:
        monkeypatch.setenv("NODE_OPTIONS", node_options)

    node_modules = tmp_path / "node_modules"
    node_modules.mkdir()
    (node_modules / "chartjs-plugin-zoom").mkdir()
    installed_lock = node_modules / ".package-lock.json"
    package_lock = tmp_path / "package-lock.json"
    package_json = tmp_path / "package.json"

    installed_lock.write_text("{}")
    package_lock.write_text("{}")
    package_json.write_text('{"dependencies":{"chartjs-plugin-zoom":"^2.2.0"}}')

    os.utime(installed_lock, (300, 300))
    os.utime(package_lock, (200, 200))
    os.utime(package_json, (200, 200))

    with (
        patch("subprocess.run") as run,
        patch.object(service, "_patch_asset_hashes_in_html", return_value=True),
    ):
        assert service.build_frontend_assets() is True

    commands = [call.args[0] for call in run.call_args_list]
    assert commands == [["npm", "run", "build"]]
    assert run.call_args.kwargs["env"]["NODE_OPTIONS"] == (
        node_options or "--max_old_space_size=512"
    )


def test_build_is_skipped_until_the_frontend_source_changes(tmp_path):
    service = WebsiteService()
    service.website_assets_dir = tmp_path
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "app.ts").write_text("one")
    (tmp_path / "package.json").write_text("{}")
    (tmp_path / "package-lock.json").write_text("{}")
    (tmp_path / "node_modules").mkdir()
    manifest = tmp_path / "public" / "assets" / ".vite" / "manifest.json"
    manifest.parent.mkdir(parents=True)
    manifest.write_text("{}")

    with (
        patch("subprocess.run") as run,
        patch.object(service, "_patch_asset_hashes_in_html", return_value=True),
        patch.object(
            service, "_frontend_dependencies_need_install", return_value=False
        ),
    ):
        assert service.build_frontend_assets() is True
        assert run.call_count == 1
        assert service.build_frontend_assets() is True
        assert run.call_count == 1  # unchanged source: reused
        (tmp_path / "src" / "app.ts").write_text("two")
        assert service.build_frontend_assets() is True
        assert run.call_count == 2


def test_build_frontend_assets_returns_false_when_build_fails(tmp_path):
    service = WebsiteService()
    service.website_assets_dir = tmp_path

    with (
        patch.object(
            service, "_frontend_dependencies_need_install", return_value=False
        ),
        patch(
            "subprocess.run",
            side_effect=subprocess.CalledProcessError(1, ["npm", "run", "build"]),
        ),
    ):
        assert service.build_frontend_assets() is False


def test_generate_fails_when_frontend_build_fails(tmp_path):
    service = WebsiteService()
    service.website_assets_dir = tmp_path

    with (
        patch.object(service, "is_any_semester_active", return_value=True),
        patch.object(service, "build_frontend_assets", return_value=False),
    ):
        assert service.generate(force=True) is False


def test_deploy_command_refuses_deploy_after_skipped_generation():
    from seatwatch.cli.commands import DeployCommand

    with patch("seatwatch.cli.commands.WebsiteService") as service_cls:
        service = service_cls.return_value
        service.generate.return_value = True
        service.last_generation_skipped = True

        assert DeployCommand().run(deploy=True) is False

    service.deploy.assert_not_called()


def test_deploy_missing_cloudflare_api_token_skips_wrangler(tmp_path, monkeypatch):
    service = WebsiteService()
    service.website_assets_dir = tmp_path
    monkeypatch.delenv("CLOUDFLARE_API_TOKEN", raising=False)

    with (
        patch.object(service, "validate_public_output", return_value=[]),
        patch("subprocess.run") as run,
    ):
        assert service.deploy() is False

    run.assert_not_called()


def test_deploy_rejects_missing_frontend_assets(tmp_path, monkeypatch, caplog):
    service = WebsiteService()
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "test-token")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "test-account")
    (tmp_path / "assets").mkdir()
    (tmp_path / "semesters" / "fall-2026").mkdir(parents=True)
    (tmp_path / "semesters" / "fall-2026" / "index.html").write_text(
        '<link rel="stylesheet" href="/assets/main-missing.css">'
        '<script type="module" src="/assets/main-missing.js"></script>'
    )

    with (
        patch("seatwatch.services.website_service.OUTPUT_DIR", tmp_path),
        patch("subprocess.run") as run,
    ):
        assert service.deploy() is False

    run.assert_not_called()
    output = caplog.text
    assert "Missing frontend asset referenced by" in output
    assert "/assets/main-missing.css" in output
    assert "/assets/main-missing.js" in output


def test_wrangler_deploy_logs_failure(tmp_path, caplog, monkeypatch):
    service = WebsiteService()
    service.website_assets_dir = tmp_path
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "test-token")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "test-account")

    with (
        patch.object(service, "validate_public_output", return_value=[]),
        patch("subprocess.run") as run,
    ):
        run.return_value.returncode = 1
        assert service.deploy() is False

    output = caplog.text
    assert "Deployment failed with exit code: 1" in output
    assert "capture_output" not in run.call_args.kwargs
    assert "stdout" not in run.call_args.kwargs
    assert "stderr" not in run.call_args.kwargs
    assert run.call_args.kwargs["timeout"] == 900


@pytest.mark.parametrize("node_options", [None, "--max-old-space-size=768"])
def test_wrangler_deploy_invokes_expected_command(tmp_path, monkeypatch, node_options):
    service = WebsiteService()
    service.website_assets_dir = tmp_path
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "test-token")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "test-account")
    if node_options is None:
        monkeypatch.delenv("NODE_OPTIONS", raising=False)
    else:
        monkeypatch.setenv("NODE_OPTIONS", node_options)

    with (
        patch.object(service, "validate_public_output", return_value=[]),
        patch("subprocess.run") as run,
    ):
        run.return_value.returncode = 0
        run.return_value.stdout = ""
        run.return_value.stderr = ""
        assert service.deploy() is True

    command = run.call_args.args[0]
    assert command[:3] == ["npx", "wrangler", "deploy"]
    assert command[command.index("--config") + 1].endswith(
        "workers/site/wrangler.jsonc"
    )
    assert run.call_args.kwargs["cwd"] == tmp_path
    assert run.call_args.kwargs["env"]["NODE_OPTIONS"] == (
        node_options or "--max_old_space_size=512"
    )


def test_wrangler_deploy_rejects_private_output(tmp_path, monkeypatch):
    service = WebsiteService()
    service.website_assets_dir = tmp_path
    public = tmp_path / "public"
    private_file = public / "courses" / "summer-2026" / "registrar.db"
    private_file.parent.mkdir(parents=True)
    private_file.write_text("")
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "test-token")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "test-account")

    with (
        patch("seatwatch.services.website_service.OUTPUT_DIR", public),
        patch("subprocess.run") as run,
    ):
        assert service.deploy() is False

    run.assert_not_called()


def test_headers_let_telegram_load_and_frame_the_mini_app_only_when_enabled(
    monkeypatch,
):
    monkeypatch.setattr(get_settings().website, "miniapp_api_url", "")
    service = WebsiteService()
    assert "X-Frame-Options: DENY" in service._build_headers_content()
    assert "telegram.org" not in service._build_headers_content()

    with patch.object(
        get_settings().website, "miniapp_api_url", "https://bot.example.test/miniapp"
    ):
        content = service._build_headers_content()

    assert "X-Frame-Options" not in content
    assert "frame-ancestors https://web.telegram.org;" in content
    script_sources = content.split("script-src ", 1)[1].split(";", 1)[0].split()
    assert [source for source in script_sources if "sha256-" not in source] == [
        "'self'",
        "https://static.cloudflareinsights.com",
        "https://telegram.org",
    ]
    assert "https://cloudflareinsights.com https://bot.example.test;" in content


def test_generate_headers_contains_security_headers(tmp_path, monkeypatch):
    """_headers should include X-Frame-Options, X-Content-Type-Options, etc."""
    monkeypatch.setattr(get_settings().website, "miniapp_api_url", "")
    service = WebsiteService()
    with (
        patch.object(service, "is_any_semester_active", return_value=True),
        patch.object(service, "build_frontend_assets", return_value=True),
        patch(
            "seatwatch.services.website_service.get_semesters_needing_update",
            return_value=[],
        ),
        patch(
            "seatwatch.website.templates.build_redirect_index",
            return_value="<html>redirect</html>",
        ),
        patch("seatwatch.services.website_service.OUTPUT_DIR", tmp_path),
        patch.object(service, "validate_public_output", return_value=[]),
    ):
        tmp_path.mkdir(exist_ok=True)
        service.generate(force=True)

    headers_path = tmp_path / "_headers"
    assert headers_path.exists()
    content = headers_path.read_text()
    assert "X-Frame-Options: DENY" in content
    assert "X-Content-Type-Options: nosniff" in content
    assert "Referrer-Policy:" in content
    assert "Permissions-Policy:" in content
    assert "Content-Security-Policy:" in content
    assert "script-src 'self'" in content
    assert "https://static.cloudflareinsights.com" in content
    assert "connect-src 'self' https://cloudflareinsights.com" in content
    assert "X-Robots-Tag:" in content
    assert "/courses/*\n  Cache-Control: no-cache" in content
    assert "/data/previews/" not in content


def test_headers_root_block_has_no_cache_control():
    content = WebsiteService()._build_headers_content()
    root_block = content.split("\n/assets/*", 1)[0]
    assert root_block.startswith("/*\n")
    assert "Cache-Control" not in root_block


def test_generate_always_excludes_pages_from_search_results():
    service = WebsiteService()
    assert "X-Robots-Tag: noindex, nofollow" in service._build_headers_content()
    assert "Allow: /" in service._build_robots_content()


def test_generate_fails_when_public_validation_has_issues(tmp_path):
    service = WebsiteService()

    with (
        patch.object(service, "is_any_semester_active", return_value=True),
        patch.object(service, "build_frontend_assets", return_value=True),
        patch(
            "seatwatch.services.website_service.get_semesters_needing_update",
            return_value=[],
        ),
        patch(
            "seatwatch.website.templates.build_redirect_index",
            return_value="<html>redirect</html>",
        ),
        patch("seatwatch.services.website_service.OUTPUT_DIR", tmp_path),
        patch.object(
            service,
            "validate_public_output",
            return_value=["Unexpected directory: data/"],
        ),
    ):
        tmp_path.mkdir(exist_ok=True)
        assert service.generate(force=True) is False


def test_generation_reuses_semester_data_while_publishing_clean_routes(tmp_path):
    service = WebsiteService(output_dir=tmp_path)
    semester_data = {"cr": {}, "sn": []}

    with (
        patch.object(service, "is_any_semester_active", return_value=True),
        patch.object(service, "build_frontend_assets", return_value=True),
        patch(
            "seatwatch.services.website_service.get_semesters_needing_update",
            return_value=["Summer 2026"],
        ),
        patch(
            "seatwatch.services.website_service.get_semester_data",
            return_value=semester_data,
        ) as get_data,
        patch.object(
            service,
            "generate_semester_page",
            wraps=service.generate_semester_page,
        ),
        patch(
            "seatwatch.services.website_service.compute_semester_hash",
            return_value="hash",
        ),
        patch("seatwatch.services.website_service.update_checksum"),
        patch(
            "seatwatch.services.website_service.build_semester_page",
            return_value="<html></html>",
        ),
        patch.object(service, "validate_public_output", return_value=[]),
    ):
        assert service.generate(force=True) is True

    get_data.assert_called_once_with("Summer 2026", minify=True, archive_window=False)
    assert (tmp_path / "semesters" / "summer-2026" / "index.html").is_file()


class TestGenerateSemesterPage:
    def test_v3_publication_embeds_only_the_manifest_pointer(self, tmp_path):
        data = {
            "cr": {"CS 101": {}},
            "sn": [{"id": 1, "timestamp": "2024-01-15"}],
        }
        with (
            patch(
                "seatwatch.services.website_service.get_semester_data",
                return_value=data,
            ),
            patch(
                "seatwatch.services.website_service.get_milestones",
                return_value=[],
            ),
            patch(
                "seatwatch.website.templates._get_asset_info",
                return_value=(None, (), (), ()),
            ),
            patch(
                "seatwatch.services.website_service.compute_semester_hash",
                return_value="hash",
            ),
            patch("seatwatch.services.website_service.update_checksum"),
        ):
            service = WebsiteService(output_dir=tmp_path)
            out_path, _ = service.generate_semester_page(
                "Spring 2024", publication_semesters=["Spring 2024"]
            )

        assert out_path is not None
        html = out_path.read_text()
        assert 'data-manifest-url="/data/spring-2024/manifest.json"' in html
        assert "spring2024.json" not in html
        assert not (tmp_path / "spring2024.json").exists()

        pointer = json.loads(
            (tmp_path / "data" / "spring-2024" / "manifest.json").read_text()
        )
        manifest = json.loads(
            (tmp_path / "data" / "spring-2024" / pointer["current"]).read_text()
        )
        summary = json.loads(
            (tmp_path / "data" / "blobs" / manifest["summary"]["sha256"])
            .with_suffix(".json")
            .read_text()
        )
        assert manifest["dataModelVersion"] == 3
        assert manifest["summary"]["schemaVersion"] == 3
        assert summary["kind"] == "semester-summary"
        assert manifest["departments"]["CS"]["schemaVersion"] == 4
        department = json.loads(
            (tmp_path / "data" / "blobs" / manifest["departments"]["CS"]["sha256"])
            .with_suffix(".json")
            .read_text()
        )
        assert department["kind"] == "department-detail"


class TestSemesterChecksumIsTakenBeforeReadingData:
    def test_a_snapshot_stored_during_the_build_is_not_recorded_as_published(
        self, tmp_path
    ):
        database = DatabaseManager(
            db_path=str(tmp_path / "enrollment.db"), semester="Spring 2024"
        )
        database.store_enrollment_snapshot(_snapshot("2024-01-15 10:00:00"))
        service = WebsiteService(output_dir=tmp_path / "public")
        publication_semesters = ["Spring 2024"]
        before = compute_semester_hash(
            "Spring 2024",
            publication_semesters=publication_semesters,
            database=database,
            milestones=[],
        )

        def read_data_while_a_snapshot_arrives(*_args, **_kwargs):
            database.store_enrollment_snapshot(_snapshot("2024-01-15 10:30:00", 12))
            return {"cr": {}, "sn": []}

        with (
            patch(
                "seatwatch.services.website_service.get_semester_data",
                side_effect=read_data_while_a_snapshot_arrives,
            ),
            patch(
                "seatwatch.services.website_service.get_milestones",
                return_value=[],
            ),
        ):
            service.generate_semester_page(
                "Spring 2024",
                database=database,
                publication_semesters=publication_semesters,
            )

        recorded = load_checksums(service.checksums_file)["Spring 2024"]
        assert recorded == before
        assert recorded != compute_semester_hash(
            "Spring 2024",
            publication_semesters=publication_semesters,
            database=database,
            milestones=[],
        )


def _snapshot(timestamp: str, enrollment: int = 10) -> EnrollmentSnapshot:
    section = Section("1L", "Lecture", enrollment, 20, enrollment / 20, "Prof")
    course = Course("CS 101", "CS", {"1L": section}, enrollment / 20, "Intro")
    return EnrollmentSnapshot(
        timestamp, "Spring 2024", enrollment / 20, {"CS 101": course}
    )


class TestRedirects:
    def test_many_course_pages_do_not_fail_the_publish(self, tmp_path):
        service = WebsiteService(output_dir=tmp_path)
        semester_page = tmp_path / "semesters" / "fall-2026" / "index.html"
        semester_page.parent.mkdir(parents=True)
        semester_page.write_text("")
        for number in range(2_500):
            page = tmp_path / "courses" / "fall-2026" / f"csci-{number}" / "index.html"
            page.parent.mkdir(parents=True)
            page.write_text("")

        redirects = service._build_redirects()

        assert "/fall2026.html /semesters/fall-2026/ 301" in redirects
        assert "/courses/" not in redirects


def test_archived_course_links_only_to_later_offerings(tmp_path):
    service = WebsiteService(output_dir=tmp_path)
    state = {
        "semester": "Fall 2025",
        "semesterSlug": "fall-2025",
        "code": "CSCI 101",
        "slug": "csci-101",
        "hash": "abcdefgh",
        "availability": {"sentence": "Open"},
        "archived": True,
    }
    link = 'href="/courses/fall-2026/csci-101/"'

    def publish(later_codes):
        with (
            patch(
                "seatwatch.services.website_service.build_course_preview_state",
                return_value=state,
            ),
            patch("seatwatch.services.website_service.publish_preview_state"),
        ):
            service._publish_course_routes(
                semester="Fall 2025",
                data={},
                milestones=[],
                departments={"CSCI": {"timestamps": [], "courses": {"CSCI 101": {}}}},
                semesters=["Fall 2026", "Fall 2025"],
                archived_semester=True,
                published_at=None,
                minify_assets=False,
                shell=PageShell("main.js", "main.css"),
                later_term=("Fall 2026", frozenset(later_codes)),
                offered_terms={
                    "Fall 2026": frozenset(later_codes),
                    "Fall 2025": frozenset(["CSCI 101"]),
                },
            )
        return (tmp_path / "courses/fall-2025/csci-101/index.html").read_text()

    assert link not in publish(["CSCI 102"])
    assert link in publish(["CSCI 101", "CSCI 102"])


class TestUnchangedPagesAreNotRewritten:
    def course_state(self):
        return {
            "semester": "Fall 2026",
            "semesterSlug": "fall-2026",
            "slug": "csci-101",
            "code": "CSCI 101",
            "hash": "abcdefgh",
            "archived": False,
            "availability": {"sentence": "Open"},
        }

    def write(self, service, **state_overrides):
        return service._write_course_route(
            state={**self.course_state(), **state_overrides},
            data={},
            milestones=[],
            semesters=["Fall 2026"],
            minify_assets=False,
            shell=PageShell("main.js", "main.css"),
        )

    def test_identical_course_page_keeps_its_mtime(self, tmp_path):
        service = WebsiteService(output_dir=tmp_path)
        route = self.write(service)
        os.utime(route, (1_000, 1_000))

        self.write(service)
        assert route.stat().st_mtime == 1_000

        self.write(service, hash="changed1")
        assert route.stat().st_mtime != 1_000
        assert "changed1" in route.read_text()

    def test_manifest_is_read_once_for_all_course_pages(self, tmp_path):
        service = WebsiteService(output_dir=tmp_path)
        departments = {
            "CSCI": {
                "timestamps": ["2026-08-05T09:00:00+05:00"],
                "courses": {
                    f"CSCI {number}": {
                        "code": f"CSCI {number}",
                        "title": "Course",
                        "sections": {},
                        "averageHistory": [{"timestampIdx": 0, "fill": 0.5}],
                        "sectionHistory": {},
                        "events": [],
                    }
                    for number in range(25)
                },
            }
        }

        with patch(
            "seatwatch.website.templates._get_asset_info",
            return_value=("main.js", ("main.css",), (), ()),
        ) as asset_info:
            count = service._publish_course_routes(
                semester="Fall 2026",
                data={},
                milestones=[],
                departments=departments,
                semesters=["Fall 2026"],
                archived_semester=False,
                published_at=None,
                minify_assets=False,
            )

        assert count == 25
        assert asset_info.call_count == 1
        pages = list(tmp_path.rglob("index.html"))
        assert pages
        assert all("main.css" in page.read_text() for page in pages)


class TestDeployDryRun:
    def test_dry_run_needs_no_credentials_and_uploads_nothing(
        self, tmp_path, monkeypatch
    ):
        service = WebsiteService()
        service.website_assets_dir = tmp_path
        monkeypatch.delenv("CLOUDFLARE_API_TOKEN", raising=False)
        monkeypatch.delenv("CLOUDFLARE_ACCOUNT_ID", raising=False)

        with (
            patch.object(service, "validate_public_output", return_value=[]),
            patch("subprocess.run") as run,
        ):
            run.return_value.returncode = 0
            assert service.deploy(dry_run=True) is True

        assert "--dry-run" in run.call_args.args[0]


class TestPatchAssetHashes:
    def test_returns_false_when_manifest_missing(self, tmp_path):
        service = WebsiteService()
        with patch.object(service, "website_assets_dir", tmp_path):
            result = service._patch_asset_hashes_in_html()
        assert result is False


class TestValidateAssetReferences:
    def test_already_current_references_pass(self, tmp_path):
        public = tmp_path / "public"
        assets = public / "assets"
        assets.mkdir(parents=True)
        (assets / "main-current.js").write_text("")
        (assets / "main-current.css").write_text("")
        (public / "fall2026.html").write_text(
            '<script src="/assets/main-current.js"></script>'
            '<link href="/assets/main-current.css">'
        )

        service = WebsiteService()
        with patch.object(service, "website_assets_dir", tmp_path):
            assert service._validate_asset_references_in_html() is True

    def test_stale_reference_reports_page_and_url(self, tmp_path, caplog):
        public = tmp_path / "public"
        public.mkdir(parents=True)
        (public / "fall2026.html").write_text(
            '<script src="/assets/main-stale.js"></script>'
        )

        service = WebsiteService()
        with patch.object(service, "website_assets_dir", tmp_path):
            assert service._validate_asset_references_in_html() is False

        output = caplog.text
        assert "fall2026.html" in output
        assert "assets/main-stale.js" in output


class TestGenerate:
    def test_skips_when_not_active(self):
        service = WebsiteService()
        with patch.object(service, "is_any_semester_active", return_value=False):
            result = service.generate(force=False)

        assert result is True
        assert service.last_generation_skipped is True


class TestIsAnySemesterActive:
    def test_returns_true_when_within_window(self):
        import datetime as dt

        now = dt.datetime.now()
        past = (now - dt.timedelta(hours=1)).isoformat()
        future = (now + dt.timedelta(hours=1)).isoformat()

        with (
            patch(
                "seatwatch.website.config.get_milestones",
                return_value=[{"time": past}, {"time": future}],
            ),
            patch(
                "seatwatch.website.config.get_configured_semesters",
                return_value=["Spring 2024"],
            ),
        ):
            service = WebsiteService()
            assert service.is_any_semester_active() is True


def _validate(tmp_path):
    service = WebsiteService(output_dir=tmp_path)
    return service.validate_public_output()


def test_validate_public_output_accepts_clean_output(tmp_path):
    (tmp_path / "index.html").write_text("<html>")
    (tmp_path / "_headers").write_text("/*")
    (tmp_path / "robots.txt").write_text("User-agent: *")
    (tmp_path / ".checksums.json").write_text("{}")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "main.js").write_text("")
    route = tmp_path / "courses" / "summer-2026" / "csci-101"
    route.mkdir(parents=True)
    (route / "index.html").write_text("")

    assert _validate(tmp_path) == []


@pytest.mark.parametrize(
    ("relative_path", "expected"),
    [
        ("data/enrollment.db", "data"),
        ("summer2026.json", "root JSON payload"),
        ("app.log", "app.log"),
        (".env", ".env"),
        ("summer2026.html", "Obsolete HTML route"),
        ("logs/app.txt", "logs"),
        ("assets/data.db", "data.db"),
        (
            "courses/summer-2026/enrollment.sqlite3",
            "courses/summer-2026/enrollment.sqlite3",
        ),
    ],
)
def test_validate_public_output_rejects_private_artifacts(
    tmp_path, relative_path, expected
):
    path = tmp_path / relative_path
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("")

    assert any(expected in error for error in _validate(tmp_path))


@pytest.mark.file_times
def test_prunes_unreferenced_immutable_publication_files(tmp_path):
    service = WebsiteService(output_dir=tmp_path)
    course_hash = "11111111"
    semester_hash = "22222222"
    pages = [
        tmp_path / "courses" / "fall-2026" / "ant-140" / "index.html",
        tmp_path / "semesters" / "fall-2026" / "index.html",
    ]
    pages[0].parent.mkdir(parents=True)
    pages[0].write_text(f'data-preview-hash="{course_hash}"')
    pages[1].parent.mkdir(parents=True)
    pages[1].write_text(f'data-preview-hash="{semester_hash}"')

    for kind, hashes in {
        "course": [course_hash, "aaaaaaaa"],
        "semester": [semester_hash, "bbbbbbbb"],
    }.items():
        root = service.preview_root / kind
        root.mkdir(parents=True)
        for digest in hashes:
            state = root / f"{digest}.json"
            state.write_text("{}")
            state.with_suffix(".png").touch()
            expired = time.time() - 7 * 86400 - 60
            os.utime(state, (expired, expired))
    recent = service.preview_root / "course/recent00.json"
    recent.touch()
    retained = time.time() - 7 * 86400 + 60
    os.utime(recent, (retained, retained))

    semester_root = tmp_path / "data" / "fall-2026"
    manifests_root = semester_root / "manifests"
    blobs_root = tmp_path / "data" / "blobs"
    manifests_root.mkdir(parents=True)
    blobs_root.mkdir(parents=True)
    for digest in ("current", "previous", "obsolete"):
        (blobs_root / f"{digest}.json").write_text("{}")
        (manifests_root / f"{digest}.json").write_text(
            json.dumps(
                {
                    "summary": {"url": f"../../blobs/{digest}.json"},
                    "departments": {},
                }
            )
        )
    (semester_root / "manifest.json").write_text(
        json.dumps(
            {
                "current": "manifests/current.json",
                "previous": "manifests/previous.json",
            }
        )
    )

    assets = tmp_path / "assets"
    (assets / ".vite").mkdir(parents=True)
    (assets / "current.js").write_text("")
    (assets / "obsolete.js").write_text("")
    (assets / ".vite" / "manifest.json").write_text(
        json.dumps(
            {
                "src/pages/overview.ts": {"file": "current.js"},
            }
        )
    )

    removed = service._prune_unreferenced_publication_files()

    assert recent.exists()
    assert not (service.preview_root / "course/aaaaaaaa.png").exists()
    assert (service.preview_root / "course/11111111.json").stat().st_mtime > retained
    assert removed == {"assets": 1, "blobs": 1, "manifests": 1, "previews": 2}
    assert (service.preview_root / "course" / f"{course_hash}.json").exists()
    assert (service.preview_root / "semester" / f"{semester_hash}.json").exists()
    assert (manifests_root / "current.json").exists()
    assert (manifests_root / "previous.json").exists()
    assert (blobs_root / "current.json").exists()
    assert (blobs_root / "previous.json").exists()
    assert (assets / "current.js").exists()


def _write_build(assets, name):
    (assets / ".vite").mkdir(parents=True, exist_ok=True)
    files = {
        "src/pages/overview.ts": {
            "file": f"main-{name}.js",
            "css": [f"main-{name}.css"],
        },
        "src/chart.js": {"file": f"chart-{name}.js"},
    }
    for entry in files.values():
        for ref in (entry["file"], *entry.get("css", [])):
            (assets / ref).write_text("")
    (assets / ".vite" / "manifest.json").write_text(json.dumps(files))


class TestAssetRetention:
    def test_keeps_one_previous_build(self, tmp_path):
        service = WebsiteService(output_dir=tmp_path)
        assets = tmp_path / "assets"

        _write_build(assets, "a")
        service._prune_unreferenced_publication_files()
        _write_build(assets, "b")
        service._prune_unreferenced_publication_files()
        for name in ("a", "b"):
            assert (assets / f"chart-{name}.js").exists()
            assert (assets / f"main-{name}.css").exists()

        _write_build(assets, "c")
        service._prune_unreferenced_publication_files()
        assert not (assets / "chart-a.js").exists()
        assert not (assets / "main-a.css").exists()
        assert (assets / "chart-b.js").exists()
        assert (assets / "chart-c.js").exists()

    def test_unchanged_manifest_keeps_previous(self, tmp_path):
        service = WebsiteService(output_dir=tmp_path)
        assets = tmp_path / "assets"

        _write_build(assets, "a")
        service._prune_unreferenced_publication_files()
        _write_build(assets, "b")
        for _ in range(3):
            service._prune_unreferenced_publication_files()
        assert (assets / "chart-a.js").exists()
        assert (assets / "chart-b.js").exists()
        assert (assets / ".vite" / "previous-manifest.json").exists()


@pytest.mark.file_times
def test_replacing_preview_after_idle_period_keeps_old_image_for_upload(tmp_path):
    service = WebsiteService(output_dir=tmp_path)
    page = tmp_path / "courses/fall-2026/ant-140/index.html"
    service._write_page(page, 'data-preview-hash="oldstate"')
    state = service.preview_root / "course/oldstate.json"
    state.parent.mkdir(parents=True)
    state.write_text("{}")
    state.with_suffix(".png").touch()
    os.utime(state, (1, 1))
    service._write_page(page, 'data-preview-hash="newstate"')
    service._prune_unreferenced_publication_files()
    assert state.exists()
    assert state.with_suffix(".png").exists()


def test_build_preserves_public_states_until_cutover(tmp_path):
    service = WebsiteService(output_dir=tmp_path)
    state = tmp_path / "data/previews/course/oldstate.json"
    state.parent.mkdir(parents=True)
    state.write_text("{}")
    assert not service.generate(force=True)
    assert state.read_text() == "{}"
    assert any("data/previews" in error for error in service.validate_public_output())


def test_generation_clears_files_finder_leaves_in_the_output(tmp_path):
    (tmp_path / "data").mkdir()
    for folder in (tmp_path, tmp_path / "data"):
        (folder / ".DS_Store").write_bytes(b"finder")

    WebsiteService(output_dir=tmp_path)._prune_unreferenced_publication_files()

    assert not list(tmp_path.rglob(".DS_Store"))
