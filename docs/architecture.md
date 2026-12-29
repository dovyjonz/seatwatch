# Architecture

SeatWatch downloads registrar spreadsheets, stores enrollment history in
SQLite, reports changes to Telegram, and publishes a static dashboard as
Cloudflare Workers Static Assets. Telegram users can also watch courses or sections
in a private chat or in the dashboard opened as a Telegram Mini App.

```text
registrar XLS → automation/ → data/ (per-semester SQLite)
                                ├─ services/reporting → reporting/ → Telegram channel
                                │                     └─ subscriptions/ (bot DB, digests)
                                └─ services/website → website/ → static site → wrangler deploy
Telegram → Cloudflare Tunnel → bot (subscriptions/): webhook + Mini App API
workers/site            Static Assets configuration for the site
frontend/               Vite multi-page website source
```

## Glossary

- **Naming**. Use SeatWatch in prose and on the site. Use `seatwatch` for the
  Python package, CLI, systemd units, Linux group, and Worker. Use “registrar”
  only for the university registrar. Keep the GCP project ID and the legacy Pages
  redirect documented in [Operations](operations.md).

- **Enrollment snapshot**: the complete stored registrar state for one semester at
  one observed time.
- **Report cycle**: comparison of the latest snapshot with the last reported
  snapshot, followed by a channel report when the changes are reportable.
- **Reportable change**: course or section presence, enrollment, or capacity
  change. Instructor-only changes do not trigger reports or
  digests; they are a channel update.
- **Channel report**: the full Telegram report sent to the configured channel chat.
- **Channel update**: a channel post about a changed priority list, forecast,
  professor or registration date. It compares the current state with `data/announced/`, the state
  readers were last told about. Coming changes from registrar emails count too.
  Watchers get a private copy cut down to their watches, outside the digests.
- **Subscription target**: one course or section in one semester watched by one
  Telegram user.
- **Notification batch**: the durable personal-notification work for the exact
  snapshot pair used by a successful channel report.
- **Deliverable batch**: a batch whose channel send and reporting-log entry both
  succeeded.
- **Personal digest**: the changes in a deliverable batch that one user may act on.
- **Developer diagnostics access**: optional private `/test` command shown only to
  the operator in `TELEGRAM_BOT_TEST_USER_ID`. It never restricts ordinary users.
- **Enrollment store**: the per-semester SQLite database; the enrollment source of
  truth.
- **Priority list**. The registrar's per-semester PDF of course requirements and
  registration priorities. SeatWatch stores parsed rules and requisite text in
  `data/priorities/<semester-slug>/latest.json`. The first matching priority tier
  determines a student's round, with the fourth tier sharing round three.
- **Your round**. The first registration round whose priority rules match your
  school, major and year. The registrar's schedule determines your slot within it.
  A course whose priority cells are all blank is open to everyone from round one.
  Priorities are cumulative: a student listed in one round may also register in every later
  one. Registration closes about an hour before the next round opens, and stays open after
  round three.
- **Forecast**. Offline-trained estimates of when each section will fill, stored
  in `data/forecasts/<semester-slug>.json` and published as an optional site blob.
- **Verdict**. A forecast label using the section's estimated fill risk at your
  slot or the course's eligibility rules. Once your slot opens or a section
  fills, live enrollment takes precedence.
- **Bot store**: the separate SQLite database for users, subscriptions, batches,
  and delivery state. It never copies enrollment state.
- **Watch deep link**: `t.me/<bot>?start=watch_<semester>_<course>`, placed on each
  course code in a channel post; the bot confirms before it adds the watch.
- **Mini App**: the generated dashboard opened inside Telegram; it adds Watch and
  Unwatch buttons that call the bot's `/miniapp/*` API with signed `initData`.
- **Connected browser**: a browser linked to a Telegram account with Telegram's login. It
  uses the bot's watches and profile instead of its own, through the Mini App's routes and
  a session cookie, and keeps the last loaded list to show while the bot is down.
