# Move production to the OVH VPS: spec

Status: slice 3a built, not deployed; 3b ready-for-agent after the freeze; slices 1, 2, 4, 5, 6
ready-for-human. Cutover Fri 18 Dec, before Spring 2027 registration opens (Tue 22 Dec 09:00).
Source: owner request, 2026-12-12; read-only inspection of the VPS the same day; Gemini 4
Neon review the same day (findings checked and folded in).
Checked: repo at `ce2e2f00`; the OVH VPS (`51.68.225.15`). Not checked: the GCP VM's
revision, unit state, Litestream version, and `data/` size (slice 4 step 1 reads them).
Builds on: [stagger heavy work](stagger-runtime-work.md) (its slice 2 removes the
`seatwatch-priorities` units; this spec assumes that has landed) and the 17 Dec combined
cutover ([redesign ticket 13](website-redesign-spec/issues/13-production-cutover.md)).

## 1. Goal and current state

Seatwatch runs on the OVH VPS next to the music room bot. Neither can starve the other of
memory, CPU, disk, or log space. After the freeze, GCP is gone from the repo, scripts, docs,
and skills.

**Hosts**

| | GCP VM (production) | OVH VPS (target) |
|---|---|---|
| Machine | e2-micro: 2 shared vCPUs at 12.5% sustained, 1 GB RAM | 2 vCPU (Haswell), 3.7 GB RAM |
| Disk / swap | small slow disk, 2 GB swap | 38 GB, 10% used; no swap |
| OS | Debian 12 | Ubuntu 24.04.5, kernel 6.8.0-155, systemd 255, cgroup v2, timezone UTC |
| Egress | 1 GB/month free tier | not metered |
| Access | `gcloud compute ssh`; runtime `dmitry_s_ivanenko`, operator `spook` | `ssh ubuntu@51.68.225.15`, key only |

**VPS as found on 2026-12-12**

- SSH: password and root login off (`/etc/ssh/sshd_config.d/01-hardening.conf`); fail2ban
  1.0.2 with an `sshd` jail (`/etc/fail2ban/jail.local`). ufw allows only OpenSSH; nothing
  else listens publicly.
- Music room bot: Compose project at `/home/ubuntu/MusicRoomBot` (git checkout, builds its
  image), containers `musicroombot-bot-1` (~130 MB, peak ~240 MB) and
  `musicroombot-postgres-1` (`postgres:16-alpine`, ~54 MB, peak ~125 MB, volume
  `musicroombot_postgres_data`, port not published). `restart: unless-stopped`, no limits,
  `json-file` logs without rotation, no `/etc/docker/daemon.json`. Docker uses the systemd
  cgroup driver (`system.slice/docker-*.scope`). Backups: `musicroom-backup.timer`
  (04:00 `Asia/Almaty`, `Persistent=true`) writes `pg_dump`s to `~/backups/`.
  `ubuntu` is in the `docker` group.
- `/home/ubuntu` is mode 0750. System Python is 3.12.3 (the project needs 3.13).
- I/O scheduler `[none] mq-deadline`, no `bfq` module, so `IOWeight` and `ionice` do nothing.
  No zram module. THP is already `madvise`. No `acl` package (`setfacl` missing).
  `vm.swappiness` 60. 17 non-security updates pending.
- Registrar answers in 0.9 s; Telegram API reachable.

**Repo assumptions that stop being true:** 1 GB RAM and CPU bursts (`setup_vps.sh` caps,
`build_memory_max = "600M"`, `NODE_OPTIONS=--max_old_space_size=512` hard-coded twice in
`src/seatwatch/services/website_service.py`), the GCP egress budget, GCP metadata
(`scripts/network_watchdog.sh` and its units), `gcloud` SSH (`scripts/deploy_vm.sh`,
`docs/operations.md`, `.agents/skills/seatwatch-production/`), zram, `bfq` and
`google-osconfig-agent` in `scripts/tune_vm.sh`, the fixed `enrollment/` replica path in
`scripts/restore_litestream.sh`, and `seatwatch doctor` failing without `jj`
(`src/seatwatch/operational.py`), which a production host does not need.

## 2. Rules

- Every action on a production host (VPS or GCP) is owner-authorized, one step at a time
  (`AGENTS.md`). In `ready-for-human` slices an agent prepares commands and runs read-only
  checks; the owner approves each change.
