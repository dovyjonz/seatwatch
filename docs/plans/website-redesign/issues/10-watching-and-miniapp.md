# 10: Watching section, Copy for bot, Mini App backend, session and theme

Status: resolved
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

Modern Web Guidance Step 3 cross-check against the offline guides:

- **copy-button** — Native `--copy` and `commandfor` target the import text. The
  feature-detected click fallback shares the same Async Clipboard handler. Copy
  keeps focus, reports success and failure, and distinguishes repeated announcements.
  The spec's shared `#status` announces the same text shown beside the button,
  so there is no separate live bubble, animation, or deprecated clipboard fallback.
- **dark-mode** — The shared shell already declares the supported color schemes.
  Telegram's initial and changed color schemes set `data-theme`, and both chrome
  colors read `--paper`. The Mini App expands minified hex colors before passing
  them to Telegram. In forced-colors mode `--paper` is the CSS system color
  `Canvas`, so the page skips the Telegram color calls. The existing root tokens
  and media query follow §4.4.
- **accessibility** — Checked native links and buttons, the table caption and scoped
  headers, explicit table roles for the phone grid, named seat strips and sparklines,
  and use of the shared focus ring and touch-target styles. Removing a row restores
  focus to the adjacent action or the Watching heading. Browser and assistive
  technology checks remain unverified in the sandbox.
- **js** — Reused URLSearchParams-based launch parsing and safe storage. Grouped
  watches with `Map.groupBy`, updated DOM with `replaceChildren` and text nodes,
  and serialized the authenticated requests. The API client reports fixed messages
  for transport errors and keeps the signed launch data out of messages and logs.

The offline pack had no responsive-table guide. Watching reuses the Courses
responsive grid and the shared scroll wrapper, within this ticket's file scope.
Compared the markup with SysHome and SysPhoneHome. The phone grid reserves room
for the removal action and omits sparklines, open counts and capacity deltas as
drawn. Captions and blank zero gains follow the spec. Chromium's sandbox launch
failure prevented running `make design-shots PAGE=overview` through capture.

The redesigned pages use `components/miniapp.ts`. The old dashboard still imports
`src/miniapp.ts` in this worktree. Ticket 12 owns that dashboard's removal.

- 2026-12-08: resolved in qmrzppsztmpn. Lead: populated Watching shots in run/shots/10w match SysHome; short type labels (Lec/Rec) added here for all seat strips.
