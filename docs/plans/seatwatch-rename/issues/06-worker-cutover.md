# 06: Move seatwatch.fyi to the Worker named seatwatch

Status: resolved
Blocked by: 05; owner's explicit authorization for the deploy, the domain move and each deletion
Size: subtle
Touches: Cloudflare account (Workers, custom domain `seatwatch.fyi`); `docs/plans/repository-restructure.md` (delete the done Worker bullet); optional external names
Milestone: B

## Work

Production. Read `docs/operations.md` (site and Worker sections) and the dashboard and
production skills first.

1. **Inventory (read only).** List the account's Workers and Pages projects. Confirm the
   Worker `registrar-monitor` holds the `seatwatch.fyi` custom domain, and the Pages
   project `registrar-monitor` exists and redirects (spec criterion 11's `curl`). Note
   the other Workers (`registrar-monitor-preview-images`, `monitor`, `noisy-water-fd35`).
2. **Deploy from the VM** as operations describes for a manual publish, as the runtime
   user: `seatwatch deploy --deploy` from `/home/dmitry_s_ivanenko/seatwatch`. This
   generates from production data and runs `wrangler deploy`, which creates Worker
   `seatwatch` with the `seatwatch.fyi` custom-domain route from `wrangler.jsonc`.
   (`--force` alone only generates; `--upload-only` uploads an existing build.)
3. **Custom domain.** If wrangler moves the domain to `seatwatch`, go on. If it refuses
   because `registrar-monitor` holds it, detach `seatwatch.fyi` from the Worker
   `registrar-monitor` in the dashboard (Workers & Pages → the **Worker**
   registrar-monitor → Settings → Domains & Routes) and re-run
   `seatwatch deploy --upload-only` at once; the site is down in between. Record which
   happened in Comments.
4. **Check** spec criterion 11 except the "no Worker named `registrar-monitor`" part.
   Rollback while the old Worker still exists: point the domain back at
   `registrar-monitor` in the dashboard.
5. **Delete the old Worker** `registrar-monitor` only after step 4 passes:
   `npx wrangler delete --name registrar-monitor` (acts on Workers only). Never delete
   the **Pages project** `registrar-monitor`: it serves the old-URL redirect (Decision 10).
   Check the redirect still returns 301 afterwards.
6. **Optional, separate confirmation:** delete the unused Workers
   `registrar-monitor-preview-images`, `monitor`, `noisy-water-fd35` (list first,
   confirm each by name). Then delete the done Worker cleanup bullet from
   `docs/plans/repository-restructure.md`, or trim it to whatever remains.
7. **Optional, owner only:** Telegram bot display name and description (BotFather),
   channel title, GCP project display name, Healthchecks.io check name. Not the bot
   username.

## Done when

- Spec criterion 11 holds.
- After step 6, `rg -i 'registrar[-_ ]?monitor' docs/plans/repository-restructure.md` prints nothing, and spec criterion 1 holds with only its permanent allowed lines.

## Comments

- 2026-11-27: review moved this after the VM cutover (deploy from production data, not a
  laptop), fixed the deploy flag, and moved the old Worker's deletion after verification.
- 2026-11-27: done. Outside a registration window `seatwatch deploy --deploy` skips
  generation and refuses a stale deploy, so the owner approved `--deploy --force`.
  Wrangler created Worker `seatwatch` (version 30e4d9a8) and moved the `seatwatch.fyi`
  custom domain itself; no dashboard detach, no downtime. Checked: `/` 200, title and
  `og:site_name` SeatWatch, `/preview/course/fall-2026/econ-102/…png` 200 image/png
  227 KB, Pages redirect 301 to `https://seatwatch.fyi/semesters/`. Deleted Worker
  `registrar-monitor` through the Workers API (only after the domain showed
  `seatwatch`); Pages project `registrar-monitor` kept. Step 6 (unused Workers
  `registrar-monitor-preview-images`, `monitor`, `noisy-water-fd35`) and step 7 not done.
- 2026-11-27: step 6 done with owner approval: deleted Workers `registrar-monitor-preview-images`, `monitor`, `noisy-water-fd35`; the account now has only Worker `seatwatch` and Pages project `registrar-monitor`. Removed the cleanup bullet from `repository-restructure.md` (today's deploy also covered its `workers_dev: false` part). Criterion 1 now prints only its permanent lines.
