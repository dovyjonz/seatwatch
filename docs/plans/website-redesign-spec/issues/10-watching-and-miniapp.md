# 10: Watching section, Copy for bot, Mini App backend, session and theme

Status: ready-for-agent
Blocked by: 04 (course index), 06 and 08 (pages that show Watch toggles), 17 (the Overview middle row)
Size: subtle
Touches: `frontend/src/components/watching.ts` (new), `frontend/src/model/watchStore.mjs` (Mini App backend), `frontend/src/model/miniappSession.mjs` (new), `frontend/src/pages/{overview,course,courses}.ts`, `frontend/src/miniapp.ts` → `frontend/src/components/miniapp.ts`, `frontend/src/miniappApi.mjs`, `frontend/src/telegramImport.mjs`, `frontend/test/{watchStore,miniappSession,miniappApi}.test.mjs`, `frontend/test/browser-smoke.spec.mjs`; hot: browser-smoke
Milestone: C

## Work

Spec §7.4. Ticket 14 built `watchStore.mjs` with the web backend; this ticket adds the
Mini App backend behind the same interface and the Overview section.

- **Session**: today `miniapp.ts:94` starts only when the Telegram launch hash is
  present, and the hash is gone after the first navigation between real pages. At
  launch, store the session in `sessionStorage` under `seatwatch.miniapp`; every page
  resumes from it. Never log `initData`. Choose the backend once per page: Mini App
  when a session exists and `website.miniapp_api_url` is set, otherwise web.
- **Mini App backend**: `miniappApi.mjs` (`GET/POST /miniapp/watches`,
  `DELETE /miniapp/watches/{id}`). Bot watches belong to the bot's active semester and
  may be section-level (`miniappApi.mjs:45-63`):
  - On another semester's Overview, the section reads `Your Telegram watches are for
    {semester}.` with a link.
  - Section-level watches appear as their course row with the watched section codes.
  - `×` removes every watch for the course, labelled `Stop watching {code} ({n}
    watches)` when there is more than one.
- **Watching rows** on desktop and phone (design.md §3.1 and §4) from the summary and
  course index: typed strips, `{open} of {total} open`, sparkline, Left with `.lim` and
  the cap delta, slot gain, status, a note chip (the first course-index chip in
  watch-row wording) and the `×` button.
- **Captions and empty state** as in §7.4. `Copy for bot` (`Copy {n} for bot`) on the
  web only: an invoker command with the Async Clipboard API and a click fallback,
  announced in `#status`.
- **Mini App chrome**: `data-theme` from `colorScheme` and `themeChanged`; header and
  background colours from `--paper`; the BackButton on Course and Courses pages calls
  `history.back()`. Keep the existing init and auth flow.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve:
copy-button, dark-mode, accessibility, js. Search for any other UI pattern you build.
Record what you used in Comments (Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (Acceptance 18).
- `node --test frontend/test/watchStore.test.mjs frontend/test/miniappSession.test.mjs
  frontend/test/miniappApi.test.mjs` passes (both backends with fakes; section-level
  watches grouped; removing all of a course's watches; session resume).
- Acceptance 5 (the Mini App part, including after navigation) and 11 (watch add and
  remove, Copy for bot) pass.
- `make check` and `make test-browser` are green.

## Comments
