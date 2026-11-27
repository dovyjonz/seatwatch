# 01: Rename the Python package, CLI, bot text and site titles

Status: resolved
Blocked by: none
Size: mechanical
Touches: `src/registrarmonitor/` → `src/seatwatch/`, all of `tests/`, `pyproject.toml`, `uv.lock`, `.github/workflows/ci.yml`, `settings.toml` (comment only), `analysis/_base.sql` (comments only), `scripts/generate_smoke_site.py`, `scripts/seed_smoke_data.py`
Milestone: A

## Work

Follow spec section 2. No aliases, no re-export package, no `monitor` script kept
alongside `seatwatch`, no fallback to old env var names.

1. `mv src/registrarmonitor src/seatwatch`, then make sure `src/registrarmonitor` no
   longer exists (delete leftover ignored `__pycache__`).
2. `pyproject.toml`: `name = "seatwatch"`; `[project.scripts]` becomes only
   `seatwatch = "seatwatch.main:cli_main"`; `packages = ["src/seatwatch"]`; any other
   `registrarmonitor` path in tool config (coverage, ruff, ty, pytest). Then `uv sync`
   to regenerate `uv.lock`.
3. Replace the import path in `src/`, `tests/` and the two smoke scripts: `import
   registrarmonitor`, `from registrarmonitor…`, string patch targets such as
   `"registrarmonitor.cli.commands.WebsiteService"`, and the `-m registrarmonitor.main`
   subprocess arguments in `seatwatch/automation/scheduler.py` (near lines 103 and 411).
   A word-boundary replace `registrarmonitor` → `seatwatch` in these files is correct;
   then search for leftovers.
4. `core/exceptions.py`: `RegistrarMonitorError` → `SeatWatchError`, with every use and test.
5. `core/logging_config.py`: `LOG_FILE_NAME = "seatwatch.log"`; update `tests/test_logging_config.py`.
6. `main.py`: `prog="seatwatch"`; the usage docstring at the top (`monitor [--debug] …`
   → `seatwatch [--debug] …`) and its heading; the argparse description `"SeatWatch -
   Monitor university enrollment data"`; the examples epilog (lines ~55–67, every
   `monitor <cmd>` → `seatwatch <cmd>`, keeping the column alignment).
7. CLI name in messages: `cli/commands.py:135` and `data/database_manager.py:66,97`
   (`monitor db initialize` → `seatwatch db initialize`); update the `match=` strings in
   `tests/test_storage_initialization.py:46,57`. Search `src` for any other
   `` `monitor `` text.
8. Bot text: `<b>Registrar Monitor</b>` in `subscriptions/interactions.py` (~135) →
   `<b>SeatWatch</b>`; `BotCommand("start", "Open Registrar Monitor")` in
   `subscriptions/runtime.py` → `"Open SeatWatch"`. Update tests that assert them.
9. Site brand "Enrollment Monitor" → "SeatWatch" (spec Decision 11), keeping each
   string's shape (spec section 2): `website/templates/base.html.jinja:9,18,19,29`,
   `website/templates/semester.html.jinja:10`, `website/templates.py:158,172,194,244,
   248,254`. Update tests asserting these titles (`rg -n 'Enrollment Monitor' tests`).
10. `services/website_service.py:575`: `REGISTRAR_VITE_OUTPUT_DIR` → `SEATWATCH_VITE_OUTPUT_DIR`
    (ticket 02 changes the Vite config that reads it), and tests that assert it.
11. Docstrings that name the product (`core/__init__.py`, `core/exceptions.py`,
    `core/logging_config.py`, `services/__init__.py`, `validation.py`,
    `tests/conftest.py:2`, `tests/test_cli_parser.py:1`, and any other
    `rg -i 'registrar[-_ ]?monitor' src tests` hit) → "SeatWatch".
12. `.github/workflows/ci.yml:99` path filter → `src/seatwatch/website/`.
13. Comments: `settings.toml` line 1 → `# Configuration file for SeatWatch`;
    `analysis/_base.sql` line 1 → `Loaded by seatwatch.analysis`, line 4
    `` `monitor analyze` `` → `` `seatwatch analyze` ``.

Keep "registrar" where it means the university registrar (`_registrar_now`,
`registrar_url`) and lowercase "enrollment monitoring" descriptions.

## Done when

- `rg -n -i 'registrar[-_ ]?monitor|enrollment monitor\b|REGISTRAR_VITE_OUTPUT_DIR' src tests pyproject.toml uv.lock .github settings.toml analysis scripts/*.py` prints nothing.
- `rg -n -e '\bmonitor (analyze|baseline|bot|db|deploy|doctor|poll|rehearse|report|run|schedule|stats|status|--|\[)' -e '`monitor`' -e 'prog="monitor"' src tests analysis` prints nothing.
- Spec criterion 5 holds.
- `make check-fast` passes (Ruff, ty, pytest).

## Comments

- 2026-11-27: review added the main.py epilog, `_base.sql` line 4, the site titles, the
  env var and two test docstrings.
- 2026-11-27: resolved in 1ffa1c5f.
