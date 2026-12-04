# 09: Overview page: top row, states, 404

Status: ready-for-agent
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
