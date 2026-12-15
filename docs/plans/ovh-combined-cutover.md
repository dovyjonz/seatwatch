# Combined cutover to OVH: runbook

Status: **done 15 Dec 2026**, 15:18–15:40; the bot was offline about 4 minutes. Owner, 15 Dec 2026: deploy the redesign directly on the OVH
VPS instead of on GCP first. Replaces slice 5 of the [OVH migration](ovh-vps-migration-spec.md),
ticket 13 of the website redesign and steps 2–6 of estimator ticket 07.

Must finish well before Tue 22 Dec 09:00 (P1 opens). All times are Almaty.

## State on 15 Dec (read-only check)

- OVH: units installed and disabled, none running. uv, Node 24.18.0, cloudflared and
  Litestream 0.5.17 installed. `.env`, tunnel credentials and host watch in place. Swap on,
  31 GB free, both music containers healthy. Checkout at `8722e186`. `data/` holds only
  `registrar-chain.pem`. `seatwatch` lingers, its user manager has the `memory` controller,
  and `.env` sets `LITESTREAM_REPLICA_SUFFIX=-ovh` and `WEBSITE__BUILD_MEMORY_MAX=1G`.
- GCP: **not checked**. Revision, unit state, Litestream version and data size are unknown.

## Result

- OVH runs `53df6e74`. Four `seatwatch*` units active and enabled, no restarts. Site Worker
  version `475ba3fd`; the one before it was `cefb6273`.
- All seven databases matched GCP by SHA-256. The bot database went from schema v1 to v3 with
  its 45 subscriptions.
- GCP's scheduler had been inactive, so `poll` and `baseline` ran (before step 9, to publish
  fresh data). Snapshot 3 is the Spring 2027 baseline.
- The GCP VM is stopped, not deleted. The laptop copy is `~/seatwatch-cutover-backup-20261215/`.
- Not checked: OVH control panel backup age, Healthchecks.io dashboard, and the Mini App,
  `/profile` and `/watches` in a real Telegram client.
- The registrar changed the priority list after the forecast was built (ECON 120 tiers;
  ELCE 355 became ELCE 350). Rebuild the forecast by 21 Dec.

## Order

`V` runs on the VPS, `G` on GCP, `L` on the laptop. Stop at the first failed check.

On `V`, log in as `ubuntu` and work in `/srv/seatwatch`. Run every `seatwatch` command as
`sudo -u seatwatch .venv/bin/seatwatch ...`: only that user can read `.env`, and files
written as `ubuntu` would block the services later. `SW` below stands for that prefix.

0. **Preconditions.** OVH control panel shows a backup under 24 h old. `main` is green and
   holds the B5 pull request. No milestone within 24 h.
1. **G, read-only.** Record `git rev-parse HEAD`, each `seatwatch*` unit's and timer's active
   and enabled state, `litestream version`, `du -sh data`, `seatwatch db stats`, the latest
   snapshot id per semester and the bot database's `PRAGMA user_version`. Note whether
   `data/enrollment_spring_2027.db` exists and has snapshots.
2. **L, code; then V, units.** On `L`: `VM_SSH=ssh VM_HOST=51.68.225.15 VM_USER=ubuntu
   VM_PATH=/srv/seatwatch make deploy-vm REV=<main sha>`. On `V`: regenerate units with
   `RUNTIME_USER=seatwatch scripts/setup_vps.sh --no-sync`, diff them against
   `/etc/systemd/system`, install changes, `daemon-reload`.
3. **L → V, forecast and priorities.** Copy `data/forecasts/spring-2027.json` and
   `data/priorities/spring-2027/` to the same paths, then fix ownership as in step 7. The
   forecast's SHA-256 matches the 15 Dec entry in
   [frozen.md](registration-estimator-spec/evidence/frozen.md).
4. **G, stop writers.** Stop and disable `seatwatch.service`, `seatwatch-bot`,
   `seatwatch-tunnel`, any `seatwatch-priorities.timer`, the network watchdog timer, and
   `seatwatch-litestream` last. Heavy jobs outlive the scheduler: wait until no
   `seatwatch-heavy-*` scope is left. Downtime starts.
5. Confirm the tunnel has zero connectors.
6. **G.** As the runtime user, `PRAGMA wal_checkpoint(TRUNCATE)` on every database in `data/`.
7. **G → L → V, data.** `rsync -a` GCP's `data/` into a new, empty laptop directory outside
   any checkout, then from there to `V`. Exclude `.*-litestream`, `*-wal`, `*-shm`,
   `registrar-chain.pem`, `forecasts/` and `priorities/spring-2027/` both times. On `V`:
   `sudo chown -R seatwatch:seatwatch data && sudo chmod -R g+rwX data`.
   `PRAGMA integrity_check` is `ok` for each database and snapshot ids match step 1. Keep the
   laptop copy: it is the rollback copy.
8. **V, rehearse.** If step 1 found no Spring 2027 snapshots, first run
   `SW db initialize`, `SW poll` and `SW baseline`, each with `--semester "Spring 2027"`.
   Then `sudo -u seatwatch ./scripts/runtime_doctor.sh` and
   `SW rehearse --semester "Spring 2027"`. Both pass.
9. **V, site.** `SW deploy --force`, inspect, `SW deploy --upload-only --dry-run`, then
   `SW deploy --upload-only`. This also deploys the site Worker (new preview cards). Publish
   before starting the bot, which points its menu button at the site.
10. **V, start.** Enable and start `seatwatch-litestream`, `seatwatch-tunnel`, then
    `seatwatch-bot`. The bot migrates its database to schema v3 here.
11. **V, scheduler.** Look at step 1. If GCP's `seatwatch.service` was **already inactive
    then**, run `SW poll` and `SW baseline` with `--semester "Spring 2027"`, so old changes
    are not posted to the channel. If it was **active**, skip both: `baseline` would silently
    drop the changes made during the cutover. Then enable and start `seatwatch.service`.
12. **Verify.** Overview, Courses and a Course page on desktop and phone, light and dark,
    with `At your slot` filled in for a Spring 2027 course; a live `og:image` URL returns a
    PNG; the Mini App opens; `/profile` and `/watches` answer; `getWebhookInfo` has no new
    error; the four units are active with `NRestarts=0`; `SW db stats` matches step 1;
    `litestream ltx` lists files under the `-ovh` paths; Healthchecks.io has a ping;
    `scripts/host_watch.sh --dry-run` exits 0; both music containers are healthy;
    `SW forecast live --semester "Spring 2027"` refuses because no slot has opened.
13. **G.** Confirm every `seatwatch*` unit is disabled and inactive, then stop the VM. Do not
    delete it. Point the laptop's `VM_*` defaults at OVH.

## Rollback

Until step 10, `enable --now` the GCP units again: nothing on GCP changed. After step 10 the
bot database is schema v3 and may hold new watches. Stop and disable the OVH units, confirm
zero tunnel connectors, and start GCP from its own untouched `data/`; watches and deliveries
written on OVH since step 10 are then lost unless replayed by hand. If step 11 ran, `poll` and
`baseline` on GCP before its scheduler, or it repeats channel posts. Roll the site back on `V`
with `sudo -u seatwatch npm --prefix frontend exec wrangler -- rollback --config
workers/site/wrangler.jsonc`.