- Never print `.env`, tokens, chat IDs, unfiltered journals, or `docker inspect` `Env`.
- Seatwatch never joins the `docker` group or touches Docker. The music bot never reads
  `/srv/seatwatch`.
- Exactly one host runs each of `seatwatch.service`, `seatwatch-bot`, `seatwatch-tunnel`
  and `seatwatch-litestream` at any moment. Two tunnel connectors with the same credentials
  split webhook traffic; two Litestream writers on one replica path corrupt it.
- Slice 3a must not break the 17 Dec deploy to GCP: additive changes only, every new default
  overridable, GCP code paths untouched until slice 6.

## 3. Slices

### Slice 1: VPS base (ready-for-human, after 3a merges)

On the VPS as `ubuntu`:

- **OVH Automated Backup first** (decision 12): the owner enables the free "Automated
  Backup Standard" option in the OVH control panel (one daily whole-VPS backup, kept 24
  hours) and sets its time to 00:30 UTC (05:30 `Asia/Almaty`), after the 04:00 music dump and the 04:30
  apt run. Before starting slice 1, and again before slice 5, the control panel must show a
  backup from the last 24 hours. It is for recovering a broken host only: restoring it also
  rolls the music bot's Postgres back to that moment, and it does not cover extra disks.
- **Unused services** (decision 15): `sudo systemctl disable --now multipathd
  multipathd.socket ModemManager udisks2 fwupd fwupd-refresh.timer rsyslog` (about 60 MB;
  single virtual disk, no modem, no firmware updates on a VM; journald is persistent and
  fail2ban reads it). `snapd` is already inactive; leave it.
- **etckeeper before any other change** (decision 13): `sudo apt install etckeeper`
  (commits `/etc` to a local git repo; later package installs commit automatically). After
  each manual change in this spec, `sudo etckeeper commit "<what>"`. Never push that repo
  anywhere: it holds `/etc/host-watch.env`.
- `sudo apt full-upgrade`; reboot if `/var/run/reboot-required` exists; both music bot
  containers must be `healthy` after.
- `sudo apt install acl`; add `ubuntu` to `systemd-journal` (read-only journal access for
  `--status`).
- `/etc/docker/daemon.json`: `{"log-driver": "json-file", "log-opts": {"max-size": "10m",
  "max-file": "3"}, "live-restore": true}` (containers keep running when the Docker daemon
  restarts or upgrades), plus BuildKit garbage collection capping the build cache at 1 GB
  (decision 14; check the exact `builder.gc` keys in the Docker docs for the installed
  version with Context7 before writing them); `sudo dockerd --validate --config-file
  /etc/docker/daemon.json`, then `sudo systemctl restart docker` (brief music bot restart).
- **Image cleanup** (decision 14): `docker-prune.service` (oneshot, `User=ubuntu`,
  `docker image prune -f --filter until=168h`) and `docker-prune.timer` (Sundays 05:00
  `Asia/Almaty`, `Persistent=false`), written by hand into `/etc/systemd/system/`. Running
  containers' images are never pruned.
- From a checkout of `main` with 3a (in `~/seatwatch-ops`, read-only use):
  `scripts/tune_vm.sh` dry run, then `--apply` (authorized). It creates the swapfile and sets
  journald, writeback sysctls, maintenance timers and `user@.service` delegation. No other
  swap setup; nothing touches `/etc/fstab`.
- Confirm `Unattended-Upgrade::Automatic-Reboot` is unset or `"false"`.
- needrestart (installed) must not restart seatwatch after a library upgrade: add
  `/etc/needrestart/conf.d/90-seatwatch.conf` with
  `$nrconf{override_rc}{qr(^seatwatch)} = 0;`. Restarts stay owner-authorized; the host
  watch reports a pending reboot.
- Ubuntu stays on 24.04 (decision 2).

### Slice 2: Bound the music bot (ready-for-human)

In the MusicRoomBot repo's `docker-compose.yml` (its own repo and workflow), then
`docker compose up -d` on the VPS after a fresh `~/bin/musicroom-backup.sh` run:

- `bot` and `postgres`: `mem_limit: 384m`, `memswap_limit: 512m`, `cpus: 1.0`,
  `oom_score_adj: -900` (decision 9: the music bot outranks seatwatch).
- Both: `logging: {driver: json-file, options: {max-size: "10m", max-file: "3"}}`.

