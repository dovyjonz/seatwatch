# Operations

Commands: `make help` and `seatwatch --help`. Times use `Asia/Almaty`. Never print
`.env`, tokens, chat IDs, process environments, or unrestricted journals.

## Production

| Item | Value |
|---|---|
| Host | OVH VPS `51.68.225.15`, shared with MusicRoomBot (see [Shared host](#shared-host)) |
| Former host, stopped 15 Dec 2026 | Google Cloud `registrarmonitor` / `instance-20260501-152532` / `us-east1-c` |
| OS | Ubuntu 24.04 |
| Project root | `/srv/seatwatch` |
| Runtime user / SSH operator / shared group | `seatwatch` / `ubuntu` / `seatwatch` |

| Unit | Purpose |
|---|---|
| `seatwatch.service` | scheduler, reports, and the heavy jobs: priority refresh, dashboard publication |
| `seatwatch-bot.service` | private subscriptions, digest delivery, and the Mini App API |
| `seatwatch-tunnel.service` | Cloudflare Tunnel (`cloudflared`) forwarding the bot hostname (Telegram webhook and Mini App API) to the bot's loopback listener |
| `seatwatch-litestream.service` | continuous replication of every SQLite database to R2 |

`setup_vps.sh` still generates `seatwatch-network-watchdog.*`, a Google Cloud leftover that
is not installed on the VPS; slice 3b of the [OVH migration](plans/ovh-migration/spec.md)
deletes it. Cron is not an execution path. The scheduler is stopped between registration
periods, so check live unit state before assuming anything is running.

`scripts/setup_vps.sh` generates the units but never installs, enables, starts,
stops, or restarts any of them. The scheduler and the bot are separate units and
must stay separate. The tunnel needs `scripts/cloudflared-config.yml` (untracked,
from `scripts/cloudflared-config.yml.template`) and the Litestream unit needs the
`litestream` binary plus the R2 variables in `.env`.

Run it as the SSH operator, naming the runtime account, so the units run as that
user and not as the operator:

```bash
RUNTIME_USER=seatwatch scripts/setup_vps.sh
```

The scheduler and bot units run `.venv/bin/seatwatch` directly (no `uv run`, so no
start-up cost and no chance of a sync). The operator owns `.venv` and syncs it; the
runtime user cannot write to it.

Resource limits (override via `SCHEDULER_MEMORY_*` / `BOT_MEMORY_*` when running the
script): the scheduler gets `MemoryHigh=300M`, `MemoryMax=400M`, and
`OOMScoreAdjust=-500` so it is the last process the kernel kills; the bot gets
`MemoryHigh=200M`, `MemoryMax=300M`, and `OOMScoreAdjust=-200`. The scheduler unit
also sets `XDG_RUNTIME_DIR=/run/user/<runtime uid>`, because the scheduler runs each
heavy job in its own `systemd-run --user --scope` (`seatwatch-heavy-<job>`) with a
separate memory cap and low CPU and I/O priority. That needs the runtime user's systemd
manager running with no login session, so setup runs
`sudo loginctl enable-linger <runtime user>` (it warns with the command if sudo is not
available).

After re-running setup and installing the units, verify on the VM:

```bash
loginctl show-user <runtime user> --property=Linger          # Linger=yes
cat /sys/fs/cgroup/user.slice/user-<uid>.slice/user@<uid>.service/cgroup.controllers
                                                             # must list "memory"
sudo -u <runtime user> XDG_RUNTIME_DIR=/run/user/<uid> \
  systemd-run --user --scope -p MemoryMax=64M true           # exits 0
systemctl show seatwatch.service -p MemoryMax -p OOMScoreAdjust
```

Memory controller delegation to `user@.service` is the default on modern systemd; if
`memory` is missing, `MemoryMax` on the job scopes is silently not enforced.
`scripts/tune_vm.sh` installs the drop-in that fixes it (see "VM tuning").

### Polling and reports around milestones

Whatever the activity, polls run at least every minute from 5 minutes before a milestone,
every 30 seconds for its first 10 minutes, every minute until 30 minutes after, and every
5 minutes until 2 hours after. A burst of changes polls every 10 seconds. One poll runs at
a time, and none starts in the 35 seconds before a milestone, so the opening poll is
never late. A significant change is reported to the channel, and queued for private
digests, right after the poll that found it, with no minimum time between reports.

### Heavy work

The scheduler runs one heavy job at a time. When several jobs are due, it runs the
priority refresh first, then the live re-forecast, then the site build and upload.
Jobs also run around milestones: on the OVH VPS a build and upload takes about 30 seconds
of wall time and 20 of CPU, at a lower priority than polling. The priority
refresh and site build are due at startup. A failed job is retried after 10 minutes.
After a build the next one waits 2 minutes. Don't shorten this much: only the previous
build's files stay published for pages that are still loading. The build following a live re-forecast skips this rest.

The live re-forecast becomes due 30 minutes after a visible registration slot opens,
for semesters with a frozen forecast and slots still to come. It waits for a successful
poll started at least 20 minutes after the opening. An unchanged poll counts. After
the next slot opens, any missed update expires. After a restart the scheduler requires
a successful poll and checks the live file's `asOf.slot` before running again. No
separate timer runs the job.

The journal shows `Heavy job <started|finished|failed> name=… duration_s=…`.

Job scopes outlive a scheduler restart; the new process starts no heavy work while a
`seatwatch-heavy-*` scope is still active. `seatwatch deploy`, `seatwatch priorities
refresh` and `seatwatch forecast live` bypass the queue when run by hand. Keep manual
runs clear of other heavy jobs.

### Channel updates

During registration (14 days before the first slot to the last deadline) the scheduler
also posts to the channel when:

- the priority list changes: every changed course, largest change first;
- the forecast changes, after a live re-forecast or a new build: sections with free seats
  whose chance of being full moved by 10 points or more. This post is silent;
- a section's professor changes;
- a slot or deadline in `settings.toml` moves, after a restart. Hidden `_` labels don't count.

- a registrar email to all students warns of a coming change, postpones registration, changes
  class times or classrooms, gives key dates or is an `[IMPORTANT]` notice. Changes already in force are left to the other
  posts, and replies and untagged emails are never shown.

Watchers get a private copy cut down to what they watch, fitted to their `/profile`:

- Forecast copies cover only the reader's next opening for each course.
- Priority list copies start with the reader's slot and are silent when it didn't change.
- Professor, section email and seat change messages end with the reader's slot.
- Date changes go to everyone who watches something that term, without the slots of
  other years. Postponements go to all of them.

The scheduler queues the copies in the bot store and the bot sends them.

It checks after each priority refresh, live re-forecast and new email, and at :15 and :45,
which also retries a failed post. `data/announced/<semester-slug>/` holds the state last
announced, and `posts.jsonl` there logs every update posted to the channel; the site lists them at
`/semesters/<semester-slug>/updates/`. Without a
state file the current state is recorded and nothing is posted, except a live forecast,
which is compared with the forecast it updates. Delete a state file to skip a waiting post.
`--no-telegram` and dry runs post and record nothing.

### Deploy

Sync and restart are separate steps. `make deploy-vm REV=<revision>` runs
`scripts/deploy_vm.sh sync`: fetch and check out the revision on the VM, `uv sync
--locked`, and `npm ci --prefix frontend` only when the frontend lockfile changed. It
restarts nothing, so running processes keep the old code. Add `UNIT=<unit>.service`
to also run `scripts/deploy_vm.sh restart`, which restarts that one unit only if it
is currently active, then waits `HEALTH_WAIT` seconds (default 30) and fails if the
unit leaves `active` or restarts on its own. A stopped unit is never started; in
particular the scheduler stays stopped between registration periods. The bot has no
health endpoint, so its check is the stable `active` state. Deploy only when explicitly
authorized. Don't deploy changes to polling code, or restart the scheduler, close to a
milestone. Everything else can go out at any time.

Configuration comes from the environment: `VM_HOST`, `VM_PATH`, optional `VM_USER`
and `VM_REMOTE`. Plain `ssh` is the default. `gcloud compute ssh` uses its own key
and known-hosts, so with it set `VM_SSH=gcloud`, `VM_HOST=<instance name>`, and
`GCLOUD_SSH_ARGS="--project $PROJECT_ID --zone us-east1-c"` using the project ID
from the table above. Pushing the revision first is required.

Installs always run here as the SSH operator, which owns `frontend/node_modules`
(group-readable for the runtime user). Do not run `npm install` or `npm ci` as the
runtime user.

### Period start and stop

End of a period: stop `seatwatch.service` (authorized), then run
`scripts/healthcheck_pause.sh` on the VM so the Healthchecks.io check does not alert
while polling is deliberately off. It calls the management API
(`POST /api/v3/checks/<uuid>/pause`) with `HEALTHCHECKS_API_KEY` and
`HEALTHCHECKS_CHECK_UUID` from `.env` and prints no secrets. Start of a period:
sync and verify first (`seatwatch doctor`), then start the scheduler. The check
resumes by itself on the first successful poll's ping; there is no separate resume
step. Create the read-write API key in the Healthchecks.io project settings.

### Pre-registration checks

1. Run `seatwatch doctor` to check local prerequisites and see the active term's
   last recorded successful poll, last change, last reported state, and any
   changes waiting to be reported. Unchanged polls update the saved poll time
   at most once every 10 minutes.
2. Run `seatwatch doctor --telegram` to check whether the bot can post in the
   channel. It sends no message. Exit code 0 means the bot can post, 1 means the
   check failed, 2 means the channel is unavailable, and 3 means the bot lacks
   posting rights.

After a long stop, before the first start:

1. `seatwatch rehearse [--semester S]` copies the semester database to a scratch
   directory (all `DIRECTORIES__*` paths redirected), clears the Telegram, Cloudflare,
   heartbeat, and Sentry credentials, runs one download, store, and report cycle on the
   copy, and checks that the live database files are unchanged. It prints whether the
   download and parse worked, the parsed size, whether a snapshot was stored, and the
   catch-up report size. `--keep` leaves the scratch directory for inspection. It
   sends, queues, and deploys nothing.
2. `seatwatch poll` (storage must already exist via `seatwatch db initialize --semester S`;
   polling never creates it) stores the current state, then `seatwatch baseline [--semester S]`
   records the latest snapshot as reported (it prints the old and new snapshot ids).
   Otherwise the first start would post everything that changed since the last
   report to the channel and queue subscriber digests for it. Baseline sends nothing
   and is safe to repeat. Both change the live database, so they need explicit
   authorization like any other production write.

### Registrar TLS

Downloads always verify the registrar's certificate. `data_source.ca_bundle` in
`settings.toml` names a PEM file with the intermediate and root certificates; create
it on the polling host with `scripts/fetch_registrar_ca.sh` (defaults to
`data/registrar-chain.pem`) and re-run it if the registrar changes its chain.
`scripts/fetch_registrar_ca.sh` exits non-zero if the connection fails, no
certificate is sent, or the written chain does not verify. `seatwatch doctor` warns when
any certificate in the bundle expires within 30 days; refresh it then. Without a
bundle, system verification applies. The registrar file embeds a generation
timestamp, so its bytes differ on every download; the scheduler instead compares a
digest of the parsed rows with the previous poll's, and an unchanged poll skips the
snapshot write, comparison, report, and publish. `data/downloads` keeps the newest 5
files and `data/changes` the newest 200 channel posts, as the sent `.html`. Text reports
(`*.txt`) from before rich channel posts are no longer read or pruned; delete them
once on the VM with `rm data/changes/*.txt`. Each download attempt logs
`Download <ok|failed> … status=… bytes=… duration_s=… error=…` (it is cut off after 35
seconds in total) and each poll logs `Poll <status> duration=… peak_rss=…`; each
generation phase logs its duration and peak RSS, and each digest batch logs
`Digest batch processed … peak_rss_mb=…`.

### Priority lists

The scheduler runs `seatwatch priorities refresh` when it starts and an hour after each
success (see "Heavy work"). The refresh stops when the
scheduler is stopped. It covers terms with a `priorities_url`, from 14 days before the
first registration slot through the last deadline, and keeps refreshing data through the
code freeze. A changed list makes the site due for a build. An explicit
`--semester` refreshes that term outside the window as well. Changed downloads are
archived with their parsed JSON under `data/priorities/<semester-slug>/`. Consumers
read `latest.json`.

Use `seatwatch priorities parse <pdf> --semester "<name>"` for an offline import and
`seatwatch priorities show --semester "<name>" --year 3 --major "Computer Science"`
to inspect the result. For a PDF from the archive, pass `--archived` so the
list records an unknown fetch date and retains the PDF creation date. The site
publishes archived priorities for comparison without generating a handbook tags blob.

```bash
uv run seatwatch priorities parse data/registrar_archive/requirements/spring_2026_4bd97b79c295.pdf --semester "Spring 2026" --archived
```

Run the import as the runtime user in the deployed checkout. The next authorized
website build detects the changed `latest.json` checksum and includes the Spring
2026 priorities blob. For a manual publication between registration windows, run
`sudo -u seatwatch .venv/bin/seatwatch deploy --force --deploy` from the deployed checkout.

To use a separate data root, set
`DIRECTORIES__DATA_STORAGE` for both commands.

### Files and permissions

The operator owns source, `.git`, `.jj`, and `.venv`. The runtime user owns `data`,
`logs`, generated public output, and `output`. Both accounts are in
`seatwatch`; shared directories are setgid with default ACLs. `.env` is
`0600`, owned by the runtime user, with no shared ACL. Do not broaden the checkout
root or `.env` permissions to fix a nested-path problem.

### VM tuning

The VM has 1 GB of RAM, 2 GB of disk swap, a small slow persistent disk, and a
shared-core CPU. Goal: the poller and bot are never starved by a website build or a
registration burst, and swap and writeback do not stall them. `scripts/setup_vps.sh`
tunes the project units; `scripts/tune_vm.sh` tunes the operating system.

**Unit budget** (set by `setup_vps.sh`; use the available `*_MEMORY_*` overrides).
"Typical" is the scheduler's measured peak and the build's measured share of RAM;
the other rows are estimates until measured with `tune_vm.sh --status` during a period.

| Unit | MemoryHigh / MemoryMax | OOMScoreAdjust | CPU / IO weight | Typical |
|---|---|---|---|---|
| `seatwatch` (scheduler) | 300M / 400M | -500 | 200 / 200 | 68M |
| `seatwatch-bot` | 200M / 300M | -200 | 150 / 150 | ~90M |
| `seatwatch-tunnel` | 96M / 128M | 0 | 75 / 75 | ~40M |
| `seatwatch-litestream` | 128M / 192M | 200 | 50 / 50, `Nice=10` | ~60M |
| heavy job scope (transient, one at a time) | none / `website.build_memory_max` (600M) | 500 | 20 / 20, nice 10, ionice idle | build ~220M (23%), priority refresh ~310–360M |
| kernel, systemd, journald, sshd, guest agents | uncapped | 0 | 100 / 100 | ~150M |

The caps sum to more than RAM (resident services 1,020M, plus 600M for one heavy job).
Expected use is about 410M steady, about 630M during a build, and up to about 770M during
a priority refresh. If every cap were hit, zram and the disk swap absorb the excess, and
the kernel kills in this order: heavy job, Litestream, other processes, bot, scheduler.
The scheduler and bot also run with `MALLOC_ARENA_MAX=2`
(glibc per-thread arenas inflate RSS), the scheduler with
`NODE_OPTIONS=--max-old-space-size=384` so vite and wrangler children collect garbage
inside the build cap, and the Go units with a `GOMEMLIMIT` below their `MemoryHigh`.
`IOWeight`, `ionice -c 3`, and the build's I/O priority only take effect under the
`bfq` I/O scheduler (see `--bfq` below); with the default `mq-deadline` or `none` they
are inert, while CPU weights and memory caps work regardless.

**What `scripts/tune_vm.sh` does.** Dry run by default; it prints the current values
and the plan, and changes nothing without `--apply`. It uses `sudo`, is idempotent
(files with matching content are left alone), never restarts a project unit, never
touches `/etc/fstab`, networking, or `google-guest-agent`, and never reads `.env`.

| Step | Change |
|---|---|
| `zram` | installs `zram-tools`, sets zstd at 50% of RAM, priority 100 (disk swap, priority -2, stays as the fallback), enables `zramswap.service`. Skipped when the kernel has no zram, as on the GCP Debian cloud kernel the VM runs, so disk swap is the only swap there. If zram already holds more than 64 MiB, a settings change waits for a reboot. |
| `sysctl` | `vm.dirty_background_bytes` 16 MiB, `vm.dirty_bytes` 64 MiB (bound writeback stalls on the slow disk), `vm.vfs_cache_pressure` 50, and, only with zram, `vm.swappiness` 100 and `vm.page-cluster` 0 |
| `thp` | transparent hugepages to `madvise` (Debian defaults to `always`, which bloats small processes) |
| `journald` | persistent, compressed, `SystemMaxUse=200M`, 14 days, rate limit 5000 per 30 s; restarts `systemd-journald` |
| `timers` | `apt-daily` at 03:30 and `apt-daily-upgrade` at 04:00 `Asia/Almaty` (20 min random delay), `fstrim` Mondays 04:40, all `Persistent=false` so a boot or timer restart never triggers a catch-up run; disables `man-db.timer`. Check the next milestone in `settings.toml` first: 03:30-04:40 must not fall in a registration window. |
| `delegation` | drop-in so `user@.service` delegates `memory pids cpu io`, which the build scope's `MemoryMax`, `CPUWeight`, and `IOWeight` need. It is read when `user@<uid>.service` next starts (reboot, or restart it while no build runs). |

Opt-in only: `--disable-osconfig` stops `google-osconfig-agent` (saves tens of MB;
GCP OS Config patching and inventory stop), and `--bfq` switches the disk to the `bfq`
scheduler (makes the build's idle I/O class and `IOWeight` effective; costs some CPU).
`--skip zram,timers,...` leaves steps out.

Run on the VM as the SSH operator, naming the runtime account:

```bash
RUNTIME_USER=dmitry_s_ivanenko scripts/tune_vm.sh            # dry run
RUNTIME_USER=dmitry_s_ivanenko scripts/tune_vm.sh --apply    # only when authorized
```

Don't apply close to a milestone: installing zram and restarting journald are brief but
real activity on a 1 GB VM, and the units restart, including the scheduler. Also re-run
`scripts/setup_vps.sh`, then install the regenerated units and restart them one at a time
(each is a separate authorized action) so the new limits and environment take effect.

**Verify.** `scripts/runtime_doctor.sh --vm` (or `scripts/tune_vm.sh --status`) is
read-only and needs no sudo. It reports swap devices and zram usage, the sysctls,
THP and I/O scheduler, whether `user@<uid>.service` delegates `memory`, journald disk
usage, the maintenance timers, and each project unit's current memory and limits.
Also `swapon --show` (zram first, priority 100), `systemctl list-timers 'apt-daily*'`,
and the `systemd-run` check under "Production".

**Revert.** Each item is a file or state this script created; remove it and reload:

| Created | Undo |
|---|---|
| `/etc/default/zramswap` (original at `.seatwatch.bak`), `zramswap.service` | restore the backup, or `sudo apt-get remove zram-tools`; reboot or `swapoff /dev/zram0` |
| `/etc/sysctl.d/90-seatwatch.conf` | delete, then `sudo sysctl --system` (the old values return after reboot) |
| `/etc/tmpfiles.d/90-seatwatch-thp.conf` | delete; `echo always` to the sysfs knob or reboot |
| `/etc/systemd/journald.conf.d/90-seatwatch.conf` | delete, `sudo systemctl restart systemd-journald` |
| `/etc/systemd/system/{apt-daily,apt-daily-upgrade,fstrim}.timer.d/90-seatwatch.conf` | delete the files, `sudo systemctl daemon-reload`, restart the timers; `sudo systemctl enable --now man-db.timer` |
| `/etc/systemd/system/user@.service.d/90-seatwatch-delegate.conf` | delete, `sudo systemctl daemon-reload` |
| `/etc/udev/rules.d/60-seatwatch-io-scheduler.rules` (`--bfq`) | delete, `sudo udevadm control --reload`, reboot |
| `google-osconfig-agent` (`--disable-osconfig`) | `sudo systemctl enable --now google-osconfig-agent` |

Not done on purpose: no fstab or mount-option changes (`noatime`, `commit=`), no
`MemorySwapMax` on the scheduler (forbidding swap makes it the first thing killed under
pressure), no `vm.min_free_kbytes` or overcommit changes, and no change to the page
cache or database settings; there is no measurement yet that justifies them.

### Change boundaries

Code sharing, VM synchronization, Worker deployment (which publishes the site), database
mutation, and service state are separate actions; each production mutation needs
explicit operator authorization. A code sync does not reload a running process. After
an authorized restart, verify unit state, PID and start time, and source checksums.
A unit-file copy or `daemon-reload` does not authorize enablement or startup.

### Safe inspection

Keep journal queries to one named unit and a bounded time or line count.

```bash
ssh ubuntu@51.68.225.15 "systemctl show seatwatch.service --property=ActiveState --property=SubState --property=UnitFileState --property=MainPID --no-pager"
```

Run the CLI there as the runtime user, from `/srv/seatwatch`:
`sudo -u seatwatch .venv/bin/seatwatch ...`. As `ubuntu` it cannot read `.env`, and it
would leave files the services cannot write.

## Shared host

The OVH VPS runs SeatWatch alongside MusicRoomBot and its Postgres container.
SeatWatch runs as `seatwatch` in `/srv/seatwatch`. The operator, `ubuntu`, owns
the Compose project and runs the host watch. Keep `seatwatch` out of the
`docker` group and keep `/srv/seatwatch` inaccessible to the music bot.

| Workload | Memory budget | CPU |
|---|---|---|
| SeatWatch services in `seatwatch.slice` | 1200M soft limit, 1500M hard limit | `CPUWeight=50` |
| Website build in `user-<uid>.slice` | 1100M for the runtime user slice, 1G for the build scope | `CPUWeight=20` for the runtime user slice and for the build scope in its user manager |
| MusicRoomBot and Postgres | 384m RAM and 512m RAM plus swap per container (768m RAM and 1G RAM plus swap combined) | 1 CPU per container, Docker scopes keep the default weight of 100 |
| Host swap | 2 GiB disk swap with zswap | |

The music bot has priority under pressure. Both music containers use
`oom_score_adj: -900`, below the SeatWatch scheduler (-500), bot (-200), tunnel
(0), Litestream (+200), and build (+500). CPU weights apply among sibling
cgroups, so the unit and slice weights act at different levels of the hierarchy.
Use `scripts/tune_vm.sh --status` to review the budget after the first week.

On OVH, run `RUNTIME_USER=seatwatch scripts/setup_vps.sh` to generate the units and
the runtime user slice drop-in, or add `--no-sync` to regenerate without syncing
dependencies or changing lingering. Install `scripts/seatwatch.slice` alongside
the services and install the drop-in as
`/etc/systemd/system/user-<uid>.slice.d/90-seatwatch.conf`. Set
`WEBSITE__BUILD_MEMORY_MAX=1G` and `LITESTREAM_REPLICA_SUFFIX=-ovh` in the
runtime `.env`. The suffix applies to both enrollment and bot replicas.

The generator defaults above are for OVH. When regenerating GCP units, use
`SCHEDULER_MEMORY_HIGH=300M`, `SCHEDULER_MEMORY_MAX=400M`,
`BOT_MEMORY_HIGH=200M`, `BOT_MEMORY_MAX=300M`, and
`NODE_MAX_OLD_SPACE_MB=384` to retain their existing limits. Leave the replica
suffix unset on GCP.

The `swap` tuning step creates `/swapfile` and enables `swapfile.swap` if no swap
is active. Zswap settings are persisted in `/etc/tmpfiles.d/90-seatwatch-zswap.conf`.
The apt upgrade timer moves to 04:30 Almaty time, after the 04:00 music backup,
and fstrim remains at 04:40 on Mondays. Set `APT_UPGRADE_TIME=04:00:00` to retain
the previous apt upgrade time when tuning GCP. The music containers rotate JSON logs at
10 MB with up to three files each. The host caps the BuildKit cache at 1 GB and
prunes unused Docker images older than seven days on Sundays.

`host-watch.timer` runs every five minutes as `ubuntu` to check disk and swap use,
kernel OOM kills, failed SeatWatch units, container health, pending reboots,
music dump freshness, and errors from active Litestream. Configure its separate
`OVH host` check on Healthchecks.io with a five-minute period, a ten-minute grace
period, and the existing Telegram integration. Put `HOST_WATCH_URL` in
`/etc/host-watch.env` (0600, owned by `ubuntu`). The script sends a success ping
or a failure ping with one summary line per failed check. Run
`scripts/host_watch.sh --dry-run` as `ubuntu` to check the host without sending a
ping. The exact cutover sequence is in the [OVH migration plan](plans/ovh-migration/spec.md).

## Doctor and logs

`seatwatch doctor` (`--json`, `--output`) checks toolchains and lockfiles, required
paths with temporary write probes, frontend executables, the `ca_bundle` expiry, and SQLite integrity,
foreign keys, and schema version. Missing optional state is a warning; integrity
failures and missing required tools are errors. On the VM, run
`scripts/runtime_doctor.sh` as the application user (it runs the same `.venv/bin/seatwatch` as the units).
`seatwatch db stats` summarizes the databases.

Commands log one plain-text line per event (`time LEVEL logger: message`) to stdout
and to a single rotating `seatwatch.log` in the configured logs directory;
the level is colored only on a TTY, and `print` is kept for command results such as
tables and JSON. `doctor` emits no log lines. The `schedule` and `bot` services (or
`LOG_FORMAT=json`) log JSON lines to the journal only, with no log file; filter them
with `journalctl -u seatwatch.service -o cat | jq -R 'fromjson? | select(.level != "INFO")'`.
The scheduler also writes one JSON object per decision to
`scheduler_decisions.jsonl`. Expected no-ops are `INFO`, retryable degradation
`WARNING`, failed operations `ERROR`. Logs must not contain secrets, Telegram
identifiers, or full registrar payloads.

### Heartbeat and errors

After a successful poll, changed or unchanged, the scheduler pings
`HEARTBEAT_URL` (a Healthchecks.io check). Failed reports retry after the next
successful poll, even when the registrar file is unchanged. After 30 minutes of failed reports, the scheduler
stops pinging and sends a ping as soon as a report succeeds. Configure the check's
grace period and Telegram integration in Healthchecks.io to alert when pings stop.
A failed ping is logged (never the URL) and does not affect polling. Set `SENTRY_DSN`
(and optionally `SENTRY_ENVIRONMENT`) to report unhandled errors to Sentry; unset, it
is off. Events carry no local variables or incoming request data, and the bot
token, webhook secret and heartbeat URL are redacted before sending.

## Website publication

The dashboard is a static site generated from matching, non-empty SQLite snapshots
(`seatwatch deploy`; `--deploy` runs `wrangler deploy`, `--dry-run` runs it with
`--dry-run` after generating, `--upload-only` deploys the existing output) and served as the Static Assets
of the `seatwatch` Worker (`workers/site`). `settings.toml` defines
registrar sources, milestones, and publication settings; configured terms without
valid stored courses are not published. Terms order Fall, Spring, Summer within
registrar years.

### Routes and caching

- `/` redirects to the newest publishable semester.
- `/semesters/<semester>/` is the dashboard shell; `/courses/<semester>/<course>/`
  opens a course in it. Every course route is its own generated page, because each
  carries its own Open Graph tags.
- `/data/<semester>/manifest.json` is the revalidating pointer. Versioned manifests,
  blobs, preview images and hashed assets are immutable.
- `_headers` (security headers and the cache rules above) and `_redirects` are
  generated into `frontend/public` and applied by Static Assets.
- Static Assets requests are free and unlimited. Keep the file count under
  the free plan's 20,000 assets per version (about 1,300 now).
- Cloudflare Web Analytics: set `website.web_analytics_token` in `settings.toml`
  (a 32-character hex site token); the cookieless beacon is added to generated pages
  only when it is non-empty.

For about a minute after a publish, some Cloudflare servers still answer 404 for new files,
and `_headers` gives that 404 the same year-long caching as the file. Chromium then keeps it
even after a reload. Pages recover by themselves: `manifestData.mjs` retries missing data, and
the inline `asset-retry.js.jinja` refetches missing scripts and styles past the cache, then
reloads (six tries at most). Each publish keeps the previous build's files for open pages.

Only the old semester `.html` pages get exact redirects; old course `.html` URLs are
not redirected (one per course exceeded the 2,000-redirect limit). Unchanged pages and
data files are not rewritten. Removed courses keep their last
route and modal state. Chat apps cache link previews by URL, so live Overview and course
pages carry the preview token as `?v=<token>` in their canonical and Open Graph URLs, and
the page puts it in the address bar for people who copy it. Course pages link to Nuspace
only for codes in `website/nuspace_courses.txt`, confirmed to have a page on 15 Dec 2026;
add new codes there by hand, and don't bulk-query the Nuspace API. Generated-output
validation rejects private files, root JSON payloads, and obsolete non-index HTML.
Every page is `noindex, nofollow`; `robots.txt` lets crawlers read that directive.
`.checksums.json` and `.frontend-build-hash` stay local (`.assetsignore`).

The frontend bundle is rebuilt only when `frontend/src`, `package.json`,
`package-lock.json`, or `vite.config.mjs` change (hash in `.frontend-build-hash`), so
routine publications do not run Node builds on the 1 GB VM. Frontend builds rely
on the VM's 2 GB of swap. Wrangler uploads only
assets Cloudflare does not already have, so each deploy sends just the changed pages
and data.

### Enrollment semantics

Availability uses active sections: per section type, sum `max(capacity -
enrollment, 0)`; a multi-type course's registration places are the minimum type
total (tied types all limit). Removed sections do not count; over-capacity sections
contribute zero. When a required type is full, `required-type-full` outranks
Open/Near/Full (compact copy `LAB FULL`, roomier copy names the type); single-type
courses stay `FULL`.

Archived publication uses the last real observation inside the configured milestone
window for enrollment, capacity, status, chart endpoint, and preview. Later polls are
not appended. Cards show `FULL` when exactly full and the rounded percentage when
average enrollment exceeds capacity. Charts normalize the limiting section type's
enrollment and capacity against its active sections' opening capacities; a later
section contributes its own initial capacity from when it becomes active.

### Site Worker

Preview tokens are the first 48 bits of the preview-visible SHA-256 identity as eight
unpadded URL-safe Base64 characters. A course identity covers only the observations
and events it references, so unrelated changes and no-op polls do not churn its URL;
a semester identity includes the displayed observation time.

The site uses Static Assets only. The bot serves public `GET` and `HEAD` requests at
`website.preview_base_url` through the Tunnel, even when the Mini App is off.
The bot checks the address against the private JSON in `data/previews/<kind>/`
and draws each PNG once with resvg. Successful images are immutable for one year.
Errors use `no-store`. Publication refreshes the modification time of referenced
states and removes unused states and images after seven days. Raise
`PREVIEW_SCHEMA_VERSION` whenever the card design changes.

For the first cutover, pause scheduled publication and move
`frontend/public/data/previews/` to `data/previews/` as the service user before
syncing the code. Verify the files before restarting the bot. Check a PNG before
forcing a full build and uploading it, then resume scheduled publication.
See the [cutover steps](plans/preview-images/spec.md#2-slices).
Each production action requires separate approval.

`seatwatch deploy --deploy` (and the scheduler, as `seatwatch deploy --upload-only` in a
capped child process) runs `wrangler deploy` for the Worker
and the site together; it needs `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` in `.env`. The token needs Account > Workers Scripts > Edit,
Zone > Workers Routes > Edit on `seatwatch.fyi`, and Zone > Zone > Read. The
`seatwatch` Worker already exists. On the VM only the frontend dependencies
are installed (`npm ci --prefix frontend`). Regenerate and upload the site after changing the preview schema.

Run `make worker-check` on a workstation or in CI, not on the VM. Then:

```bash
npm --prefix frontend exec wrangler -- deploy \
  --config workers/site/wrangler.jsonc --strict --message "<what changed>"
npm --prefix frontend exec wrangler -- deployments list --name seatwatch --json
curl --fail -sSL -o /dev/null -w 'status=%{http_code} type=%{content_type} size=%{size_download}\n' \
  'https://bot.seatwatch.fyi/preview/course/<semester>/<course>/<hash>.png'
```

The probe must return 200, `image/png`, and a nonzero size using an exact `og:image`
URL from a live course page. Re-send the course URL afterwards so Telegram refetches the image. Roll back
with `wrangler rollback`.

The site's public origin is `https://seatwatch.fyi`, a custom-domain route in
`workers/site/wrangler.jsonc` that must match `website.base_url`. The domain is
registered and its zone hosted on Cloudflare. Old links point at
`https://registrar-monitor.pages.dev`. Keep that Pages project as a redirect-only
deployment (a directory with just `_redirects` containing
`/* https://seatwatch.fyi/:splat 301`, deployed once with
`npx wrangler pages deploy <dir> --project-name registrar-monitor`) rather than
deleting it.

## Telegram

The channel report and the subscription bot share `TELEGRAM_BOT_TOKEN`; the bot never
reads or changes `TELEGRAM_CHAT_ID`. Run it with `seatwatch bot`. State is at
`directories.telegram_bot_state` in `settings.toml`; enrollment is read directly from
the semester databases.

### Commands and flows

The public menu is `/start` (Add a watch, My watches), `/watch`, `/watches`, `/profile`,
`/help`. The bot works only in private chats. Browsing, searching, and picking sections happen in the Mini App
(below); the bot keeps only the exact-code and confirmation flows.

- `/watch CSCI 115` adds a whole-course watch; `/watch CSCI 115 / 1L` adds a section.
  Plain messages and comma- or newline-separated lists of exact codes work the same
  way. Anything that is not an exact code gets the prompt back; there is no title
  search or paged catalog in the bot.
- Stopping a watch, clearing all watches, and deleting bot data require
  confirmation. Data and settings in My watches deletes immediately on confirmation.
- Deep links `t.me/<bot>?start=<payload>` open the bot at a course. Each course
  code in a channel post links to `?start=watch_<semester>_<course>`. They never
  subscribe silently: the payload is resolved against the latest snapshot (stale,
  unknown, or ambiguous codes are rejected) and needs confirmation.
- A new exact watch replies with the state-addressed website link and one large
  top-aligned course preview. Saved confirmations and digests stay compact.
  If no published link exists, the link and preview button are omitted and the watch
  still works.
- Watches belong to one semester and do not carry forward. Each digest links back to My
  watches.

### Mini App

The dashboard doubles as a Telegram Mini App. Opened from Telegram, the course modal
shows Watch/Unwatch buttons for the course or the selected section. The bot process
serves the API itself, so no Worker sits in the path:

- `GET /miniapp/watches`, `POST /miniapp/watches` (body: `semester`, `course`,
  optional `section`), and `DELETE /miniapp/watches/<id>`, on the same listener and
  Tunnel hostname as the webhook (for example `https://bot.seatwatch.fyi/miniapp`).
- Each request carries `Authorization: tma <initData>`. The bot verifies Telegram's
  HMAC with the bot token, rejects `auth_date` older than 24 hours, and takes the user
  from the signed data; it never accepts a client-supplied user id. Adding validates
  against the latest snapshot and goes through the same store call as `/watch`, so
  dedupe is identical. Only the active semester can be watched.
- CORS allows only the `website.base_url` origin; any other `Origin` gets 403.
- At startup the bot sets the chat menu button to open the dashboard (the active
  semester page, because the site root's redirect drops Telegram's launch
  parameters). After a semester rollover, publish the site first, then restart the
  bot to move it. With the Mini
  App disabled, the menu button is reset to Telegram's default.
- The dashboard loads `telegram.org/js/telegram-web-app.js` only when the URL carries
  Telegram's launch parameters, so ordinary visitors load nothing extra. No BotFather
  step is needed beyond what the bot sets itself; `/setdomain` is for the Login
  Widget and is not required for Web Apps.

Enable it with `website.miniapp_api_url = "https://bot.seatwatch.fyi/miniapp"` in
`settings.toml`, run `seatwatch deploy --deploy --force` so the generated pages and
`_headers` allow Telegram's script, the API origin, and framing by Telegram Web, and
only then restart the bot, because it points its menu button at the site at startup. Empty turns everything off. The named Tunnel hostname needs
the custom domain's zone on Cloudflare, so the webhook and the Mini App go live
after the domain exists.

### Connect Telegram on the site

A student can connect a browser to their Telegram account. The bot's list and profile are
then the only ones: the site reads and writes them through the Mini App routes above, with a
session cookie in place of `initData`. All of it runs in the bot, on the same hostname:

- `GET /connect/start?return=<path>` sends the browser to
  [Telegram's login](https://core.telegram.org/bots/telegram-login) (OpenID Connect, with
  PKCE). `GET /connect/callback` checks the login and returns to the page. The login lives
  in a signed cookie for 30 minutes, so it only works in the browser that started it.
- `POST /connect` settles the two lists and creates the session, in one transaction. If the
  lists differ it changes nothing and returns both, and the student chooses.
- `DELETE /connect` ends one browser's session. "Delete my data" ends all of them.
- Requests signed by the cookie must come from `website.base_url`. The cookie works because
  the site and the bot share a domain; it is `HttpOnly` and `SameSite=Lax`. The store keeps
  only a hash. A session ends after 180 days without a visit.
- The browser keeps the last loaded list and shows it, read-only, while the bot is down.
- A star changes at once and goes back, with the reason, if the bot refuses it. The bot
  then says in the chat what was added, in one message for stars selected within 3 seconds
  of each other. Watches added in the Mini App get no message.
- Only the chat turns alerts back on after a student blocks the bot (unblocking it or
  sending a message). Visiting the site or the Mini App does not.

To turn it on: in @BotFather open the bot, then Login Widget. Add the Allowed URLs
`https://seatwatch.fyi` and `https://bot.seatwatch.fyi/connect/callback`, and leave the
signing algorithm at RS256 or ES256. Put the Client Secret in `.env` as
`TELEGRAM_LOGIN_SECRET` (the client ID is the bot's ID, taken from its token). Restart the
bot first, then run `seatwatch deploy --deploy --force` so the pages show the button.
Without the secret the button and the `/connect` routes are off.

### Runtime

The bot runs one ASGI server (Starlette under uvicorn) inside its process, behind a
Cloudflare Tunnel: it listens on `telegram_bot.webhook_listen`:`webhook_port`
(loopback by default), registers `TELEGRAM_WEBHOOK_URL` with Telegram at startup, and
rejects any `POST` to the webhook path whose `X-Telegram-Bot-Api-Secret-Token` is not
`TELEGRAM_WEBHOOK_SECRET` (403). Startup fails without a valid secret and an `https`
URL. The VM opens no inbound port. Updates from different
chats run concurrently (limit eight) and stay ordered within one chat. Catalog reads,
delivery rendering, and bot-state writes run off the event loop; catalogs are reused
until the latest snapshot ID changes. Each update logs queue wait, handler duration,
and total latency without identifiers (warning at 3 s or more). Transport failures
log only safe exception types and use the configured retry backoff. Access logs are
off.

Delivery: flood-control delays are honored, transient failures back off, and a user
who blocks the bot is deactivated until they message it again.

Operator menu: set `TELEGRAM_BOT_TEST_USER_ID` to one numeric user ID and restart.
`/test` appears only in that account's menu and works only in its private chat. Pages
edit one message in place:

- Home: scheduler health (stopped when its status is older than 2 minutes), the next
  milestone, pending deliveries.
- Status: the scheduler's status document (mode, last and next check, hot window, heavy
  jobs, last report), bot uptime and user counts, email intake, latest stored seats,
  `control.db` size and free disk.
- Logs: the newest warnings from both processes, 10 a page.
- Milestones: upcoming `settings.toml` milestones (`_` labels show as hidden) and runtime
  milestones with Cancel/Restore. Add takes `YYYY-MM-DD HH:MM label` in registrar time
  (1 hour past to 120 days ahead) or a pasted registrar email.
- Announcements: the 10 newest registrar emails and their milestone state.
- Actions: Check now, Publish site, Refresh priorities. The scheduler takes requests
  within 15 s (site and priorities run one at a time);
  an untaken request expires after 10 minutes. The bot sends each result.
- Previews: the simulated watched change and `/test rich` samples; `/test rich <channel
  ID>` also posts them to a private channel.

State is in `data/control.db` (see `docs/architecture.md`). Unset the ID and restart to
remove the command.

### Registrar email intake

The bot reads `announcements.sender` mail from a Gmail account every
`announcements.poll_seconds` and turns schedule announcements into hidden milestones
by default, then sends the operator a note with Cancel (the note is stored with the
announcement, so one Telegram refused is sent again within 5 s). A new priority email,
tagged or with "priority" and a course code in its subject, also refreshes the priority list
at once; the changed list makes the post. A row without a clear section (`FIN 201 … 1 23`)
is completed from the active term's enrollment data when exactly one section fits. A section
the email gives a similar but wrong type (`1L` for 1S) gets the data's type, except in emails
about new sections. The note names those sections and quotes anything that still can't be
read, so check both against the email. Unreadable graduate rows are left out. Intake is off
until all three secrets are in `.env`; Status then says "Email intake is off."

1. In Google Cloud Console, create a project, enable the Gmail API, and configure the
   OAuth consent screen (External or Internal; add the mailbox as a test user).
2. Create an OAuth client of type Web application with redirect URI
   `https://developers.google.com/oauthplayground`.
3. In the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground), open
   the settings, tick "Use your own OAuth credentials" and enter the client ID and
   secret. Authorize scope `https://www.googleapis.com/auth/gmail.readonly` with the
   mailbox that receives registrar email, then exchange the code for tokens.
4. Put `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN` in the VM's
   `.env` and restart `seatwatch-bot.service`.

An External app in Testing status gets refresh tokens that expire after 7 days;
publish the app (or use an Internal app on a Workspace domain) for a lasting token. A
university Workspace may block the consent screen for unverified apps. When Google
rejects the token, the bot sends "Email intake stopped: Google rejected the token.
Renew GMAIL_REFRESH_TOKEN." once a day; repeat step 3 and restart.

## Backup and recovery

Litestream replicates every `data/enrollment_*.db` and `data/telegram_bot.db` to a
private R2 bucket (`scripts/litestream.yml`; bucket, account, and keys come from
`.env`, see `.env.example`) with 30-day retention, daily snapshots, a 5-minute sync interval, and 1h/6h/24h
compaction levels, and a 30-minute L0 check (Litestream's defaults list the bucket about
70k times a day, which exceeds R2's 1M free Class A operations a month), which gives
point-in-time restore. Backups contain private bot state and never enter Git, CI
artifacts, or public output. Alert on a stale replica from R2 or Litestream logs.

Restore to a new file, never over a live database:

```bash
scripts/restore_litestream.sh data/enrollment_fall_2026.db /tmp/restored.db
scripts/restore_litestream.sh data/telegram_bot.db /tmp/bot.db 2026-11-01T12:00:00Z
```

Rehearse into an isolated directory before relying on it and quarterly: verify
`seatwatch doctor` integrity, foreign keys, and schema, read the latest snapshot and
reporting position per semester, check the bot store without printing user
identifiers, and generate the dashboard locally. For an incident, with authorization
stop affected writers, preserve the damaged files, restore under the runtime owner,
verify, then restart. Bot recovery can replay deliveries or lose watches created
after the last replicated write; reconcile before resuming. Site Worker deployment
stays separately authorized.

### Schema v3 migration (one-off)

Schema v3 allows capacity 0. Each step needs authorization. Order, so hidden rows
aren't posted as new and no service opens a database of the wrong version:

1. Stop `seatwatch.service` and `seatwatch-bot.service`.
2. Back up every published term's database, e.g.
   `sqlite3 data/enrollment_spring_2027.db ".backup data/enrollment_spring_2027.v2.db"`.
3. Deploy the code.
4. Migrate each database: `seatwatch db migrate --semester "Spring 2027" --backup
   data/enrollment_spring_2027.v2.db`. It refuses a backup that doesn't match the
   database as it is now, and opens SQLite directly because `DatabaseManager` refuses
   other versions.
5. Run `seatwatch poll`, then `seatwatch baseline`, then start both services.

To undo: stop both services, restore the backups and deploy the old revision. Delete
`seatwatch db migrate` and `migrate_v3.py` once production is migrated.

## Registration forecast

Run the backtest and build on the laptop with the `forecast` dependency group.
Use the local enrollment databases and place the pre-registration PDFs in
`data/estimator/priorities/<semester-slug>.pdf`. The other inputs are
`data/estimator/cohorts.csv`, the Spring 2025 registrar spreadsheets and
`index.csv` under `data/estimator/xls/spring-2025/`, and
`data/estimator/grades.csv`, copied from `output/estimator/nuspace/all_grades.csv`.

```sh
uv run --group forecast seatwatch forecast backtest
uv run seatwatch priorities parse data/estimator/priorities/spring-2027.pdf --semester "Spring 2027"
uv run --group forecast seatwatch forecast build --semester "Spring 2027" --replace
```

Forecast backtest and build accept `--priorities-dir` for another PDF set.
Use the same point-in-time Spring 2027 PDF for both the priority JSON and the forecast.
The clean v8 backtest reads paired grade-masked v7 predictions from
`data/estimator/v7-backtest.csv` if present, or from `--v7-baseline <csv>`. The
reference has one row per `split`, `course`, and `sec`, with `full_<slot>` outcomes
and `p_<slot>` predictions. The split key joins training terms with `+` and appends
` -> <test term>`. Ticket 10 records the reference hash and the threshold audit.

The build writes the forecast JSON and diagnostics CSV in `data/forecasts/` and
prints their SHA-256 hashes. Rebuilding requires `--replace`. At the ticket 07
cutover, the owner copies the frozen JSON to the same relative path on the VM.
Keep the diagnostics CSV on the laptop for scoring. Its probability columns are
`raw`, `calibrated`, `pre_damped`, and final `p_full`.

The build includes only live slot models that improve AUC and Brier in both
independent backtests. The scheduler calls `seatwatch forecast live --semester "Spring 2027"`
without the forecast dependency group. It scores approved pairs from the newest SQLite
snapshot and writes `data/forecasts/spring-2027.live.json`. Each update is also archived,
with a SHA-256 sidecar, in `data/forecasts/live/spring-2027/`. The site publishes a
separate `forecastLive` blob and uses the frozen probabilities for pairs without an
update. The frozen forecast stays in place throughout registration.

## Analysis

`seatwatch analyze` lists the saved DuckDB queries in `analysis/*.sql`;
`seatwatch analyze <name> [--csv FILE]` runs one across every configured semester
database, attached read-only through DuckDB's `sqlite` extension (downloaded on first
use). It never writes to SQLite.

## Free tiers

| Service | Free limit | How the design stays within it |
|---|---|---|
| Workers Static Assets | 20,000 assets per version, 25 MiB per file | About 1,300 files now; keep the count well under the cap |
| Cloudflare R2 | 10 GB-month, 1M Class A, 10M Class B per month | Litestream only; a 5-minute sync interval is about 8.6k PUTs/month per active database |
| GCP Always Free | One e2-micro in us-west1, us-central1, or us-east1 | The VM is in us-east1-c |
| GCP disk | 30 GB standard persistent disk (not balanced, the default for new VMs) | Boot disk must be standard PD |
| GCP egress | 1 GB/month from North America | Tightest limit: Litestream, `wrangler deploy` (uploads only changed assets), Telegram, and Sentry all count |
| Healthchecks.io | 20 checks | One heartbeat check |
| Sentry | Free tier event quota | Unhandled errors only |
| Custom domain | Not free | The one paid item, about $10/year (Cloudflare Registrar) |

## Tooling and CI

- `make check-fast`: Ruff format check, Ruff lint, ty, pytest.
- `make check`: adds frontend lint, typecheck, Node unit tests, the Vite build, and the Python
  tests (except the scheduler's) with the clock 400 days ahead.
- `make test-browser`: builds, seeds a deterministic fixture site (isolated, ignored
  SQLite databases; never overwrites an existing database), and runs Chromium smoke tests and the
  iPhone WebKit touch suite in `frontend/test/`. Reports are under
  `output/playwright/`.
- `make dev`: serves that fixture site on a free port, with the browser clock before, during
  or after registration (`STATE=before|live|ended`).
- `make worker-check`: `wrangler deploy --dry-run` for the site.
- `make site-generate`: builds the dashboard and generates the production site.
- `make deploy-vm`: authorized VM sync of one revision, optionally restarting one active unit (see Deploy).

CI has three jobs: Python 3.13 (Ruff, ty, pytest); Frontend and Worker (lint, unit
tests, build, Worker checks); and Browser smoke, run only when `frontend/` or
`src/seatwatch/website/` changes. Coverage is optional:
`uv run pytest --cov=src/seatwatch`. Pre-commit runs Ruff and the private-key
check.

Dependabot runs monthly with grouped updates; the `uv` ecosystem keeps `uv.lock`
current. Lockfile changes are verified by CI; syncing the VM is a separate
production action. Pass Playwright options after npm's `--` (for example
`npm --prefix frontend exec -- playwright install --with-deps chromium`). The `sharp`
override in `frontend/package.json` addresses an advisory and can go once Miniflare pins a
patched version.
