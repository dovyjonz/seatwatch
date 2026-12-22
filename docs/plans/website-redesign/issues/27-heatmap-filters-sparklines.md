# 27: One-term heatmap with column pick, change-kind filter, per-slot sparklines with ticks

Status: resolved
Blocked by: 23, 24
Size: subtle
Touches: `components/heatmap.ts`, `model/heatmap.mjs`, `components/sparkline.ts`, `components/stepGraph.ts` (annotation filtering only), `model/eventText.mjs` (filter hook), `components/chips.ts`, `pages/course.ts`, `pages/overview.ts`, a new `model/changeFilter.mjs`, `frontend/test/`. Hot: `browser-smoke.spec.mjs`.
Milestone: R3-B

## Work

Handover items 9, 12, 15, 16, 17, 18, 19 and Q3, Q4, Q5, Q7.

1. **Heatmap shows one term** (Q7): the current term by default, with a term `.seg`
   beside the heading (same control as the graph's type switch) to view the previous term.
   No row pairing across terms. Rows default to type-then-number order (ticket 24); header
   sorts apply to the one visible table. Under the table, one summary row for the other
   term ("Fall 2025: 3 of 3 sections had seats at this slot"). The selected column maps to
   the other term by slot label (round + group, e.g. `P1 Y2`), Drop and Close by kind; with
   no match the row reads `Fall 2025: no matching slot`.
2. **Column pick** (Q3): clicking a slot column header (Drop and Close included) selects
   that column for the highlight and the answer panel only. It never writes the saved slot
   (today `seatwatch.slot`; ticket 29 replaces it with the profile). Default: today's
   `defaultHeatmapColumn` (`heatmap.mjs:15`, the saved slot), else the open slot, else the
   last; 29 switches the default to the per-course slot. Keyboard:
   headers are buttons with `aria-pressed`.
3. **Professor carry-over** (17): no heatmap linking. Ticket 26's Professors table already
   compares at professor level; nothing more here.
4. **Change filter** (Q4): one site-wide "Show" filter, `model/changeFilter.mjs`, saved
   in localStorage `seatwatch.changeKinds`: a chip per change kind with its count on the
   current page (seats added, seats cut, section added, section removed, filled, new
   professor, professor assigned). "Professor assigned" (TBA replaced by a name) is off by
   default; the rest on. It filters heatmap marks, chips, All changes and graph
   annotations on Course, and Section changes on Overview. It sits above All changes on
   Course and above Section changes on Overview, styled as the existing tag chips.
5. **Sparklines** (Q5, 18, 19): render ticket 23's per-slot points; drop the "since 08:00"
   captions. Faint ticks at slot and milestone boundaries on row and department sparklines
   when each point gets ≥ 6 px (else no ticks), matching the big graph's hairlines.

## Done when

- `node --test`: changeFilter defaults, persistence and per-kind counts; heatmap model for
  one term and the other-term summary row.
- Playwright on the fixture site: CSCI 115-like fixture course shows no "Assigned" chips by
  default and shows them after toggling; the toggle survives navigating to another course;
  clicking a heatmap column header moves the highlight and answer panel and leaves
  `seatwatch.slot` unchanged; the term `.seg` swaps the table; no sparkline caption
  says "since 08:00".
- `make check`, `make test-browser`.

## Comments

- 2026-12-11: built. One-term heatmap with a term switch and an other-term line, column pick by
  button, change filter on Course and Overview, sparkline ticks. The two-term pairing is gone.
  Picking a column, switching term or changing the filter keeps the sort, column and focus.
  `make check` and `make test-browser` (50 tests) pass. Checked with real data (PHIL 210,
  CSCI 115, Overview) at 390, 768 and 1440 px; CSCI 115 also in dark at 390 px.
- 2026-12-11: choices that differ from or add to the text above:
  - The filter shows only the kinds that occur on the page; a row of zero counts was noise.
    Hidden kinds are struck through.
  - Before the first slot opens, the default column is the first slot, not the last: Close has
    no data in either term then. Ticket 29 replaces this default anyway.
  - "Removed" rows and the heatmap's removal line always stay. They are facts about the list,
    not marks.
  - Changing the strip's "Your slot" still moves the heatmap column, until ticket 29.