**Backups** (decision 11): unchanged. The daily `pg_dump`s stay in `~/backups/` and the
owner's laptop keeps pulling them; the host watch alerts when the newest dump is older than
26 hours.

### Slice 3a: Repo, additive (ready-for-agent, one PR, merged by Sun 13 Dec)

Nothing here changes behaviour on GCP unless the operator re-runs a script there.

- **`scripts/setup_vps.sh`**
  - Generate `scripts/seatwatch.slice`: `MemoryHigh=1200M`, `MemoryMax=1500M`,
    `CPUWeight=50` (Docker scopes keep 100, so the music bot wins CPU contention). Every generated seatwatch unit gets `Slice=seatwatch.slice`. Add
    `scripts/seatwatch.slice` to `.gitignore` and to the printed install commands.
  - Generate `scripts/user-<uid>.slice.d-seatwatch.conf` (install path
    `/etc/systemd/system/user-<uid>.slice.d/90-seatwatch.conf`): `CPUWeight=20`,
    `MemoryMax=1100M`. The website build runs in the runtime user's manager, under
    `user.slice`, so its own `CPUWeight=20` only ranks it inside that manager; this drop-in
    ranks it against Docker and seatwatch.
  - Defaults become: scheduler `MemoryHigh=600M`/`MemoryMax=800M`, bot `300M`/`400M`,
    `NODE_MAX_OLD_SPACE_MB=768`. Tunnel and Litestream caps, `OOMScoreAdjust`,
    `MALLOC_ARENA_MAX`, `GOMEMLIMIT` unchanged. All stay overridable from the environment.
  - `--no-sync` skips `uv sync` and `loginctl` (for tests and for regenerating units).
  - Project root stays the script's own checkout; runtime user stays `RUNTIME_USER`.
- **Build cap:** `settings.toml` keeps `build_memory_max = "600M"` (GCP still runs it). The
  VPS sets `WEBSITE__BUILD_MEMORY_MAX=1G` in its `.env` (settings read nested env with `__`,
  `src/seatwatch/config.py:158`); 3b moves `1G` into `settings.toml`.
- **`src/seatwatch/services/website_service.py`:** both `env["NODE_OPTIONS"] = ...` become
  `env.setdefault("NODE_OPTIONS", "--max_old_space_size=512")` so the unit's value wins.
- **`scripts/restore_litestream.sh`:** the enrollment path becomes
  `enrollment${LITESTREAM_REPLICA_SUFFIX:-}`.
- **`scripts/litestream.yml`:** replica paths become `enrollment${LITESTREAM_REPLICA_SUFFIX}`
  and `telegram_bot${LITESTREAM_REPLICA_SUFFIX}`. Check with Context7 / Litestream 0.5 docs
  that an unset variable expands to empty; if not, require the variable and set it to empty
  in GCP's `.env` documentation. The VPS sets `LITESTREAM_REPLICA_SUFFIX=-ovh`.
- **`scripts/tune_vm.sh`:** add a `swap` step: 2 GiB `/swapfile` (0600) activated by a
  generated `/etc/systemd/system/swapfile.swap` unit; skipped when any swap is active. The
  same step turns on zswap (built into this kernel, off by default): `enabled=Y`,
  `compressor=zstd`, `zpool=zsmalloc`, `max_pool_percent=20`, set through a
  `/etc/tmpfiles.d/90-seatwatch-zswap.conf` like the existing `thp` step, so it survives
  reboots without touching the kernel command line. Compressed pages in RAM go before the
  slow disk swap. Move
  `apt-daily-upgrade` to 04:30 (the music bot backup owns 04:00) and `fstrim` stays 04:40
  Mondays. `--status` reports `seatwatch.slice` and the user-slice drop-in.
- **`src/seatwatch/operational.py`:** missing `jj` is a warning, not a failure, in
  `seatwatch doctor`.
