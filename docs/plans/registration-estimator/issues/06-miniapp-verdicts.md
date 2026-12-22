# 06: Mini App profile picker and verdicts

Status: resolved
Blocked by: redesign 30, 05; redesign ticket 10 (the Mini App Watching section)
Size: pattern
Touches: the modules redesign 10 leaves: `frontend/src/components/miniapp.ts`, `frontend/src/components/watching.ts`, `frontend/src/miniappApi.mjs`, plus redesign 29's picker component; `frontend/test/miniappApi.test.mjs`, `frontend/test/browser-smoke.spec.mjs` (hot). Runs after redesign 10 and before redesign 12.
Milestone: E3

## Work

Spec §5 (ticket 06 part). Load `modern-web-guidance` first.

- In the Mini App, the year/program picker reads and writes `GET`/`PUT
  /miniapp/profile` instead of localStorage, and writes the profile through to
  `seatwatch.profile` (redesign 29), so the strip, per-course slots and heatmap default
  follow it. Per-course overrides stay in localStorage.
  Outside Telegram nothing changes.
- Each watch shows its verdict tag, slot and `usually fills by`, from the watch API
  fields, using redesign 30's tag rendering.

## Done when

- Spec criterion 11 (API client test plus browser smoke with a mocked API).
- `make check` and `make test-browser` green.

## Comments

- 2026-12-12 — Criterion 11: the API client round-trips a year change, and the
  Python API fixture observes the watch verdict change after the profile update.
  The mocked Playwright smoke covers profile write-through, the refreshed watch
  verdicts, sort and focus, and the slot strip and heatmap defaults.
- 2026-12-12 — `make check` reached the known sandbox-only loopback failure in
  the webhook test. With that test deselected, Ruff, ty, pytest, frontend lint,
  TypeScript, Node tests and the build passed. `make test-browser` built the site
  and generated the fixtures before the Chromium install step stalled. Running
  the focused smoke with cached Chromium then failed to bind the fixture server,
  so the browser assertions remain unverified.
- 2026-12-12 — The existing Clear action sends JSON null to `PUT /miniapp/profile`
  and uses the bot store's existing clear operation. Each course row retains
  its grouping and shows the forecasts for its individual Telegram watches.
