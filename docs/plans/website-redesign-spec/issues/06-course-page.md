# 06: Course page: route, template, title, KPIs, sections table

Status: ready-for-agent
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
