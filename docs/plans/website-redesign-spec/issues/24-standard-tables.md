# 24: One table component, header-only sorting, section type order, Departments as a table

Status: ready-for-agent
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