- **Generated dashboard**: static HTML and immutable data files in `frontend/public`,
  deployed as the Static Assets of the `workers/site` Worker.

## Enrollment storage

Each semester has one database such as `data/enrollment_fall_2026.db`. Published
terms use schema v3 (`PRAGMA user_version = 3`); a database with any other version is
rejected on open. v3 differs from v2 only in allowing `capacity_count = 0`: the registrar
lists some courses without seats, and they are stored and shown as "No seats". Older,
unpublished terms stay at v2; only forecast training reads them, and it reads both versions. Schema changes are
forward-only migrations in code; do not add silent schema upgrades or JSON snapshots. New
semesters are created only by `seatwatch db initialize --semester "<name>"`, never implicitly
at runtime. SQLite is authoritative for presence, enrollment, capacity, and overall fill; raw
spreadsheets are input, not a read path.

| Table | Purpose |
|---|---|
| `course_catalog`, `section_catalog` | Stable identities (`course_code`; `(course, section_code)`) |
| `state_snapshot` | Ordered observations: `sequence_no`, `observed_at`, `last_seen_at`, `overall_fill`, `state_hash` |
| `course_latest_state`, `section_latest_state` | Present entities only; removal deletes the row |
| `course_change_event`, `section_change_event` | Append-only `ADD`/`UPDATE`/`REMOVE` with old and new values |
| `state_checkpoint`, `course_checkpoint_state`, `section_checkpoint_state` | Complete state for bounded reconstruction |
| `reporting_log_v2` | Last reported snapshot and whether it had changes |

Exact columns and constraints are in `src/seatwatch/data/checkpointed_state.py`.

### Write model

Use foreign keys and short transactions; never hold a transaction across network or
filesystem work.

A distinct canonical state writes, in one transaction: a snapshot row, one event
per changed course or section, latest-state updates (only changed rows), and a
checkpoint when due. An identical consecutive observation only advances the newest
snapshot's `last_seen_at`. Returning to an older state after a different one creates
a new snapshot even though `state_hash` repeats; the hash is not unique.

A checkpoint holds every present course and section. It is created for the first
state and for the first state reaching 96 distinct states or 2,048 course and
section events since the previous checkpoint.

### Invariants

1. `sequence_no` (ascending `observed_at`, contiguous per semester) is the only
   ordering key. `snapshot_id` is an identity, never an order.
2. Every snapshot reconstructs from the nearest preceding checkpoint plus events in
   `sequence_no` order, and latest-state tables equal reconstruction of the newest
   snapshot.
3. Additions and removals are explicit events. An `ADD` has only new values, a
   `REMOVE` only old values, an `UPDATE` both with at least one change.
4. Instructor removal is `old -> ""` and reappearance is `"" -> new`; absence and a
   blank instructor are different.
5. Deduplication never changes `observed_at`, event times, or history hashes.
6. `last_seen_at` is never earlier than `observed_at`.

### Storage verification

Use temporary SQLite files for tests. Check observable reads, idempotency,
`integrity_check`, and `foreign_key_check` in proportion to the change.

### Persisted and derived values

Persisted: identities, presence, enrollment, capacity, section type, instructor,
title, department, timestamps, `overall_fill` (computed from all filtered registrar
rows before section deduplication, so not reconstructible), event old/new values,
checkpoints, and the SHA-256 `state_hash` (semester, `overall_fill`, sorted courses
and sections with their values; never IDs or timestamps).

Derived: section fill (`enrollment / capacity`); `OPEN` below 0.75, `NEAR` from 0.75
up to 1.0, `FULL` at 1.0 or more; course average fill; a course is filled when every
section of at least one section type is full; course totals are the minimum of the
per-section-type sums.

## Subscription storage

`data/telegram_bot.db` belongs to the private bot and contains no enrollment copy.
It uses foreign keys, WAL, a busy timeout, idempotent unique keys, and short
`BEGIN IMMEDIATE` transactions; network calls never run inside a transaction.

