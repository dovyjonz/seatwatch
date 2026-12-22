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
reproduces a failure from `make test-later`.

## Where work lives

- `main` is the only long-lived branch. One thread, one branch, one pull request per
  ticket or slice; no integration branches. New threads start from `origin/main`, so
  they can't see unmerged work.
- Merge with a merge commit (specs quote hashes), then delete the branch.
- Merging is not deploying: `main` may be ahead of production.
- Plans live only in `docs/plans/`, listed in its `README.md`. The `Status` line in a
  spec or ticket is the record of progress; update it in the pull request that does the
  work. `PROGRESS.md` is scratch for one long run.
- There is one `PROGRESS.md`, in the main checkout; `make bootstrap` links it into each
  worktree. Never make a separate copy. It names the run's branch and worktree: continue
  there, or fast-forward your branch to that one first. Keep run files it refers to in the
  main checkout's `.scratch/`, by absolute path. Archive it to `.scratch/` when a new run starts.
- Merge new or changed plans on their own, before building from them.
- Before ending a thread, run `make work-status` and tell the owner about anything
  uncommitted, unpushed or unmerged.

## Version control

This is a colocated Jujutsu/Git repository. Use `jj status`, bounded `jj log`, and
`jj diff`; treat `@` as the working-copy commit and preserve unrelated changes.
Inspect `jj op log` before recovery. Avoid Git worktree/history rewrites and do
not add co-author trailers.

T3 Code threads run in Git worktrees under `~/.t3/worktrees/`, created from
`origin/main` and set up by `make bootstrap`. They have no `.jj`, so use plain `git`
on the thread's branch there. Untracked files stay in the main checkout,
`~/Code/seatwatch`: `data/`, `output/`, `.env`, `.scratch/` and `PROGRESS.md`. Read
them there; never copy `data/registrar_archive/` into a worktree. If a command must
write to a single SQLite database, clone only that `.db` file (`cp -c`) into the
worktree's `data/` or `/tmp`, and run `make worktree-clean` (automatic on T3 settle)
when done.

Cloud sessions have no `jj`; use plain `git` on a feature branch there.
`scripts/dev/cloud_setup.sh` runs from `.claude/settings.json` at session start and
installs Python and npm dependencies. Cloud sessions have no `.env`, no
production access, and no `data/` databases; tests use temporary fixtures.

## Registrar calendar

Milestones, deadlines, and semesters live in `settings.toml`; the scheduler polls
fastest around them and is stopped between periods. Read the next milestone there
to tell if production is live; deploy only well outside a milestone window.

## Skills

Load from `.agents/skills/` when relevant:
- `seatwatch-storage`: SQLite, snapshots, Litestream, analysis.
- `seatwatch-telegram`: channel reports, bot, digests, deep links, Mini App API.
- `seatwatch-dashboard`: `frontend/`, site publication, the Worker.
- `seatwatch-production`: VM, systemd units, deploys, permissions.

## Issues and docs

Issues live in GitHub Issues (`gh` from this checkout).

For large or ambiguous work, write a short spec in `docs/plans/<plan>/spec.md` first: goal,
decisions, scope and checkable outcomes. Build it in one thread. Delete
completed specs once shipped, and promote lasting architectural decisions into
`docs/architecture.md` (no separate ADRs).