- **Host watch** (decision 10): new `scripts/host_watch.sh`, plus `host-watch.service`
  (oneshot, `User=ubuntu`, `EnvironmentFile=/etc/host-watch.env`) and `host-watch.timer`
  (every 5 min, `Persistent=false`) generated by `setup_vps.sh` and git-ignored. One run
  checks, with thresholds overridable from the environment:
  - root filesystem use above `HOST_WATCH_DISK_MAX` (default 85%);
  - swap in use above `HOST_WATCH_SWAP_MAX_MB` (default 1024);
  - any kernel OOM kill in the last 6 minutes (`journalctl -k --since -6min`, matching
    `Out of memory` / `oom-kill`);
  - any `seatwatch*` unit in `failed` state (`systemctl list-units --state=failed`);
  - any container named in `HOST_WATCH_CONTAINERS` (default
    `musicroombot-bot-1 musicroombot-postgres-1`) not running or not `healthy`;
  - `/var/run/reboot-required` older than 14 days;
  - newest file matching `HOST_WATCH_BACKUP_GLOB` (default
    `/home/ubuntu/backups/musicroom-*.dump`) missing, empty, or older than 26 hours;
  - `seatwatch-litestream` logged an `ERROR` line in the last 30 minutes (Litestream keeps
    running while R2 uploads fail), checked only when the unit is active.

  All clear: `GET $HOST_WATCH_URL`. Otherwise `POST $HOST_WATCH_URL/fail` with one line per
  failed check as the body (no secrets, no unit output). `curl -fsS -m 10 --retry 3`; a
  failed ping is logged and the script exits non-zero. `--dry-run` prints the checks and
  the verdict and pings nothing (exit 0 all clear, 1 otherwise). It runs as `ubuntu`
  because reading container health needs the Docker socket, which `seatwatch` must not
  have; `ubuntu` reads the kernel journal through `systemd-journal` (slice 1).
- **Docs:** add a "Shared host" section to `docs/operations.md` (what else runs there, the
  music bot caps, the two slices, the budget table from decision 8, that the music bot has
  priority (decision 9), the host watch and its Healthchecks.io check (decision 10), the
  rule that seatwatch stays out of Docker). Add this plan to `docs/plans/README.md`.

Pattern files: `scripts/setup_vps.sh`, `scripts/tune_vm.sh`.

### Slice 4: Install seatwatch on the VPS, stopped (ready-for-human, Mon 14 – Wed 16 Dec)

1. GCP, read-only: `git rev-parse HEAD`; `systemctl is-active`/`is-enabled` for every
   seatwatch unit (including `seatwatch-priorities.timer` and the network watchdog if
   present); `litestream version`; `du -sh data`; `seatwatch doctor --json` (kept for
   comparison).
2. VPS accounts: `sudo groupadd seatwatch`; `sudo useradd --system --gid seatwatch
   --home-dir /var/lib/seatwatch --create-home --shell /usr/sbin/nologin seatwatch`;
   `sudo usermod -aG seatwatch ubuntu`. `seatwatch` is not in `docker`.
3. Toolchain, system-wide so `seatwatch` can run it:
   - `uv` into `/usr/local/bin` (Astral installer with `UV_INSTALL_DIR=/usr/local/bin`);
     Python 3.13 into `/opt/uv-python` (0755): set `UV_PYTHON_INSTALL_DIR=/opt/uv-python`
     in `/etc/environment` and in the operator's shell, so `.venv/bin/python` resolves for
     both users.
   - Node exactly `v24.18.0` (`.node-version`) from the nodejs.org Linux x64 tarball,
     unpacked to `/opt/node-v24.18.0`, symlinked into `/usr/local/bin` (`node`, `npm`, `npx`).
   - `cloudflared` from Cloudflare's apt repository; Litestream `.deb` from its GitHub
     release, the same version as GCP.
4. Checkout: add a read-only GitHub deploy key for `ubuntu`, clone
   `git@github.com:dovyjonz/seatwatch.git` into `/srv/seatwatch` (owner `ubuntu`, group
   `seatwatch`). Apply "Files and permissions" from `docs/operations.md` with the new names:
   `data`, `logs`, `output`, generated public output owned by `seatwatch`, setgid group
   `seatwatch`, default ACL `g:seatwatch:rwX`.
5. Check out `main` at the 17 Dec cutover revision once it exists (until then, current
   `main` for rehearsal). `uv sync --locked`, `npm ci --prefix frontend`,
   `RUNTIME_USER=seatwatch scripts/setup_vps.sh`.
