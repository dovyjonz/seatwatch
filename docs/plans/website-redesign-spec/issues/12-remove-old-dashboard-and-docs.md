# 12: Remove the old dashboard; update docs and skills

Status: ready-for-agent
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
