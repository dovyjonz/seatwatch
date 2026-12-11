# 06: Mini App profile picker and verdicts

Status: ready-for-agent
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