| Table | Purpose |
|---|---|
| `bot_user` | Private chat identity, activity, retention timestamps |
| `subscription` | Semester-scoped course and section watches |
| `site_session` | Connected browsers: a hash of each session token and its last use |
| `notification_batch` | Exact channel-reported snapshot pair and lifecycle |
| `batch_recipient`, `batch_subscription` | Recipients and targets frozen at staging |
| `delivery` | Retry, lease, chunk progress, terminal state |
| `sent_alert` | Alerts of the last hour and the sections they offered |
| `live_list` | The pinned My watches message, what it shows and when to check it |

Completed batches are kept 90 days. Inactive users without subscriptions are
removed after 180 days; subscribed users stay until they clear or delete their data.

## Control storage

`data/control.db` (package `seatwatch.control`) is shared by the scheduler and the
bot and owns no enrollment data. Both processes write it, so it is SQLite in WAL mode
with a busy timeout and one short connection per call. The scheduler also holds one idle
connection, so its calls don't each flush and delete the WAL.

| Table | Written by | Purpose |
|---|---|---|
| `runtime_milestones` | bot | Hidden milestones added from the operator menu or registrar email |
| `requests` | bot, then scheduler | Queued check, site and priority work, its outcome, and whether the operator was told |
| `scheduler_status` | scheduler | One JSON status document, rewritten every 15 s |
| `log_records` | both | Newest 200 redacted warnings (plus `Heavy job` lines) per process |
| `announcements` | bot | Each registrar email once per message id, parsed |

### Notification delivery

Personal alerts describe the same snapshot pair as the channel report, so they are
coupled to it:

- A batch is staged before the channel send. After the channel send succeeds and
  the reporting-log row is written, the batch becomes deliverable.
- Recipients and subscription row IDs are frozen at staging; later subscriptions,
  including unsubscribe and re-subscribe, never receive that batch.
- A pending batch is recovered only if it has its own channel-success marker and the
  exact current snapshot has a reportable reporting-log row.
- A digest is sent only when a watched section opens, opens again, becomes almost full
  (three seats or fewer left and at least three quarters taken), fills or loses its seats,
  or a course or section is added or removed. Other seat changes come along folded, never
  alone. A digest that only says sections filled is silent. A course watch supersedes
  overlapping section watches.
- When a section fills within an hour of the alert that offered it, the bot edits that
  alert instead of sending a message, because an edit makes no sound. If the edit can't be
  made, or there is other news, the digest goes out as usual. An alert whose buttons
  turned it into something else is never edited.
- Each user has at most one pinned My watches message, sent silently with `/watches` or
  after their first digest and edited after alerts are out, only when a row changes. One
  the user deleted comes back only with `/watches`. Asking for the list again replaces the pinned one.
- A channel failure produces no digest. `--no-telegram` and debug runs create no
  batches. Unsubscribing before dispatch skips queued work.
- Delivery is retryable and restart-safe at chunk boundaries. If Telegram accepts a
  message but the process crashes before SQLite records it, the last chunk may be
  sent again; durable progress is favored over exactly-once.
- The poller activates batches in another process, so the bot's idle delivery loop
  backs off from 1 to 30 seconds and resets when it finds work; a new batch can wait
  up to 30 seconds. The snapshot comparison is computed once per batch, not per
  recipient. The Mini App caches the active semester for 30 seconds and touches a
  user at most every 5 minutes.
- The bot receives updates by webhook through a Cloudflare Tunnel and runs as its
  own process, separate from the scheduler, so it can be
  operated or removed without touching enrollment history. The Mini App writes
  through the same store functions as the chat commands.

## Replication

Litestream continuously replicates every enrollment database and `data/telegram_bot.db` to R2
and replaces manual backups. Restore with `scripts/restore_litestream.sh` into a new file;
never overwrite a live database.

## Runtime configuration

`settings.toml` and `.env` load once through pydantic-settings
(`seatwatch.config`). Invalid configuration fails at startup; secrets are
`SecretStr` values read only from the environment. `get_settings()` gives typed
access.

