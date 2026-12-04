# 16: Course page: graph, previous term, event markers, All changes

Status: ready-for-agent
Blocked by: 06 (the page), 05 (graph component), 03 (`changes`), 15 (wording)
Size: subtle
Touches: `frontend/src/pages/course.ts`, `frontend/src/ui/pages/course.css`, `frontend/src/model/courseSeries.mjs` (new), `frontend/src/model/unavailable.mjs` (new, moved from `chartMapping.mjs:452`), `frontend/test/courseSeries.test.mjs` (new), `frontend/test/browser-smoke.spec.mjs`; hot: browser-smoke
Milestone: A

## Work

Spec §6 and §7.1, design.md §2.16 and §3.2.

- **Series**: build taken and capacity series from the department blob's section runs
  for the selected type, in `model/courseSeries.mjs`. A type `.seg` appears when the
  course has more than one type; the default is the limiting type.
- **Bands**: move `buildRegistrationUnavailableIntervals` from `chartMapping.mjs:452`
  into `model/unavailable.mjs` (it is already pure). Don't edit `chartMapping.mjs`
  itself beyond re-exporting from the new module if the old modal still needs it;
  ticket 12 deletes the old file.
- **Previous term**: load the same-season previous term through
  `historicalComparison.mjs` and align it as §6 says (rescaled to current capacity,
  aligned by round and group when slot counts differ).
- **Markers**: event markers from `eventText.mjs`, merged under 8 px.
- **Legend** and the gap label (`{n} left` for the limiting type).
- **All changes**: `<details id="changes">`, collapsed, grouped by day (by slot for
  ended terms), newest first, with an `id="changes-{section}"` anchor on each
  section's first entry so the table's `+N more` links land there.
- States: no previous term (no grey line and no legend item), all sections removed (the
  graph ends at the removal marker), `before` (capacity only and `No seats taken yet`).
  Phone shows no graph.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve: accordion
(All changes), interactions-in-complex-layouts, accessibility, motion. Search for any
other UI pattern you build. Record what you used in Comments (Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (Acceptance 18).
- `node --test frontend/test/courseSeries.test.mjs` covers the limiting-type default,
  the type switch and the unavailable intervals.
- The Course graph and All changes parts of Acceptance 1, and Acceptance 11's scrub
  readout (hover and ←/→), pass. A `+N more` link opens All changes at that section.
- `make check` and `make test-browser` are green.

## Comments
