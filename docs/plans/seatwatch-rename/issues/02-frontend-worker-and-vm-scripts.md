# 02: Rename the frontend, Worker and VM script names

Status: resolved
Blocked by: none (runs side by side with 01; uses the names fixed in the spec, not 01's code)
Size: pattern
Touches: `frontend/package.json`, `frontend/package-lock.json`, `frontend/src/bookmarks.ts`, `frontend/src/style.css`, `frontend/previews/root.svg`, `frontend/previews/root.png`, `frontend/vite.config.mjs`, `frontend/playwright.config.mjs`, `frontend/test/browser-smoke.spec.mjs`, `frontend/test/viteBuild.test.mjs`, `frontend/test/viteConfig.test.mjs`, `workers/site/package.json`, `workers/site/package-lock.json`, `workers/site/wrangler.jsonc`, `workers/site/src/card.ts`, `workers/site/worker-configuration.d.ts` (regenerated only), `scripts/setup_vps.sh`, `scripts/tune_vm.sh`, `scripts/runtime_doctor.sh`, `scripts/healthcheck_pause.sh`, `Makefile`, `.gitignore`, `.env.example`
Milestone: A

## Work

Follow spec section 2. No production change: do not deploy, and do not run
`tune_vm.sh` or `setup_vps.sh`.

Frontend and Worker:
1. `frontend/package.json`: `"name": "seatwatch-dashboard"`, description `"Dashboard
   source for SeatWatch (deployed as Worker static assets)"`; `npm install --prefix
   frontend` to regenerate the lock (only name lines should change).
2. `workers/site/package.json`: `"name": "seatwatch-site"`; `npm install --prefix workers/site`.
3. `workers/site/wrangler.jsonc`: `"name": "seatwatch"`, nothing else. The next deploy
   then creates a new Worker; ticket 06 handles the cutover.
4. `frontend/src/bookmarks.ts:38` toast → `'Copied. Paste this into SeatWatch on Telegram.'`.
5. "Enrollment Monitor" → "SeatWatch" (spec Decision 11): `workers/site/src/card.ts:334`
   fallback title and any Worker test asserting it; `frontend/src/style.css:1` comment;
   `frontend/previews/root.svg:11` text. Regenerate `frontend/previews/root.png` from
   the edited SVG at the same 1200×630 size (any rasterizer that has the SVG's fonts,
   e.g. Playwright's Chromium screenshot of the SVG at 1200×630, or `rsvg-convert -w
   1200 -h 630`). Compare it visually with the old PNG: only the title text may differ.
6. Env vars (spec Decision 13): `REGISTRAR_VITE_OUTPUT_DIR` → `SEATWATCH_VITE_OUTPUT_DIR`
   in `frontend/vite.config.mjs:4-5`; `REGISTRAR_SITE_DIR` → `SEATWATCH_SITE_DIR` in
   `frontend/playwright.config.mjs:3` and `frontend/test/browser-smoke.spec.mjs:5`. No
   fallback to the old names.
7. Frontend test temp-dir prefixes `registrar-monitor-vite-` → `seatwatch-vite-`.

VM scripts:
8. `scripts/setup_vps.sh`: the six generated unit files and every reference to them
   follow the unit mapping in spec section 2 (`cat >` targets, `Wants=`, `After=`,
   `Before=`, `Unit=`, `SyslogIdentifier=`, the echoed install/enable commands at the
   end). `Description=` lines say SeatWatch (e.g. `SeatWatch Polling Daemon`); the
   opening echo says `Setting up SeatWatch on VPS...`; the scheduler and bot
   `ExecStart=` use `$PROJECT_ROOT/.venv/bin/seatwatch schedule` / `… bot`.
9. `scripts/tune_vm.sh`: every managed path and marker:
   `/etc/sysctl.d/90-seatwatch.conf`, `/etc/tmpfiles.d/90-seatwatch-thp.conf`,
   `/etc/systemd/journald.conf.d/90-seatwatch.conf`,
   `/etc/systemd/system/${unit}.d/90-seatwatch.conf`,
   `/etc/systemd/system/user@.service.d/90-seatwatch-delegate.conf`,
   `/etc/udev/rules.d/60-seatwatch-io-scheduler.rules`, backup suffix
   `$cfg.seatwatch.bak` (the check, the copy, and the comment naming it), the marker
   `# Managed by scripts/tune_vm.sh (seatwatch).`, and every unit name and comment
   (including how it finds the runtime user from the installed scheduler unit). Do not
   add code that removes the old files; ticket 05 does that by hand (Decision 5).
10. `scripts/runtime_doctor.sh`: `MONITOR="$PROJECT_ROOT/.venv/bin/monitor"` → a
    `SEATWATCH` variable pointing at `.venv/bin/seatwatch`, and its uses; any unit or
    group names.
11. `scripts/healthcheck_pause.sh`: `` `monitor schedule` `` → `` `seatwatch schedule` ``; any unit names.
12. `Makefile`: `RUNTIME_PATHS` `$(HOME)/.local/share/registrar-monitor/` →
    `$(HOME)/.local/share/seatwatch/`; `$(UV) run monitor deploy --force` →
    `$(UV) run seatwatch deploy --force`.
13. `.gitignore` lines 54–59: the six `scripts/seatwatch*` unit files.
14. `.env.example`: the Litestream comment names `seatwatch-litestream`.
15. `scripts/deploy_vm.sh`: leave the `--project registrarmonitor` example (real GCP
    project id).
16. After `make worker-check`, check `jj diff workers/site/worker-configuration.d.ts`:
    `wrangler types` may regenerate it; keep the regenerated file if it changed.

## Done when

- `rg -n -i 'registrar[-_ ]?monitor|enrollment monitor\b|REGISTRAR_(VITE_OUTPUT|SITE)_DIR' frontend workers/site scripts/*.sh Makefile .gitignore .env.example -g '!node_modules'` prints only the `scripts/deploy_vm.sh` `--project registrarmonitor` line.
- `rg -n -e 'bin/monitor\b' -e '\bmonitor (schedule|bot|deploy)\b' -e '`monitor`' scripts Makefile` prints nothing.
- `rg -c registrarmonitor scripts/tune_vm.sh` prints nothing.
- Spec criterion 8 holds; `bash -n` passes for `setup_vps.sh`, `tune_vm.sh`, `runtime_doctor.sh`, `healthcheck_pause.sh`; if `shellcheck` is installed it reports nothing new against the parent revision.
- `node --test frontend/test/*.test.mjs` and `npm --prefix workers/site test` pass.
- `frontend/previews/root.png` is 1200×630 (`sips -g pixelWidth -g pixelHeight`) and shows "SeatWatch".
- Spec criterion 7 holds (`make worker-check`; network and wrangler auth, dry run only).

## Comments

- 2026-11-27: review added the site brand, env vars, preview image, `worker-configuration.d.ts`; dropped a no-op Makefile help item.
- 2026-11-27: resolved in 0c4f3b2f.
- 2026-11-27: worker added `root: websiteRoot` to `frontend/test/viteBuild.test.mjs` (test failed when run from the repo root). `make worker-check` passes, but wrangler 4.157 does not print the Worker name in its dry run; evidence for criterion 7 is `wrangler.jsonc` `"name": "seatwatch"`. `worker-configuration.d.ts` changed only its header.
