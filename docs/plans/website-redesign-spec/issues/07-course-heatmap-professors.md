# 07: Course page: heatmap, answer panel, Professors table, year picker

Status: resolved
Blocked by: 16 (same page file; the page and graph must exist)
Size: subtle
Touches: `frontend/src/components/heatmap.ts` (new), `frontend/src/model/heatmap.mjs` (new), `frontend/src/pages/course.ts`, `frontend/src/ui/pages/course.css`, `frontend/test/heatmap.test.mjs` (new), `frontend/test/browser-smoke.spec.mjs`; hot: browser-smoke
Milestone: A

## Work

Spec §7.1, design.md §3.2 items 5–6 and §4 (phone heatmap).

- `model/heatmap.mjs`: seats left per section at each slot start for the current term
  and the previous term, the `With seats` counts row, the `Removed before P1: …` grouping
  lines, the inset marks (new professor, seats added, seats cut) from classified events,
  and the answer panel values (`{n} of {total}`, `sections open, {seats} seats`, or `—`
  and `slot not open yet`).
- The column picker is a `.seg` variant with `aria-pressed`, keyboard operable
  (Tab/Enter; ←/→ within the group). The default column is Your slot, else the open slot,
  else the last one. Picking a year in the panel or the KPI updates both.
- A hover or focus on a marked cell shows its event text from `eventText.mjs` in the
  panel (`Hover a marked cell for the event.` placeholder).
- Professors table (current-term professors; "Full by" from the previous same-season
  term; `never`, or `new` for a professor with no section then). Its caption names the
  compared term and follows the term switch. Hidden with no previous term.
- A course new this term while a previous term exists: the heatmap's previous-term
  block reads `Not offered in {prev}`.
- Phone: simplified heatmap with no picker and no professor column, per design.md §4.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve: toolbar (column picker), interactions-in-complex-layouts, responsive-table, sortable-table, accessibility. Search for any other UI pattern you build. Record what you used in Comments (spec Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (spec Acceptance 18).
- `node --test frontend/test/heatmap.test.mjs` passes on a fixture shaped like the
  SysCourse sample (12 live and 5 removed Spring sections; Fall rows), including the
  `−240 seats` grouping line.
- The heatmap and Professors parts of spec Acceptance 1 and 11 (picker, year persists)
  pass.
- `make check` and `make test-browser` are green.

## Comments

- 2026-12-08 (lead): also fix in this ticket, carried from 16 review: (1) stepGraph.ts last-column label collisions on the short course graph — "Fall 2025" overlaps "Close" (live) and "Capacity 20" (ended); see run/shots/16/*-1280-light.png; extend the graphScale.mjs label placement 09 added and add a browser check that no label box intersects another on the course graph; (2) course.ts renderCourseGraph: when the selected type is missing in the previous term, hide the grey comparison line rather than comparing a different type; (3) renderAllChanges: skip a group heading whose entries all render null. stepGraph.ts and graphScale.mjs (+test) are allowed for this.
- Modern Web Guidance Step 3 used the offline `toolbar`,
  `interactions-in-complex-layouts`, `responsive-table`, `sortable-table`, and
  `accessibility` guides. Checked native buttons, one pressed column,
  `focusgroup` with a feature-detected roving focus fallback, focus outlines,
  labels, table captions and scoped headers, keyboard scrolling, and marked cell
  events on pointer and keyboard focus. A slot choice updates the highlight and
  answer in place and announces the result through `#status`. The graph keeps
  the shared SVG name and data table and uses its measured labels for placement.
- The spec calls for a compact matrix on phones and a fixed professor order, so
  stacked cards and sortable headers were unnecessary. The desktop tables scroll
  horizontally with sticky row headers and keep the full height of their rows.
  The phone treatment uses the page's 600px breakpoint. The small tables and
  local updates did not warrant containment, toolbar overflow menus, or
  popovers. The separate `color` and `complex-shapes` guides were unavailable
  offline. Theme tokens and the existing graph geometry supplied those patterns.
- Compared the markup and layout against SysCourse at 1280px and SysPhoneCourse
  at 390px. The implementation includes every configured slot, updates the
  comparison relative to the selected term, and retains All changes. Unmatched
  slots show “No matching slot.” Professor links open the selected term's Courses
  filter. The published histories contain enrollment runs for surviving sections,
  which limits prior professor Full by calculations to those reconstructed runs.
  The browser smoke server could not bind in the sandbox, and Chromium could not
  register its Mach port, so side-by-side captures and browser assertions remain
  unverified here.
- Lead review identified overlapping font boxes for the fixed SVG axis text.
  The bundled font's full box is 15.6px at 12px. At the design's 13px baseline
  spacing, the reported pairs still have at least 3.9px of glyph clearance.
  The Course smoke test checks every callout against every other visible
  graph label with the full SVG boxes. It also asserts the cited callouts exist.
- The desktop breakpoint hides the phone legend visually and from assistive
  technology. Course smoke checks the answer-panel legends on desktop, the
  marks-only legend on phone, and the merged `Lec`/`Rec` seat-strip labels.
- Course smoke checks callouts against the rendered series segments as well as
  other text. Label placement can relax full-height guide rules while preserving
  series obstacles. If the anchor has no clear vertical position, the label
  can move horizontally within the plot. The phone header uses the shared
  visually hidden class so the blank corner still names the section codes for
  assistive technology.
- Sections and the heatmap share classified and raw removal events. A heatmap
  removal group omits the seat total when a raw event supplies only the date
  and section. A prior summary entry with no department detail displays
  “Not offered in {prev}.”

- 2026-12-08: resolved in oklwrxnwoxsz (3 rounds: browser-check scope, desktop legend, label vs series-stroke placement + reviewer notes). Shots: run/shots/07.
