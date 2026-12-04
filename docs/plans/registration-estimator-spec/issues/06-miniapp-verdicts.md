# 06: Mini App profile picker and verdicts

Status: ready-for-agent
Blocked by: 04, 05; redesign ticket 10 (the Mini App Watching section)
Size: pattern
Touches: the modules redesign 10 leaves: `frontend/src/components/miniapp.ts`, `frontend/src/components/watching.ts`, `frontend/src/miniappApi.mjs`, plus ticket 04's picker component; `frontend/test/miniappApi.test.mjs`, `frontend/test/browser-smoke.spec.mjs` (hot). Runs after redesign 10 and before redesign 12.
Milestone: E3

## Work

Spec §5 (ticket 06 part). Load `modern-web-guidance` first.

- In the Mini App, the year/program picker reads and writes `GET`/`PUT
  /miniapp/profile` instead of localStorage, and writes the year through to
  `seatwatch.year`, so the redesign's header strip and heatmap default follow it.
  Outside Telegram nothing changes.
- Each watch shows its verdict tag, slot and `usually fills by`, from the watch API
  fields, using ticket 04's tag rendering.

## Done when

- Spec criterion 11 (API client test plus browser smoke with a mocked API).
- `make check` and `make test-browser` green.

## Comments
