# 06: Course page: route, template, title, KPIs, sections table

Status: resolved
Blocked by: 14 (components, slots, watch store), 03 (summary v2 and `changes` for chips), 15 (chip wording)
Size: subtle
Touches: `frontend/src/pages/course.ts` (new), `frontend/src/ui/pages/course.css` (new), `src/seatwatch/website/templates.py`, `src/seatwatch/website/templates/course.html.jinja` (new), `src/seatwatch/services/website_service.py` (course route generation ~300–350), `frontend/vite.config.mjs` (new entry), `tests/test_website_templates.py`, `frontend/test/browser-smoke.spec.mjs`; hot: templates.py, website_service.py, vite.config.mjs, browser-smoke
Milestone: A

## Work

Course routes `/courses/<sem>/<course>/` render a full Course page instead of the
semester page with a modal (spec §7.1, design.md §3.2 and §4). Keep
`data-initial-course`, `data-manifest-url`, `data-preview-hash`, `data-page-archived`
and the OG tags, because `share.py` and the Worker read them. The page uses the new
shell (ticket 01) and its own Vite entry (`pages/course.ts`).

- Breadcrumb, h1 (code + Garamond title + status tag), term `.seg` (`?term=`), and the
  Watch toggle from ticket 14.
- KPIs for the current term, and for previous or ended terms (`at end` set). The Your
  slot KPI reads `model/slots.mjs`. Its `Pick your year` control is a `.seg` that saves
  `seatwatch.year`.
- Sections table: sorts, chips from `eventText.mjs` (two, then `+N more` linking to
  `#changes-{section}`; the anchors land with ticket 16), the professor-change chip,
  removed rows last, and the ended-term Full by column. Phone row grid.
- Leave a reserved-height block where the graph goes (ticket 16).
- States from §7.1: archived course, all sections removed (`Gone`), `before`, load
  error, and no previous term (the term `.seg` has one option).
- Replace the browser-smoke tests that open the modal with Course page tests. Keep the
  old semester page's other smoke tests until ticket 09.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve:
sortable-table, responsive-table, toolbar (`.seg` groups), form-factor-adaptation,
content-first-noise-reduction, accessibility, cross-document-transitions, html. Search
for any other UI pattern you build. Record what you used in Comments (Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (Acceptance 18).
- The Course parts of Acceptance 1 (SysCourse and SysPhoneCourse, minus the graph,
  All changes, heatmap and Professors), 4, 11 (term switch, Watch toggle) and 12 pass.
- `uv run pytest tests/test_website_templates.py` passes.
- `make check` and `make test-browser` are green.

## Comments

Modern Web Guidance Step 3 review used sortable-table, responsive-table, toolbar,
form-factor-adaptation, content-first-noise-reduction, accessibility,
cross-document-transitions and html.

- The section table uses a caption, scoped headers, a named scroll region and the
  shared sort controls. The active header carries `aria-sort`, existing rows move
  within their own bodies, and `#status` announces the sort. The shared helper
  falls back to click and DOM append where invoker commands or `moveBefore()` are
  unavailable. The offline bundle did not include the supplemental dynamic-sort
  guide referenced for the DOM move fallback.
- The container query makes phone rows a fixed-sort grid with a labelled seats
  value and hides desktop-only columns. The page uses the shared spacing, theme
  and focus styles. Term, Watch and year controls use native buttons and
  `aria-pressed`. The shell supplies the skip link, term disclosure and reduced-motion
  view transition opt-in. The term form works as a normal GET navigation.
- The design calls for independent, tabbable button groups, so the composite
  toolbar and its roving keyboard focus do not apply. The document provides
  vertical scrolling and the table wrapper provides horizontal scrolling. The
  page skips optional row animation. The shared Watch toggle uses the designed
  Watch and Watching wording.
- Compared markup and layout to SysCourse at 1280 and SysPhoneCourse at 390.
  Playwright could not bind its fixture server, and Chromium launch failed at
  Mach port registration. Screenshots and browser acceptance remain unverified.

- 2026-12-08: resolved in ykzxrmzv. Lead aligned the phone sort reset with the 552px container query (ResizeObserver on #course-sections) and merged with 09. The old Telegram Watch smoke tests went with the modal; ticket 10 must cover Watch in the Mini App again.
