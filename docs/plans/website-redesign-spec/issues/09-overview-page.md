# 09: Overview page: top row, states, 404

Status: resolved
Blocked by: 14 (components, slots), 02 (summary v2), 05 (graph)
Size: subtle
Touches: `frontend/src/pages/overview.ts` (new), `frontend/src/ui/pages/overview.css` (new), `src/seatwatch/website/templates.py` (`build_semester_page`), `src/seatwatch/website/templates/semester.html.jinja` (replaced), `src/seatwatch/website/templates/404.html.jinja` (new, if needed), `src/seatwatch/services/website_service.py` (`validate_public_output` for `404.html`), `workers/site/wrangler.jsonc` (`not_found_handling`, if missing), `frontend/vite.config.mjs` (new entry; semester pages stop referencing `main.js`), `tests/test_website_templates.py`, `frontend/test/browser-smoke.spec.mjs`; hot: templates.py, website_service.py, vite.config.mjs, browser-smoke
Milestone: B

## Work

Spec §7.3, design.md §3.1 and §4. `/semesters/<slug>/` renders the Overview. `/` still
redirects to the latest semester (`build_redirect_index`).

- The visually hidden h1, the "So far" stack and the "Seats taken by slot" graph
  (ticket 05 with `semesterHistory`, and the previous same-season term's summary as the
  grey line, loaded with the existing manifest loader).
- The middle row and the departments are ticket 17, and Watching is ticket 10. Leave
  reserved-height blocks for them so the layout doesn't shift when they land.
- States `before`, `live`, `ended`, load error and the stale line, all with reserved
  heights (Acceptance 13).
- The 404 page (§7.3): check `workers/site/wrangler.jsonc`; if it has no
  `not_found_handling`, add `"404-page"` and generate `404.html` in the new shell. The
  wrangler change is only deployed by ticket 13.
- Phone layout.
- Remove the semester-page smoke tests that target the grid, filters or modal ids
  (`#courseGrid`, `#sortSelect`, `#electiveFilter`, `#departmentToggle`, `#jumpToNav`,
  etc.) and add Overview tests. Leave deleting the old source files to ticket 12.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve:
content-first-noise-reduction, performance, form-factor-adaptation, accessibility,
cross-document-transitions, html. Search for any other UI pattern you build. Record what
you used in Comments (Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (Acceptance 18).
- The Overview top-row parts of Acceptance 1, and Acceptance 4, 5, 11 (all three states
  render) and 13 pass.
- An unknown path returns the 404 page under `npx wrangler dev` or the Worker test
  harness, if `not_found_handling` was added.
- `uv run pytest tests/test_website_templates.py` passes (it greps `data-manifest-url`).
- `make check` and `make test-browser` are green.

## Comments

- Modern Web Guidance Step 3 reviewed all six supplied guides against the Overview and 404.
  `content-first-noise-reduction` and `performance` informed the static headings,
  reserved space for the strip, stale notice, KPIs, graph and later sections, deferred
  Vite modules, and font preloads. The comparison uses one summary request on desktop.
  Critical CSS stays in the existing Vite stylesheets. The small shell needs neither a
  service worker nor below-fold containment.
- `form-factor-adaptation` was checked against the two-column phone KPIs, four-slot
  window, shared touch targets and heading wrap. The viewport breakpoint follows the
  spec's page-wide phone layout. Additional `responsive-design` guidance was unavailable
  offline.
- `accessibility` and `html` were checked against the shared skip link and navigation,
  single h1, native Reload button, polite error announcement, and keyboard-operable
  SVG with its summary table. The shared search keeps `role="search"` as specified.
  Acceptance 12 uses Playwright assertions in place of axe-core.
- `cross-document-transitions` uses the shared, motion-gated header transition. Ordinary
  links preserve navigation where the browser lacks transition support.
- Compared the top row and shell against SysHome and SysPhoneHome and design.md §3.1
  and §4. The spec uses wider gutters and adds phone navigation. Watching, activity and
  departments have reserved space for tickets 10 and 17. The comparison line uses
  fixture data, and event markers depend on ticket 03. Chromium and loopback bindings
  were sandbox-blocked, leaving visual sign-off, layout-shift measurement and the
  Worker 404 response unverified.
- Review round 1 compared the lead's 1280px and 390px live captures with the artboards.
  The phone KPIs use the shared ink rule. The stale notice uses the existing section
  gap and adds height only when the text needs it. The Fall 2025 fixture reset its
  enrollment every 11 samples, so the fixture now uses increasing observations.
  The graph keeps actual enrollment decreases and the capacity-scaled comparison.
  The Step 3 recheck covered responsive spacing and the graph's batched SVG label
  measurements, including a remeasure after font loading. The accessible name,
  keyboard readout and data table are carried over from ticket 05.
- Review round 2 used the lead's updated live 1280px capture. The now annotations
  share a right-aligned anchor left of the last-column now line when the right side
  is too narrow. Labels use clear spans between slot rules, and deadline labels
  leave clearance from the now line and neighboring ticks. The Step 3 recheck
  covered the existing SVG accessibility and batched font measurements. Unit tests
  cover side choice and label placement. The browser fixture checks actual text
  bounds against other labels and vertical rules.

- 2026-12-07: resolved in kvxvwqzx (lead verified make check, test-browser, design-shots overview, 404 via wrangler dev).
