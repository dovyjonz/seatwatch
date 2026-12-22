# Agent guide

Python 3.13 app with a Vite dashboard: stores enrollment history in SQLite, reports
changes to Telegram, deploys a static site to Cloudflare as Workers Static Assets.
```text
registrar XLS -> automation/ -> data/ (per-semester SQLite)
                                 |- services/reporting -> reporting/ -> Telegram channel
                                 |                     `- subscriptions/ (bot DB, digests)
                                 `- services/website -> website/ -> static site -> site Worker
frontend/ (Vite + Chart.js)   workers/site/ (static assets only, bot serves /preview/*)
```

## Sources of truth

`settings.toml`, `Makefile`, `seatwatch --help`, `docs/architecture.md` (glossary,
lasting decisions), `docs/operations.md` (production), `README.md` (setup).

## Invariants

- SQLite is the enrollment source of truth, schema v3 (v2 plus capacity 0) for
  published terms. Do not restore JSON snapshot paths.
- Keep bot state separate from enrollment databases.
- Derive semester, scheduler, notification, and website behavior from
  `settings.toml`.
- Keep secrets in `.env`; never print tokens, Telegram IDs, env dumps, or journals.
- Keep runtime/generated output untracked: `data/`, logs, downloads, reports,
  generated site, `output/`, coverage, caches.
- Remove obsolete paths instead of adding compatibility layers.
- Every user-facing text (site, Mini App, bot, channel, previews, errors, labels) follows
  `docs/writing.md`. Read it before adding or changing any.
- Code sharing, VM sync, Worker deploys (site), database changes, and service
  state are separate actions; each production mutation needs explicit authorization.

## Boundaries

`automation/` downloads and scheduling; `data/` parsing, SQLite, comparisons;
`reporting/` channel text and Telegram; `services/` workflow orchestration;
`subscriptions/` private bot and delivery state; `website/` static read models and
pages; `models.py` enrollment domain models.
Prefer existing libraries.

- `tests/<package>/` mirrors `src/seatwatch/<package>/`; tests for top-level modules sit in
  `tests/`. Reusable fixtures go in `tests/conftest.py`.
- `scripts/` holds what runs on the server: live systemd units call these by path, so don't
  move or rename them without a deploy plan. Local and cloud tooling goes in `scripts/dev/`.
- Browser logic without DOM code goes in `frontend/src/model/`.

## Commands

- Setup: `make bootstrap` (uv and npm installs).
- One test: `uv run pytest tests/website/test_x.py -k name`;
  `node --test frontend/test/x.test.mjs`.
- `make check-fast`: Ruff, ty, pytest. `make check`: that plus frontend lint,
  typecheck, unit tests, build, and the Python tests with the clock 400 days ahead.
  Both run offline, in about half a minute.
- Run the site: `make dev` builds it with synthetic data and prints its address on a free
  port. `STATE=before`, `live` (default) or `ended` sets the browser clock around registration.
- Network or browsers: `make test-browser` (Chromium), `make worker-check`
  (wrangler dry-run), `make site-generate`; `make deploy-vm` is production-only.
- Without a default uv cache, set `UV_CACHE_DIR=/private/tmp/uv-cache`.

## Verification

Run the closest focused test, then `make check-fast` (`make check` for cross-cutting
or frontend changes). Browser tests only when UI behavior changed. No standalone
verification reports (measurements a spec needs go in its `evidence/`).
Tests must pass on any date: pass a fixed time to code that reads the clock, because
registration slots open and close on real dates. `uv run pytest --days-ahead=400 <test>`
reproduces a failure from `make test-later`. After changing `forecast/`, run
`uv run pytest tests/forecast --research` in the main checkout; it takes several minutes.

## Where work lives

- `main` is the only long-lived branch. One thread, one branch, one pull request per
  change; no integration branches.
- Merge with a merge commit (specs quote hashes), then delete the branch.
- Merging is not deploying: `main` may be ahead of production.
- No plan-driven development: see "Specs". `PROGRESS.md` is scratch for one long run.
- `PROGRESS.md` and the run files it names in `.scratch/` live in the main checkout; bootstrap
  links the former into worktrees. Archive it to `.scratch/` when a new run starts.
- Before ending a thread, run `make work-status` and tell the owner about anything
  uncommitted, unpushed or unmerged.

## Version control

Threads work in the main checkout, `~/Code/seatwatch`, by default. Use a worktree when another
thread is already editing, or for a risky experiment.

- **Main checkout** (colocated Jujutsu/Git): use `jj`, not git write commands. Start with
  `jj git fetch` and `jj new main@origin`. If `@` holds changes you didn't make, tell the
  owner and leave them alone. End with your work merged or described. Inspect `jj op log`
  before recovery.
- **The real `data/` and `.env` are here.** Give commands that write a database a copy of that
  one `.db` (`cp -c`) in `/tmp`, unless the owner asked to change the real one.
- **Worktrees** (`~/.t3/worktrees/`): no `.jj`, so use plain `git` on the thread's branch.
  Read `data/`, `output/` and `.scratch/` from the main checkout; never copy
  `data/registrar_archive/`. Run `make worktree-clean` when the work is merged.
- Don't rewrite shared history or add co-author trailers.

Cloud sessions have no `jj`; use plain `git` on a feature branch there.
`scripts/dev/cloud_setup.sh` runs from `.claude/settings.json` at session start and
installs Python and npm dependencies. Cloud sessions have no `.env`, no
production access, and no `data/` databases; tests use temporary fixtures.

## Registrar calendar

Milestones, deadlines, and semesters live in `settings.toml`; the scheduler polls
fastest around them and is stopped between periods. Read the next milestone there
to tell if production is live. Don't deploy polling code close to a milestone;
everything else can go out at any time.

## Skills

Load from `.agents/skills/` when relevant:
- `seatwatch-storage`: SQLite, snapshots, Litestream, analysis.
- `seatwatch-telegram`: channel reports, bot, digests, deep links, Mini App API.
- `seatwatch-dashboard`: `frontend/`, site publication, the Worker.
- `seatwatch-production`: VM, systemd units, deploys, permissions.

## Issues and docs

Issues live in GitHub Issues (`gh` from this checkout). Lasting architectural decisions go in
`docs/architecture.md` (no separate ADRs).

## Specs

The owner has moved this repo away from plan-driven development (23 Dec 2026).

- When the request is clear, build it without a spec.
- For large or ambiguous work, ask the owner what the code can't answer, then write a one-page
  `SPEC.md` in the root: the goal, decisions, what's out of scope, and outcomes a command or
  screenshot can check. Say what, not how: no slices, tickets, file lists or evidence folders.
- Build it in one thread, and delete `SPEC.md` when it ships.
- `docs/plans/` holds older plans until they ship. Don't add to it or copy its format.
