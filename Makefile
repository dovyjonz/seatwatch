.DEFAULT_GOAL := help

# Make is often launched by a non-login shell (for example, an editor task or
# a service wrapper). Prefer the project-pinned Node installation and include
# the standard user-local locations used by uv and Jujutsu before inheriting
# the caller's PATH.
NODE_VERSION := $(shell tr -d '[:space:]' < .node-version)
RUNTIME_PATHS := $(HOME)/.local/share/seatwatch/node-v$(NODE_VERSION)/bin:$(HOME)/.nvm/versions/node/v$(NODE_VERSION)/bin:$(HOME)/.local/bin:$(HOME)/.cargo/bin:/opt/homebrew/opt/node@24/bin:/usr/local/opt/node@24/bin:/opt/homebrew/bin:/usr/local/bin
INHERITED_PATH := $(or $(PATH),/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin)
PATH := $(RUNTIME_PATHS):$(INHERITED_PATH)
export PATH
RUNTIME_ENV = PATH="$(PATH)"
UV = $(RUNTIME_ENV) uv
NPM = $(RUNTIME_ENV) npm

.PHONY: help bootstrap worktree-clean check-fast check check-python test-scheduler test-python test-later check-frontend dev test-browser design-audit site-generate site-sizes worker-check work-status deploy-vm clean

help:
	@printf '%s\n' \
		'Available targets:' \
		'  bootstrap       Install the pinned Python and Node dependencies (APFS CoW in worktrees)' \
		'  worktree-clean  Remove heavy regenerable artifacts inside a Git worktree (no-op in main)' \
		'  check-fast      Run Ruff format check, Ruff lint, ty, and pytest' \
		'  check           Run check-fast plus tests at a later date and the frontend checks' \
		'  dev             Serve the site with synthetic data on a free port (STATE=before|live|ended)' \
		'  test-browser    Run Chromium and iPhone WebKit smoke tests against generated output' \
		'  design-audit   Audit generated pages (SITE=<directory>)' \
		'  site-generate   Build the dashboard and generate the site (frontend/public)' \
		'  site-sizes      Report generated site data sizes and check budgets' \
		'  worker-check    Dry-run the static site deployment' \
		'  work-status     Show uncommitted, unpushed and unmerged work in every worktree' \
		'  deploy-vm       Sync REV to the VM; with UNIT, restart it if active (make deploy-vm REV=main UNIT=<unit>.service)' \
		'  clean           Remove reproducible website output artifacts'

bootstrap:
	@scripts/dev/link_progress.sh
	$(UV) sync --locked --link-mode=clone --group dev --group forecast
	@$(RUNTIME_ENV) scripts/dev/bootstrap_node.sh frontend

worktree-clean:
	@scripts/dev/clean_worktree.sh

# The scheduler tests take over half the suite's time, so they run beside the rest.
check-fast:
	@$(MAKE) --no-print-directory -j3 check-python test-scheduler test-python

check:
	@$(MAKE) --no-print-directory -j5 check-python test-scheduler test-python test-later check-frontend

check-python:
	@$(UV) run ruff format --check -q
	@$(UV) run ruff check -q
	@$(UV) run ty check --output-format concise

test-scheduler:
	@$(UV) run pytest tests/automation

test-python:
	@$(UV) run pytest --ignore=tests/automation

# Slots open and close on real dates, so tests that pass only today break CI later.
test-later:
	@$(UV) run pytest -p no:cacheprovider --days-ahead=400 --ignore=tests/automation

check-frontend:
	@$(NPM) --prefix frontend run -s lint
	@$(NPM) --prefix frontend run -s typecheck
	@$(NPM) --prefix frontend run -s test:unit
	@$(NPM) --prefix frontend run -s build -- --logLevel warn

dev:
	@$(NPM) --prefix frontend run -s build -- --logLevel warn
	@$(UV) run python scripts/dev/generate_smoke_site.py
	@$(UV) run python scripts/dev/serve_site.py "$(or $(STATE),live)"

site-generate:
	$(NPM) --prefix frontend run build
	$(UV) run seatwatch deploy --force

site-sizes:
	$(UV) run python scripts/dev/site_sizes.py

test-browser:
	$(NPM) --prefix frontend run build
	$(UV) run python scripts/dev/generate_smoke_site.py
	$(NPM) --prefix frontend exec -- playwright install chromium webkit
	SEATWATCH_SITE_DIR=../output/generated-site-smoke/site \
		PLAYWRIGHT_HTML_OUTPUT_DIR="$(CURDIR)/output/playwright/report" \
		$(NPM) --prefix frontend run test:e2e -- --output ../output/playwright/test-results

design-audit:
	@test -n "$(SITE)" || { echo "usage: make design-audit SITE=<directory>"; exit 2; }
	@$(RUNTIME_ENV) node frontend/scripts/design-audit.mjs "$(SITE)" --out "$(or $(OUT),output/design-audit)"

worker-check:
	mkdir -p frontend/public
	$(NPM) --prefix frontend exec wrangler -- deploy --dry-run --config workers/site/wrangler.jsonc --strict

deploy-vm:
	@test -n "$(REV)" || { echo "usage: make deploy-vm REV=<revision> [UNIT=<unit>.service]  (without UNIT: sync only)"; exit 2; }
	./scripts/deploy_vm.sh sync "$(REV)"
	@if [ -n "$(UNIT)" ]; then ./scripts/deploy_vm.sh restart "$(UNIT)"; fi

work-status:
	@scripts/dev/work_status.sh

clean:
	rm -f frontend/public/*.html frontend/public/*.json frontend/public/_headers frontend/public/robots.txt frontend/public/.checksums.json
	rm -rf frontend/public/assets frontend/public/courses frontend/public/data frontend/public/.vite