The scheduler derives a `Schedule` from milestones in `settings.toml` and a small
`Cadence` state machine from tier tables (quiet 5/15/30 minutes with backoff, burst
down to 10 seconds, with an upper limit on the interval around milestones). One poll runs
at a time. A poll whose parsed rows
match the previous poll's digest skips the write, compare, and publish but still
counts as healthy and pings the heartbeat. Parsing and the SQLite write run in a
worker thread.

Heavy work (the priority list refresh, then the site build and upload) goes through one
queue in the scheduler, the only place that knows when the data changed. It runs
one job at a time, also around milestones, and rests 2 minutes after each site build.
Polls and reports never wait for
it. Each job runs as a child process in its own memory-capped `systemd-run --user` scope
at low CPU and I/O priority, so it cannot starve or take down the poller. There are no
separate timers for heavy work, and a running job is not stopped at a milestone: a build
cut off halfway can leave files that break later builds.

## Analysis

SQLite stays the write path. Cross-semester analysis (`seatwatch analyze`, `analysis.py`)
attaches the per-semester databases to DuckDB read-only and exposes cross-semester views;
never write to SQLite from it. Saved queries live in `analysis/`.

## Static dashboard read model

The dashboard has no backend. Each semester has a stable pointer
`data/<semester>/manifest.json` (`Cache-Control: no-cache`) naming the current and
previous immutable manifests `data/<semester>/manifests/<build-id>.json` and inlining
the current one as `currentManifest`, so first render skips a round trip; blob URLs
still resolve against the `current` file, and a missing or invalid inline copy falls
back to fetching it. Manifests
reference canonical JSON blobs addressed by SHA-256, `data/blobs/<sha256>.json`;
manifests and blobs are cached for a year as `immutable`.

The immutable manifest uses `manifestVersion: 3` and `dataModelVersion: 3`.
It holds `buildId`, `semester`, `generatedAt`, `currentSnapshot` (id,
`observedAt`, `overallFill`), and references for `summary`, `courseIndex`, and
each department under `departments`. Each reference carries `schemaVersion`,
`url`, `sha256`, and `bytes`.
Optional references are `forecast`, `forecastLive`, `priorities`, and `tags`.

- **Summary v2** contains semester identity, `lastReportTime`, `snapshotCount`,
  `currentSnapshot`, `asOf`, `openSlotIndex`, `termEnd`, and `sectionTypeNames`.
  `milestones` carry time, label, kind, round, group, and the totals and count of
  full sections at each opened slot. The summary also carries `totals`, stepped
  `semesterHistory`, `slotRecap`, `dayWindow`, department totals and sparklines,
  `recentEvents`, `reopenSummary`, and the event timestamp table. Compact course
  rows carry identity, title, instructors, fill and section counts, availability,
  limiting-type enrollment, capacity and seats left, `atSlotStart`, and `fullBy`.
  Semester and department seats, now and over time, are the sum of these course rows, so
  a student who needs a lecture and a seminar counts once. Section counts cover every section.
- **Department v2** contains `semester`, `department`, `timestamps`,
  `extraChangeTimestamps`, and `courses` with current section detail, compact
  stepped histories, and raw `events` for historical reconstruction and previews.
  The department's classified `changes` carry a timestamp index, course, section,
  kind, and kind-specific values. Course pages fetch the department they display.
- **Course index v1** contains `semester`, `generatedAt`, a chip timestamp table,
  and a `courses` map. Each row has `sections` (code, type, enrollment, capacity),
  `spark`, `capDeltas`, `chips`, and `level`. The Courses page and Overview
  Watching load one index per semester.

The read model is built by folding `course_change_event` and `section_change_event`
rows over the semester's first checkpoint, in `sequence_no` order, so its cost scales
with the number of changes rather than snapshots times sections; histories are kept
as runs of constant values. The semester checksum (data, milestones, archived state)
is taken before the data is read, so a snapshot stored during a build is published
by the next one.

Publication order is blobs, then the versioned manifest, then the pointer. An
unchanged build writes no blobs and leaves the pointer byte-identical. Cloudflare
versions each deploy atomically, so rollback is `wrangler rollback`.

