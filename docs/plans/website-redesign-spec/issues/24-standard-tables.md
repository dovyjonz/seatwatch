# 24: One table component, header-only sorting, section type order, Departments as a table

Status: resolved
Blocked by: 23 (the tables it restyles lose and gain columns there)
Size: pattern
Touches: `frontend/src/components/table.ts`, `frontend/src/ui/components.css`, `frontend/src/model/sectionTypes.mjs`, `components/deptTiles.ts` (replaced), `components/slotRecap.ts`, `components/heatmap.ts` (styling only), `components/watching.ts`, `pages/course.ts`, `pages/courses.ts`, `pages/overview.ts`, `frontend/test/`. Hot: `components.css`, `browser-smoke.spec.mjs`.
Milestone: R3-A

## Work

Handover items 7, 8, 10, 11, Q6, Q8.

1. **One table component and CSS** for Courses, Course sections, Professors, heatmap,
   Slots so far, Section changes, Departments and Watching: the same header style (the
   current Courses header), row height, numeric columns right-aligned with tabular
   figures, one sort indicator, and one wrapping rule: names and chips never wrap
   mid-item; long professor lists truncate with an ellipsis and the full text in `title`
   (fixes the 2–3 line professor cells in shot 2). Watching stops borrowing
   `id=courses-table` / `page--courses` (spec Comments, 2026-12-08 known issue).
2. **Header-only sorting**: remove the segmented sort controls (Sections: Seats left /
   Section / Professor; ticket 20's Departments sort toolbar). Every sortable column sorts
   by clicking its header, as spec §2's sortable-table guidance says.
3. **Section order**: wherever sections are listed (Course sections, heatmap rows,
   Watching), the default order is type, then number: lectures, then seminars/recitations,
   then labs, then everything else; within a type by section number (1L, 2L, … 1S …). Put
   the type rank in `sectionTypes.mjs` next to the short labels, using the type codes in the
   data (L, S, R, LB, PLB, CHLB, CLB, B, INT, …; `availability.SECTION_TYPE_NAMES`).
4. **Departments become a table** (Q8): Department, fill bar, trend sparkline, Sections
   full, gain column (as Courses), with "All" as the first ordinary row and the same phone
   reflow as Courses. The selected row uses the on-highlight tokens from ticket 25 (until
   then, the current highlight).
5. **Course titles on Courses stay muted** (Q6, design `.ttl`); ticket 25 checks the
   contrast.

## Done when

- `node --test` for the type order (1L, 2L, 1S, 1LB, 1INT in that order; `PLB` ranks as a
  lab).
- Playwright: every table listed in 1 has the shared table class; no segmented sort
  control remains on Course or Overview; clicking each sortable header sorts and announces
  in `#status`; at 1440 px no professor cell is taller than one row.
- `make check`, `make test-browser`; design-shots for overview, courses and course in
  Comments.

## Comments

2026-12-11

- `node --test frontend/test/sectionTypes.test.mjs` passed. Covers type then number,
  including PLB, CHLB, CLB and B with labs.
- `make test-browser` passed all 47 tests. All eight tables use `.t`, every sortable
  header updates `aria-sort` and announces through `#status`, and Course and Overview
  have no segmented sort controls. Phone tests exercise the header buttons and check
  heatmap column alignment. Professor names stay on one line at 1440 px.
- `make check` passed with 698 Python tests, 16 skips and 153 frontend unit tests.
  The checks used local loopback permissions.
- Fixture design shots are in `output/design-shots/{overview,courses,course}/` as
  `{before,live,ended}-{1440,390}-{light,dark}.png`. Overview includes sample watches.
- Departments keeps All first during sorting and uses the current highlight. Gain is
  measured from the open slot in live registration. Ended terms show fill, trend and
  sections full.
- Modern Web Guidance's sortable-table, responsive-table and dynamic-sort patterns
  guided the captioned region, invoker buttons, click fallback and in-place row
  sorting. Phone layouts retain the headers for sorting as required by the ticket.
  Courses also updates its visible page when the sorted results cross the page limit.

2026-12-11, owner review of the screenshots (changes made while landing)

- Heatmap slot headers are on one line on desktop; they stack only at phone width.
- Departments gained a Seats left column and a longer fill bar. Its slot header is one line.
- Copy for bot is a quiet text action, and every section heading has the same height.
- Section changes sits under Watching, beside Slots so far, so a short watch list leaves
  less empty space. The gap between sections is 24 px at every width from 600 px
  (was 32 px from 1024 px).
- Phone: removed the stray cell borders and the extra row height in the reflowed tables.
- Second owner pass: the slot picker is underlined text with no box. On phones the table
  headers stay on one line and scroll sideways, Departments rows are one line each, and
  removing a watch is a plain × with the same tap area.
- Third owner pass, on real data at 390, 768 and 1440 px for Overview, Courses and Course:
  Watch is a text action; phone headers list only the columns a phone shows, so the phone
  heatmap has no Professor header; heatmap totals and the All row's counts no longer collide or clip;
  from 600 to 1023 px the clock has its own row, so slot times no longer break mid-number.
- Owner, graph: the previous term is named only in the legend beside the heading (Overview now has the same legend as Course), not inside the plot.
