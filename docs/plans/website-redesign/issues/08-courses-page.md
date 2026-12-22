# 08: Courses page

Status: resolved
Blocked by: 14 (components, watch store), 04 (course index)
Size: subtle
Touches: `frontend/src/pages/courses.ts` (new), `frontend/src/model/coursesFilter.mjs` (new), `frontend/src/ui/pages/courses.css` (new), `src/seatwatch/website/templates.py`, `src/seatwatch/website/templates/courses.html.jinja` (new), `src/seatwatch/services/website_service.py` (generate `/semesters/<slug>/courses/index.html`; add to the allowed output dirs check ~798 if needed), `frontend/vite.config.mjs`, `frontend/test/coursesFilter.test.mjs` (new), `tests/test_website_templates.py`, `frontend/test/browser-smoke.spec.mjs`; hot: templates.py, website_service.py, vite.config.mjs, browser-smoke
Milestone: A

## Work

Spec §7.2, design.md §3.3. Data comes from the summary and `loadCourseIndex()`.

- `coursesFilter.mjs`: filter (substring over code, title and professors, reusing
  `courseSearch.mjs` normalisation), department, level (100–400 and 500+), with-seats,
  sorts (Course, Left, gain or Full by, with the term-switch reset rule), department
  group rows, paging by 60, and URL state parse/serialise.
- KPIs for `live` and `ended`. `TAKEN IN {group} SLOT` reads its first-5-min caption
  from `slotRecap`, not a literal.
- Department nav (200px, `All` first, `aria-pressed`). On phone, a native `<select>`.
- Table with typed seat strips, sparkline, professors, Left with `.lim` and the
  cap-delta line, gain or Full by, status, and the Watch toggle from ticket 14.
- The empty state and `Clear filters`. Count heading `{n} courses in {DEPT}`. An
  unknown code from the header search lands on this empty state.
- Phone (not drawn): the department `<select>`, and rows in the phone watch-row grid
  with no sparkline and no professors column (spec §7.2).
- The mock's `cat` field is not shown and not published.
- Header search on other pages submits `?q=` here; an exact code match redirects to the
  course page.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve: sortable-table, dynamic-sort, responsive-table, forms (filter, level, with-seats), form-factor-adaptation, state-aware-sticky-headers (only if headers become sticky), accessibility, performance. Search for any other UI pattern you build. Record what you used in Comments (spec Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (spec Acceptance 18).
- `node --test frontend/test/coursesFilter.test.mjs` passes (filter, level 500+, sorts,
  reset rule, paging, URL round-trip).
- The Courses parts of spec Acceptance 1, 4 and 11 (filter, URL, sort, header search)
  pass.
- `make check` and `make test-browser` are green.

## Comments

Modern Web Guidance Step 3 used the pre-retrieved sortable-table, dynamic-sort,
responsive-table, forms, form-factor-adaptation, accessibility, and performance
guides. The source cross-check confirmed scoped table headers and a caption,
invoker commands with click fallback, row moves with an insertion fallback,
active-column `aria-sort`, and a single polite status region. The filter uses
named native inputs, a fieldset, and a GET form. The phone layout keeps table
semantics in a container query and uses the shared touch sizing and focus tokens.
The page preloads shared fonts, reserves loading space, and uses the verified
summary and course index with 60-row batches and no layout reads during sorting.

The spec calls for fixed sort directions, a Level button segment, 44px touch
targets, and a hidden filter label. The design omits sticky headers and defines
the phone grid, with column associations supplied by the table. The static shell
loads data in JavaScript. Shared hashed stylesheets and HTTP caching cover
publication, and sorting has no animation. The spec excludes adding axe-core.
The single-line-overflow guide was unavailable offline. Truncated titles and
professor names stay in the DOM and wrap when their row has keyboard focus.

Compared the implementation against SysCourses and the phone Watching rows in
SysPhoneHome. `make design-shots PAGE=courses` generated the fixture site, then
Chromium failed to launch with a sandbox permission error. Screenshot comparison
and visual sign-off are pending.

Review round 1 widened the phone Watch column to fit the pressed label on one
line. The form-factor and responsive-table cross-check retained the 44px touch
target and the existing row grid. The 390px smoke test checks that the pressed
label occupies one line and fits inside the button.

- 2026-12-08: resolved in mlrrnkwq. Review r1 fixed the phone Watch label wrap. Open, not this ticket: section type labels read LECTURE/RECITATION where the design has LEC/LAB (shared seat strip); the courses page hides the header search.
