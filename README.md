# SeatWatch

SeatWatch downloads registrar spreadsheets, stores enrollment history in
SQLite, reports changes to Telegram, and publishes a static dashboard as
Cloudflare Workers Static Assets. The dashboard has separate Overview, Courses,
and Course pages. The Overview includes Watching. Telegram users can also watch
courses or sections in a private chat.
Design and glossary: [`docs/architecture.md`](docs/architecture.md). Production,
publication, and Telegram operations: [`docs/operations.md`](docs/operations.md).

## Setup

Requirements: Python and Node.js versions from `.python-version` and
`.node-version`, [`uv`](https://docs.astral.sh/uv/), and
[`jj`](https://jj-vcs.github.io/jj/) for normal repository work.

```bash
jj git clone https://github.com/dovyjonz/seatwatch
cd seatwatch
make bootstrap
```

For an existing Git checkout, run `jj git init --colocate .` once. Copy
`.env.example` to `.env` and set only the credentials and endpoints you need; keep secrets out of
`settings.toml`, which holds semesters, URLs, milestones, timezone, paths, and
website settings.

## Commands

```bash
seatwatch db initialize --semester "Fall 2026"  # create a semester's storage (never implicit)
seatwatch poll                         # download and store the latest spreadsheet
seatwatch poll --file F.xls            # store a downloaded file under its configured semester
seatwatch poll --semester "Fall 2026"  # poll a specific semester
seatwatch status "CSCI 151"            # inspect current enrollment
seatwatch report --stateful            # report new changes
seatwatch run                          # poll, report, and generate the dashboard
seatwatch schedule                     # run the monitoring daemon
seatwatch bot                          # run private Telegram subscriptions
seatwatch deploy                       # generate the dashboard
seatwatch deploy --deploy              # generate and `wrangler deploy` the site Worker
seatwatch deploy --dry-run             # generate, then `wrangler deploy --dry-run` (no upload)
seatwatch deploy --upload-only         # deploy the existing output without regenerating
seatwatch baseline                     # mark the latest snapshot reported; sends nothing
seatwatch rehearse                     # one poll+report cycle on a scratch copy, nothing sent
seatwatch analyze                      # list saved DuckDB queries (analysis/*.sql)
seatwatch analyze fill_curves_by_department --csv out.csv
seatwatch db stats
seatwatch doctor
```

Add `--no-telegram` to `report`, `run`, or `schedule` for local operation; put the
global `--debug` option before the command. `seatwatch --help` is the full reference.

## Development

```bash
make check-fast        # Python format, lint, types, and tests
make check             # add frontend lint, typecheck, unit tests, and build
make dev               # serve the site with synthetic data on a free port
make test-browser      # Chromium and iPhone WebKit tests
make worker-check      # dry-run the site deployment
make deploy-vm REV=<revision> UNIT=<unit>.service   # authorized VM deploy only
```

## Layout

```text
src/seatwatch/  automation, data, reporting, services, subscriptions, website
frontend/              Vite pages and shared design system in src/ui/
workers/site/          Static Assets configuration for frontend/public
data/previews/         Private states and PNGs served by the bot at /preview/*
scripts/               server setup and maintenance; scripts/dev/ is local tooling
analysis/              saved DuckDB queries for `seatwatch analyze`
docs/                  architecture, operations, writing rules and plans
tests/                 Python tests, in folders that mirror src/seatwatch/
settings.toml          non-secret configuration
```

Runtime databases, downloads, reports, generated site output, logs, caches, and
coverage are ignored by version control.

This is a personal, educational project.
