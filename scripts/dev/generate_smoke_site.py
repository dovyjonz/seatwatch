"""Generate the browser-test site from isolated deterministic enrollment data."""

import json
from shutil import copytree, rmtree
from unittest.mock import patch

from pydantic import SecretStr
from seed_smoke_data import (
    SMOKE_ROOT,
    SMOKE_SEMESTER,
    SMOKE_SEMESTERS,
    seed_spring_priority_course,
    smoke_clocks,
)
from seed_smoke_data import main as seed_smoke_data

from seatwatch.config import get_settings
from seatwatch.services.website_service import WebsiteService
from seatwatch.website.config import (
    content_security_policy,
    get_configured_semesters,
    semester_to_slug,
)
from seatwatch.website.templates import _get_asset_info, env


def main() -> None:
    fixture_root = SMOKE_ROOT.resolve()
    rmtree(fixture_root, ignore_errors=True)
    data_dir = fixture_root / "data"

    settings = get_settings()
    settings.directories.data_storage = str(data_dir)
    settings.timezone = "Asia/Almaty"
    settings.semesters = SMOKE_SEMESTERS
    # Exercise the Telegram Mini App wiring; the browser test stubs the bot API.
    settings.website.miniapp_api_url = "https://bot.smoke.test/miniapp"
    settings.telegram_login_secret = SecretStr("smoke")
    seed_smoke_data(data_dir=data_dir)

    site = WebsiteService(output_dir=fixture_root / "site")
    built_assets = WebsiteService().output_dir / "assets"
    if not (built_assets / ".vite/manifest.json").is_file():
        raise SystemExit("Run the Vite build before generating smoke fixtures")
    copytree(built_assets, site.output_dir / "assets")
    manifest = site.output_dir / "assets/.vite/manifest.json"
    js, styles, modules, fonts = _get_asset_info("src/components/header.ts", manifest)
    if not js or not styles or len(fonts) != 2:
        raise SystemExit(
            "Smoke fixture requires a Vite build with the header and its fonts"
        )

    # The Make targets have already built Vite with the installed dependencies.
    # Use that build while running the normal site publication and validation.
    with patch.object(site, "build_frontend_assets", return_value=True):
        if not site.generate(force=True):
            raise SystemExit("Failed to generate deterministic browser-test site")

    # Publish the Spring Course regression fixture after the shared Fall fixture.
    spring = "Spring 2027"
    settings.semesters = {
        spring: seed_spring_priority_course(data_dir),
        **SMOKE_SEMESTERS,
    }
    site.generate_semester_page(
        spring, publication_semesters=[spring, *SMOKE_SEMESTERS]
    )
    settings.semesters = SMOKE_SEMESTERS

    semester = semester_to_slug(SMOKE_SEMESTER)
    shell_route = f"/semesters/{semester}/shell/"
    shell = site.output_dir / shell_route.strip("/") / "index.html"
    shell.parent.mkdir(parents=True, exist_ok=True)
    shell.write_text(
        env.get_template("base.html.jinja").render(
            design_page="overview",
            page_title=f"{SMOKE_SEMESTER}: SeatWatch",
            page_description=f"SeatWatch overview for {SMOKE_SEMESTER}",
            semester=SMOKE_SEMESTER,
            semester_slug=semester,
            published_semesters=[
                (semester_to_slug(label), label) for label in get_configured_semesters()
            ],
            manifest_filename=f"/data/{semester}/manifest.json",
            js_file=js,
            css_files=styles,
            modulepreloads=modules,
            font_preloads=fonts,
            asset_base_url="/assets/",
            csp=content_security_policy(header=False),
        ),
        encoding="utf-8",
    )
    (fixture_root / "states.json").write_text(
        json.dumps(
            {
                "semester": semester,
                "course": "math-161",
                "shellRoute": shell_route,
                "clocks": smoke_clocks(),
            }
        ),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
