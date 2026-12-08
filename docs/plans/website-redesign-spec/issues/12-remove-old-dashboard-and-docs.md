# 12: Remove the old dashboard; update docs and skills

Status: resolved
Blocked by: 07, 08, 10, 11, 14, 16, 17
Size: pattern
Touches: `frontend/src/{style.css,grid.ts,modal.ts,chart.ts,chartJsCore.ts,chartMapping.mjs,electiveFilters.mjs,routing.ts,search.ts,events.ts,comparison.ts,dom.ts,state.ts,app.ts,main.js,perf.ts,milestones.ts,format.ts}` (delete what has no importer), their tests, `frontend/package.json` + lock, `frontend/vite.config.mjs`, `src/seatwatch/website/config.py` (`_PRIORITY_PALETTES` and milestone `color`), `src/seatwatch/website/static_manifest.py` (drop `color`; raw `events` only if nothing reads it), `docs/architecture.md`, `README.md` (if it describes the dashboard), `.agents/skills/seatwatch-dashboard/`, `frontend/test/browser-smoke.spec.mjs`; hot: all of the frontend hot files
Milestone: C

## Work

- Delete every old module with no importer from the new entries. Delete their tests.
  `npm uninstall chart.js chartjs-plugin-annotation chartjs-plugin-zoom`. Remove the old
  Vite entry. Delete `frontend/dev/` pages that nothing uses. Keep modules the new code
  imports (`safeStorage.mjs`, `urlSlugs.mjs`, `courseRoutes.mjs`, `courseSearch.mjs`,
  `historicalComparison.mjs`, `registrationSemantics.mjs`, `telegramImport.mjs`,
  `miniappApi.mjs`, `manifestData.mjs`) and trim their dead exports.
- Remove milestone `color` from the summary and its config (`card.ts` stopped reading it
  in ticket 11). Check the readers of raw `events` listed in spec §5.2; remove the list
  only if none is left, otherwise leave it and say so in Comments.
- Remove leftover smoke tests for removed ids.
- `docs/architecture.md`: the summary v2, department v2, course index and manifest v2
  fields; the measured sizes and new targets; the page and route list; the design system
  location. Delete the stale "aggregates / recent-event previews / retired entities"
  lines. Lasting decisions from spec §9 (MPA, SVG graphs, classification in Python,
  self-hosted fonts, no theme toggle) go in its decisions section.
- `.agents/skills/seatwatch-dashboard/`: update to the new structure.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve: performance (check the bundle after removal); re-run the Step 3 cross-check of earlier tickets' guides on the final pages. Search for any other UI pattern you build. Record what you used in Comments (spec Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (spec Acceptance 18).
- Spec Acceptance 14 and 16 pass, and the build output has no Chart.js chunk.
- `make check`, `make test-browser` and `make worker-check` are green.
- With local data: `make site-generate && make site-sizes` exits 0 and its table is in Comments (Acceptance 17).

## Comments

- Modern Web Guidance used the offline `performance` guide. Step 3 confirmed the
  production build emits separate page entries, shared chunks and minified CSS,
  with no Chart.js references. Incremental publication refreshes font preloads,
  CSS, module preloads and deferred module scripts for all four page shells.
  Fonts remain self-hosted with selective cross-origin preloads. The existing
  immutable HTTP cache policy covers versioned assets. Inline critical CSS,
  containment and a service worker were outside the bundle-removal work and
  would need separate measurements.
- Step 3 source cross-check of earlier guides:
  - 01 and 11: system dark tokens, Telegram override, SVG favicon and paired
    theme-color metas, scalable type, metric font adjustment, and opt-in
    cross-document navigation under no reduced-motion preference.
  - 05 and 16: named SVG graphs with keyboard scrubbing and frame-scheduled
    pointer updates. The Course history is a native details disclosure with
    fragment links. Page navigation and disclosure work without view transitions.
  - 06, 07, 08, 14 and 17: table captions and named keyboard-scroll regions,
    sort invokers with click fallbacks and live announcements, and pressed
    state for the year, term, watch and department controls. The heatmap
    toolbar has a roving-tabindex fallback. Watch changes its visible label as
    the spec requires, which differs from the toolbar guide's stable label.
  - 09 and 17: Overview reflows to phone KPIs, Watching and department tiles
    with desktop-only graph and activity UI hidden at narrow widths.
  - 10 and 15: Copy for bot uses the Async Clipboard API, an invoker command
    and its click fallback. Event wording groups collections with
    `Object.groupBy` and `Map.groupBy` as covered by the JavaScript guide.
- Acceptance 14 passes. The preview graph uses a typed Worker-local module and
  shares the existing section-activity reconstruction with Course. The Worker
  tests now cover preview mapping. Card snapshots are unchanged, and 120 before
  and after preview card renders matched byte for byte. Raw `events` remain in
  use by the department adapter, Course graph and heatmap, historical
  reconstruction, and preview cards.
- Course fragment links use normal navigation with `popstate` for history
  traversal. The existing click and initial reveal remain. The smoke test
  covers click, back, forward, and reload. No styles changed in the cleanup.
- The dashboard skill text is in `.scratch-skill-12.md` for the lead to move.
  The focused tests and `make check` pass with the known Python loopback test
  deselected. The sandbox blocks the Worker test server and browser checks.
  Standalone Worker typecheck and Wrangler dry run pass.
- Build output before cleanup, with Chart.js packages already absent, was
  199,055 bytes of JavaScript and 78,962 bytes of CSS. That build emitted
  files but failed unresolved imports, so it is a lower bound for a complete
  legacy bundle. After cleanup the build passed at 117,759 bytes of
  JavaScript and 40,545 bytes of CSS.
- The lead will paste the refreshed `make site-generate && make site-sizes`
  table here. The architecture table uses the historical measurements from
  tickets 02–04.

2026-12-08 (lead): `make site-generate && make site-sizes` with local data, exit 0 (Acceptance 17):

```text
Semester     Summary KB  Largest department KB  Course index KB
Fall 2025    99.7 OK     MATH 77.5 OK           68.2 OK
Fall 2026    128.6 OK    MATH 125.9 OK          76.2 OK
Spring 2026  111.1 OK    MATH 93.9 OK           62.9 OK
Spring 2027  59.0 OK     MATH 21.8 OK           44.4 OK
Summer 2025  20.1 OK     MATH 9.0 OK            8.7 OK
Summer 2026  40.5 OK     CHEM 30.8 OK           9.9 OK
```

Lead checks in the worktree: make check, make test-browser (35 passed), make worker-check all green. Reviewer: PASS (non-blocking: unknown page types are skipped silently by _patch_asset_hashes_in_html; re-clicking an already-active #changes link relies on the click handler, not popstate).