6. Secrets, through the laptop with `scp`, never printed: `.env` → `/srv/seatwatch/.env`
   (0600, `seatwatch`), append `LITESTREAM_REPLICA_SUFFIX=-ovh` and
   `WEBSITE__BUILD_MEMORY_MAX=1G`; tunnel credentials JSON →
   `/var/lib/seatwatch/.cloudflared/<tunnel-id>.json` (0600, `seatwatch`);
   `scripts/cloudflared-config.yml` with `credentials-file:` rewritten to that path.
7. As `seatwatch`: `scripts/fetch_registrar_ca.sh`.
8. Install units and drop-ins into `/etc/systemd/system/` (no priorities or watchdog units),
   `daemon-reload`. **Enable and start no seatwatch unit.**
8a. Host watch: the owner creates a Healthchecks.io check "OVH host" (period 5 min, grace
   10 min, the existing Telegram integration) and writes its ping URL as `HOST_WATCH_URL=`
   to `/etc/host-watch.env` (0600, `ubuntu`). Run `scripts/host_watch.sh --dry-run`, then
   enable `host-watch.timer` (authorized). It watches the music bot from now on; inactive
   seatwatch units are not `failed`, so it stays green until cutover.
9. Rehearse on a copy pulled from GCP (step 2 of slice 5 run as a dry copy, same excludes):
   as `seatwatch`, `seatwatch doctor` (no errors except any GCP also showed in step 1) and
   `seatwatch rehearse --semester "Spring 2027"`. Then delete the copy from `data/`.

### Slice 5: Cutover (ready-for-human, ordered, Fri 18 Dec)

Start only after the 17 Dec cutover has settled on GCP: Fri 18 Dec from 14:00 Almaty (after
the R13 fallback slot). If R13 itself moves to Fri 18 12:00, cut over Sat 19 Dec morning
with owner approval: the code freeze covers code, and this step ships no new code. Nothing
later than Sun 20 Dec; otherwise stay on GCP for the period.

0. The OVH control panel shows an automated backup from the last 24 hours (decision 12).
1. VPS checkout fast-forwarded to the exact revision GCP runs; `uv sync`, `npm ci` if needed.
2. GCP: stop and disable `seatwatch.service` (if active), `seatwatch-bot`,
   `seatwatch-tunnel`, then `seatwatch-litestream` last; also disable any leftover
   `seatwatch-priorities.timer` and network watchdog timer.
3. Confirm the tunnel has no connectors (Cloudflare dashboard → Zero Trust → Tunnels, or the
   Cloudflare API via the account MCP) before going on.
4. GCP, as the runtime user: `sqlite3 <db> 'PRAGMA wal_checkpoint(TRUNCATE);'` for every
   database in `data/`.
5. Copy `data/` GCP → laptop → VPS: `rsync -a --exclude '.*-litestream' --exclude '*-wal'
   --exclude '*-shm'`; owner `seatwatch`. For every database, `PRAGMA integrity_check` is
   `ok` on the VPS, and the latest snapshot id per semester matches GCP.
6. VPS: enable and start `seatwatch-litestream`, then `seatwatch-tunnel`, then
   `seatwatch-bot`; start `seatwatch.service` only if it was active on GCP in step 2.
7. Verify criteria 8–11. `make deploy-vm` now targets the VPS: `VM_HOST=51.68.225.15`,
   `VM_USER=ubuntu`, `VM_PATH=/srv/seatwatch`, no `VM_SSH`, set where the GCP values live
   today on the laptop.
8. GCP: stop the VM (not delete).

**Rollback** (until the VM is deleted): stop the VPS units in reverse order; if the VPS
wrote anything, checkpoint and copy `data/` back with the same excludes; start the VM,
enable and start the GCP units. GCP's replica paths were never written by the VPS.

### Slice 6: Retire GCP and clean the repo (after the freeze, from Sun 24 Jan)

- Delete the GCP VM and disk no earlier than two weeks after a clean cutover (decision 6).
- Slice 3b (ready-for-agent, one PR): delete `scripts/network_watchdog.sh`, its units in
  `setup_vps.sh` and `.gitignore`; the `VM_SSH=gcloud` branch and `GCLOUD_SSH_ARGS` in
  `scripts/deploy_vm.sh`; `zram`, `--bfq`, `thp`, `--disable-osconfig` and every `google-*`
  reference in `scripts/tune_vm.sh` (and the zram-only sysctls); the egress half of the
  `litestream.yml` comments. Rewrite `docs/operations.md` (Production table, units, VM
  tuning for 3.7 GB, Safe inspection with plain `ssh`, free-tier table without GCP, the
  frontend-build swap remark), `.agents/skills/seatwatch-production/SKILL.md`,
  `docs/architecture.md`, the "1GB VMs" comment in `website_service.py`, `build_memory_max`
  to `"1G"` in `settings.toml` (then drop the VPS `.env` override), and the e2-micro
  paragraph in `docs/plans/stagger-runtime-work.md` (if still present). Delete this spec.
