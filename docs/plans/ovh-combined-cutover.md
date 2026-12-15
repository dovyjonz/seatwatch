# Combined cutover to OVH: runbook

Status: draft, under review. Owner, 15 Dec 2026: deploy the redesign directly on the OVH
VPS instead of on GCP first. Replaces slice 5 of the [OVH migration](ovh-vps-migration-spec.md),
ticket 13 of the website redesign and steps 2–6 of estimator ticket 07.

Must finish well before Tue 22 Dec 09:00 (P1 opens). All times are Almaty.

## State on 15 Dec (read-only check)

- OVH: units installed and disabled, none running. uv, Node 24.18.0, cloudflared and
  Litestream 0.5.17 installed. `.env`, tunnel credentials and host watch in place. Swap on,
  31 GB free, both music containers healthy. Checkout at `8722e186`. `data/` holds only
  `registrar-chain.pem`.
- GCP: **not checked**. Revision, unit state, Litestream version and data size are unknown.

## Order

`V` runs on the VPS, `G` on GCP, `L` on the laptop. Stop at the first failed check.

0. **Preconditions.** OVH control panel shows a backup under 24 h old. `main` is green and
   holds the B5 pull request. No milestone within 24 h.
1. **G, read-only.** Record `git rev-parse HEAD`, each `seatwatch*` unit's active and enabled
   state, `litestream version`, `du -sh data`, the latest snapshot id per semester and the
   bot database's `PRAGMA user_version`.
2. **V, code.** `VM_HOST=51.68.225.15 VM_USER=ubuntu VM_PATH=/srv/seatwatch make deploy-vm
   REV=<main sha>`. Regenerate units with `RUNTIME_USER=seatwatch scripts/setup_vps.sh
   --no-sync`, diff them against `/etc/systemd/system`, install changes, `daemon-reload`.
3. **L → V, forecast and priorities.** Copy `data/forecasts/spring-2027.json` and
   `data/priorities/spring-2027/` to the same paths, owner `seatwatch`. The forecast's SHA-256
   matches the 15 Dec entry in `evidence/frozen.md`.
4. **G, stop writers.** Stop and disable `seatwatch.service`, `seatwatch-bot`,
   `seatwatch-tunnel`, then `seatwatch-litestream` last, and the network watchdog timer.
   Downtime starts.
5. Confirm the tunnel has zero connectors.
6. **G.** As the runtime user, `PRAGMA wal_checkpoint(TRUNCATE)` on every database in `data/`.
7. **G → L → V, data.** `rsync -a` of `data/`, excluding `.*-litestream`, `*-wal`, `*-shm`,
   `forecasts/` and `priorities/`. Owner `seatwatch`. `PRAGMA integrity_check` is `ok` for each
   database and snapshot ids match step 1. Keep the laptop copy: it is the rollback copy.
8. **V, rehearse.** As `seatwatch`: `seatwatch doctor`, then
   `seatwatch rehearse --semester "Spring 2027"`. Both pass.
9. **V, site.** `seatwatch deploy --force`, inspect, then `seatwatch deploy --upload-only`.
   This also deploys the site Worker (new preview cards). Publish before starting the bot,
   which points its menu button at the site.
10. **V, start.** Enable and start `seatwatch-litestream`, `seatwatch-tunnel`, then
    `seatwatch-bot`. The bot migrates its database to schema v3 here.
11. **V, scheduler.** If GCP's scheduler was stopped, `seatwatch poll` and
    `seatwatch baseline --semester "Spring 2027"` first, so old changes are not posted to the
    channel. Then enable and start `seatwatch.service`.
12. **Verify.** Overview, Courses and a Course page on desktop and phone, light and dark; a
    live `og:image` URL returns a PNG; the Mini App opens; `/profile` and `/watches` answer;
    `getWebhookInfo` has no new error; `litestream ltx` lists files under the `-ovh` paths;
    Healthchecks.io has a ping; both music containers are healthy;
    `seatwatch forecast live --semester "Spring 2027"` refuses because no slot has opened.
13. **G.** Stop the VM. Do not delete it.

## Rollback

Until step 10, start the GCP units again: nothing on GCP changed. After step 10 the bot
database is schema v3 and may hold new watches. Stop the OVH units, confirm zero tunnel
connectors, and start GCP from its own untouched `data/`; watches and deliveries written on
OVH since step 10 are then lost unless replayed by hand. Roll the site back with
`wrangler rollback`.