### Raw JSON sizes

Refresh this table with `make site-generate && make site-sizes`.
The summary and largest department measurements below come from ticket 03,
which superseded ticket 02. Course index measurements come from ticket 04.
The size tool labels these values KB and divides raw bytes by 1,024.

| Semester | Summary (≤160 KB) | Largest department (≤175 KB) | Course index (≤110 KB) |
| --- | ---: | ---: | ---: |
| Fall 2025 | 99.8 | MATH 77.5 | 68.2 |
| Fall 2026 | 128.8 | MATH 125.9 | 76.2 |
| Spring 2026 | 111.2 | MATH 93.9 | 62.9 |
| Spring 2027 | 59.2 | MATH 21.8 | 44.4 |
| Summer 2025 | 20.2 | MATH 9.0 | 8.7 |
| Summer 2026 | 40.7 | CHEM 30.8 | 9.9 |

## Website pages

| Route | Page | Vite entry under `frontend/src/` |
| --- | --- | --- |
| `/` | Redirect to the latest published semester | |
| `/semesters/<semester>/` | Overview, including Watching | `pages/overview.ts` |
| `/semesters/<semester>/courses/` | Courses | `pages/courses.ts` |
| `/semesters/<semester>/updates/` | Channel updates, once a term has any | `pages/updates.ts` |
| `/courses/<semester>/<course>/` | Course, including archived course routes | `pages/course.ts` |
| `/404.html` | Static Assets 404 | `components/header.ts` |
| `/preview/*` | Bot-hosted Open Graph PNGs on the Tunnel hostname | |

Python renders the page shells from `src/seatwatch/website/templates/`. Design
tokens, base styles, shared components, and page styles live in
`frontend/src/ui/`. Shared DOM components and browser models live in
`frontend/src/components/` and `frontend/src/model/`.

## Decisions worth remembering

- SQLite stays; one database per semester isolates identity, replication, and rollback.
- Fill, status, and averages are derived, not stored.
- Latest-state tables plus checkpoints keep reads simple and replay bounded;
  pure event sourcing and full snapshots per change were rejected.
- No dynamic web backend for the dashboard; static output served as Worker Static
  Assets is intentional: asset requests are free and never invoke the Worker, so
  traffic cannot exhaust the free plan's daily Worker-invocation cap. The bot renders `/preview/*` on demand from private states in
  `data/previews/`, serializes draws and caches immutable PNGs alongside the states.
- The Telegram Mini App API is validated in the bot process, with no Worker in the
  path. The bot already owns the token (needed to verify `initData`) and the bot
  store, so a Worker would only proxy to it, cost an invocation per call, and need
  a second credential path to the store. The bot serves `/miniapp/*` next to its
  webhook from one small ASGI app (python-telegram-bot's custom-webhook pattern),
  behind the same Tunnel hostname; the user always comes from verified `initData` or a
  connected browser's session cookie.
- Runtime milestones are the one exception to deriving scheduler behavior from
  `settings.toml`: the scheduler merges uncancelled ones from `data/control.db` into its
  `Schedule` (polling and report frequency only; never the site, slot
  forecasts or bot text), so a registrar announcement can speed up polling without a
  commit and a VM sync. Configured milestones stay in `settings.toml`.
- One monolithic semester JSON and one blob per course were rejected in favor of
  department-level blobs.
- Use a multi-page architecture with static HTML and a Vite entry per page.
  Cross-document view transitions enhance normal navigation where supported.
- Render enrollment histories as SVG step graphs. Slot columns expand the first
  minutes of each round, and pointer and keyboard scrubbing expose precise values.
- Classify events once in Python and publish the classified changes alongside the
  raw events used by previews and historical reconstruction.
- Self-host IBM Plex Sans, IBM Plex Sans Condensed, and EB Garamond through
  Fontsource.
- Follow the system color scheme in regular browsers and Telegram's color scheme
  in the Mini App. There is no theme toggle.