- Delete the old R2 replica paths `enrollment/` and `telegram_bot/` after the period.

## 4. Build order

| When | Slices | Leaves working |
|---|---|---|
| Sat 12 – Sun 13 Dec | 3a (merged), 2 | Repo can set up the VPS; music bot bounded; GCP unaffected |
| Mon 14 – Wed 16 Dec | 1, 4 | VPS tuned; seatwatch installed and rehearsed, units stopped |
| Thu 17 Dec | (redesign cutover on GCP, as planned) | `main` live on GCP |
| Fri 18 Dec 14:00 (latest Sun 20 Dec) | 5 | Production on the VPS; GCP VM stopped |
| From Sun 24 Jan | 6 | GCP gone from cloud and repo |

## 5. Decisions

| # | Question | Choice |
|---|---|---|
| 1 | When to cut over | Before 22 Dec. **Owner, 2026-12-12.** Fri 18 Dec after the 17 Dec cutover, latest Sun 20 Dec (*Assumed*: both hosts then run the same `main`, so no cherry-pick branch, and the host move stays separate from the code cutover). |
| 2 | Ubuntu 26.04 | No, stay on 24.04. **Owner, 2026-12-12.** |
| 3 | Repo changes before cutover | Additive only (3a); deletions wait for after the freeze (3b) (*Assumed*: the 17 Dec GCP deploy still uses `gcloud` and the watchdog). |
| 4 | Data and replicas | Checkpointed `rsync` of `data/` without Litestream metadata or WAL files; new replica paths via `LITESTREAM_REPLICA_SUFFIX=-ovh` (*Assumed*: Litestream 0.5 tracks TXIDs per replica; a fresh path avoids mixing hosts and leaves GCP's replica intact for rollback). |
| 5 | Users and paths | Runtime `seatwatch` (system user, home `/var/lib/seatwatch`, nologin), operator `ubuntu`, group `seatwatch`, checkout `/srv/seatwatch`; uv, Python, Node installed system-wide (*Assumed*: `/home/ubuntu` is 0750 and `ubuntu` is in `docker`). |
| 6 | GCP VM after cutover | Stop; delete two weeks after a clean cutover. **Owner, 2026-12-12.** |
| 7 | Music bot limits | Yes. **Owner, 2026-12-12.** 384m RAM / 512m RAM+swap / 1 CPU each (*Assumed*: above measured peaks of 240 and 125 MB). |
| 8 | Memory budget | Seatwatch slice 1.5G max; build (user slice) 1.1G; music bot 768M RAM (1G with swap); 2 GiB swap (*Assumed*: steady use ~1 GB of 3.7 GB; caps sum slightly above RAM on purpose). Revisit after the first week with `tune_vm.sh --status`. |
| 9 | Which app wins under pressure | The music bot. **Owner, 2026-12-12.** Music containers `oom_score_adj: -900`; seatwatch values unchanged, so the kernel kills build (+500), Litestream (+200), tunnel (0), seatwatch bot (-200), scheduler (-500), and the music bot last. `seatwatch.slice` `CPUWeight=50` against Docker's 100. Seatwatch's slice and build caps keep it from taking the music bot's memory in the first place. |
| 10 | Observability on the shared host | One host-watch timer pinging a second Healthchecks.io check (disk, swap, OOM kills, failed seatwatch units, music container health); alerts reuse the existing Telegram integration. **Owner, 2026-12-12.** Metrics stacks, log shipping and dashboards are out of scope. |
| 11 | Music bot off-host backup | Keep the existing laptop copy only; the host watch checks dump freshness. **Owner, 2026-12-12** (R2 copy judged too much work for now). |
| 12 | Host recovery point | OVH "Automated Backup Standard": free, daily at 00:30 UTC (05:30 Almaty), kept 24 hours ([OVH guide](https://docs.ovhcloud.com/en/guides/bare-metal-cloud/virtual-private-servers/using-automated-backups-on-a-vps)); a fresh one is checked before slices 1 and 5. No paid Premium (7 days) or manual snapshots. **Owner, 2026-12-12.** |
| 13 | `/etc` history | etckeeper, local only. **Owner, 2026-12-12.** |
| 14 | Docker disk use | BuildKit GC at 1 GB plus a weekly prune of images older than 7 days. **Owner, 2026-12-12.** |
| 15 | Second Gemini pass (tools) | Taken: zswap, disabling unused services, needrestart exclusion, reboot-pending / dump-freshness / Litestream-error checks in the host watch, Docker `live-restore`, snapshot scope. Its case against restic held (pruning needs delete rights, so a compromised VPS could wipe backups); the R2 copy was then dropped altogether (decision 11). Rejected: dropping etckeeper (sshd, fail2ban, Docker, needrestart and the env files are hand-made and not in any repo; `/etc/.git` is root-only and on the same disk as `/etc/shadow` already). Later: a bot health endpoint and systemd sandboxing (see Out of scope) (*Assumed*). |

## 6. Out of scope

- Ubuntu 26.04; containerizing seatwatch; `bfq` (not in this kernel).
- Music bot code and its backup script, beyond compose limits and logging. An off-host copy
  in R2 (append-only, `age`-encrypted) was considered and dropped as too much setup while
  the laptop copy exists (decision 11).
- Re-tuning the stagger plan's quiet window or build rest for the faster CPU.
- Metrics and log stacks (Prometheus, Grafana, Netdata, Loki), off-host log shipping, and
  checks of the music bot's own behaviour beyond container health. Separate spec if wanted.
- After the freeze, worth a spec of their own: a `/healthz` route on `seatwatch-bot` so
  `deploy_vm.sh` and the host watch can see a wedged bot or dead tunnel; systemd sandboxing
  (`NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`,
  `ReadWritePaths`) on the seatwatch units, tested against the build's `systemd-run --user`.

## 7. Acceptance criteria

Slice 3a:

1. In a scratch copy of the repo, `RUNTIME_USER=$USER scripts/setup_vps.sh --no-sync`
   generates `scripts/seatwatch.slice` and the user-slice drop-in; every generated
   `seatwatch*.service` has `Slice=seatwatch.slice`; `git status` there shows no new
   untracked unit files (all ignored).
2. A test shows `NODE_OPTIONS` from the environment survives the website build's env
   preparation, and the default applies when unset.
3. A test shows `seatwatch doctor` reports missing `jj` as a warning, and `ok` stays true.
4. `bash -n` passes for every changed script; `scripts/tune_vm.sh --help` lists `swap`.
4a. `HOST_WATCH_DISK_MAX=1 HOST_WATCH_CONTAINERS= scripts/host_watch.sh --dry-run` prints a
    disk failure line and exits 1 without network access; with default thresholds and
    `HOST_WATCH_CONTAINERS=` on a laptop or CI box with no failed `seatwatch*` units, it
    exits 0 (skip the systemd/journal checks with a printed note where `systemctl` is absent).
5. `make check-fast` passes.

VPS:

6. `swapon --show` lists `/swapfile` 2G; `docker inspect -f '{{.HostConfig.Memory}}
   {{.HostConfig.MemorySwap}} {{.HostConfig.NanoCpus}} {{.HostConfig.LogConfig.Config}}'`
   prints `402653184 536870912 1000000000 map[max-file:3 max-size:10m]` for both containers;
   `cat /proc/$(docker inspect -f '{{.State.Pid}}' <container>)/oom_score_adj` is `-900`
   for both.
7. `systemctl show seatwatch.slice -p MemoryMax` is `1572864000`;
   `systemctl show -p Slice seatwatch.service seatwatch-bot.service seatwatch-tunnel.service
   seatwatch-litestream.service` all print `seatwatch.slice`; `id seatwatch` lists no
   `docker`; `sudo -u seatwatch ls /home/ubuntu` fails.
8. As `seatwatch`: `seatwatch doctor` has no errors; `seatwatch db stats` matches the GCP
   output from slice 4 step 1.
9. On the VPS, a Telegram `getWebhookInfo` call (token read from `.env` by a script, never
   printed) shows no `last_error_message` newer than the cutover, and the owner's usual bot
   command gets a reply; the Mini App API at the tunnel hostname answers.
10. `litestream ltx` against `enrollment-ovh/<db>` and `telegram_bot-ovh` lists files
    written after the cutover.
11. If `seatwatch.service` runs: Healthchecks.io shows a ping after the first VPS poll.
    Both music bot containers are `healthy` after every step.
12. GCP: every seatwatch unit `disabled` and `inactive`; the VM stopped.
12a. On the VPS, `systemctl is-enabled host-watch.timer` is `enabled`, `scripts/host_watch.sh
    --dry-run` exits 0, and the "OVH host" check in Healthchecks.io is up with a ping in the
    last 10 minutes. Stopping one music bot container briefly (owner-authorized, once)
    turns the check down within one run and back up after it restarts.
12b. `sudo etckeeper vcs log --oneline | head` shows commits for the changes made in
    slices 1, 2 and 4.
12c. `systemctl list-timers docker-prune.timer` shows a next run.

Slice 3b (after the freeze):

13. `rg -n -i 'gcloud|google|e2-micro|169\.254|network.watchdog|osconfig|zram|bfq|1 ?GB' scripts docs/operations.md docs/architecture.md .agents/skills/seatwatch-production src/seatwatch/services/website_service.py .gitignore`
    returns nothing the reviewer has not accepted as history.

## 8. Verification

- 3a / 3b: focused pytest for criteria 2–3, `bash -n scripts/*.sh`, criterion 1 in a scratch
  copy, then `make check-fast`.
- VPS slices: criteria 6–12, run read-only by the agent; filtered results go into this
  spec's Comments.

## Comments

- 2026-12-12: spec written. SSH hardening and fail2ban already applied on the VPS.
- 2026-12-12: Gemini 4 Neon review. Taken: system-wide uv/Python/Node, Litestream excludes
  and checkpoint, replica-suffix restore fix, seatwatch home and tunnel credential path,
  doctor `jj`/Node pin, priorities units gone (stagger slice 2), `NODE_OPTIONS` override,
  no `bfq`/`acl`, user-slice CPU and memory drop-in, `memswap_limit`, apt vs backup timer,
  tunnel-drain and webhook checks, `--no-sync`, conditional heartbeat check. Changed beyond
  the review: cut over after the 17 Dec cutover instead of a cherry-pick branch, and split
  repo work into additive 3a and post-freeze 3b.
- 2026-12-12: owner: the music bot has priority over seatwatch (decision 9).
- 2026-12-12: owner: add the host watch (decision 10); bigger observability work stays out.
- 2026-12-12: owner: add the OVH automated backup (free tier),
  etckeeper, and Docker cleanup (decisions 11–14).
- 2026-12-12: second Gemini 4 Neon pass on tooling; outcome in decision 15. Checked on the
  host: the services it named use about 60 MB together, not 106 (fwupd 7 MB, snapd
  inactive); kernel cleanup is already on by default.
- 2026-12-12: slice 3a built. **1.** `setup_vps.sh --no-sync` generated both slices
  in a macOS scratch copy. All five generated SeatWatch services declared
  `Slice=seatwatch.slice`, both host-watch units were ignored, and `git status`
  was identical before and after generation. **2–3.** Five focused tests passed
  for Vite and Wrangler heap overrides and defaults, and for a missing `jj`
  producing a warning with `ok=true`. The existing GCP scheduler's `NODE_OPTIONS`
  will also take precedence once it runs this code. **4.** `bash -n` passed on
  each shell script and tuning help listed `swap`. **4a.** Dry runs returned 1
  for the forced disk failure and 0 with default thresholds and containers
  disabled. A stubbed curl also verified the success URL, failure POST body,
  and absence of any ping in dry runs. **5.** `make check-fast` passed with
  loopback binding permitted (813 passed, 6 skipped).
- 2026-12-12: Litestream v0.5.0 uses Go's `os.ExpandEnv` before parsing YAML,
  and v0.5.18 uses `os.Expand` with `os.Getenv` for ordinary variables. In both,
  an unset replica suffix expands to empty.
  [v0.5.0 source](https://github.com/benbjohnson/litestream/blob/v0.5.0/cmd/litestream/main.go#L340-L370),
  [v0.5.18 source](https://github.com/benbjohnson/litestream/blob/v0.5.18/cmd/litestream/main.go#L547-L581),
  [Go environment API](https://pkg.go.dev/os#ExpandEnv).
