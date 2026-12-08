# 19: Visual polish from the owner's review

Status: resolved
Blocked by: none
Size: pattern
Touches: `frontend/src/ui/*.css`, `frontend/src/components/*`, `frontend/src/pages/*`, `frontend/src/model/format*.mjs`, `frontend/test/*` (not the files ticket 18 owns; no Python)
Milestone: Round 2

## Work

Owner review, 2026-12-08, with screenshots (dark mode, desktop). Fix on every page
(Overview, Courses, Course, Watching, 404, Mini App), light and dark, 390 and 1440 wide:

1. **Vertical alignment.** Page and section titles and the buttons or segmented
   controls beside them are not centred on one line (e.g. "All courses" vs the
   SPRING 2027 / FALL 2026 seg; the Course header). Align title rows on a shared
   centre line everywhere; badges (OPEN, FEW LEFT) are centred on the title's
   x-height/cap height, and their own text is centred in the box.
2. **Course header** (owner: "not good"): code, name, status badge on the title line;
   the term seg and Watch button on one row, aligned with the title row on desktop,
   not wrapped below it at the right edge with a gap. On phone they stack cleanly.
3. **Watching empty state** is plain text plus a bare "Courses" link: style it like the
   other empty states in the site (caption style, link styled as the site's links/
   buttons).
4. **Slot strip spacing**: some cells put the label/date/time almost on the divider.
   Give every cell the same inner padding from its left border.
5. **Short section types everywhere**: Lec, Rec, Lab (never Lecture/Recitation) in the
   graph type switch, KPI captions, heatmap and tables.
6. **Graph hover shift**: hovering a graph moves the page up slightly. The readout must
   not change layout (reserve its space or overlay it).
7. **Empty heatmap cells** show white outlines over nothing (selected column, empty
   rows like "Spring 2027, so far" with no data). Draw no outline on empty cells.
8. **Late-added sections**: a blank row with only a blue mark on the last column.
   Cells before the section existed show a muted dash with an accessible label
   "not offered yet" (works with ticket 18's `null`; until then treat missing values
   the same way).
9. **Centre dots**: the owner says do not overuse `·`. Keep at most one per line and
   only between unlike items; replace the rest with spacing, separate lines or commas.
10. **Semester order**: everywhere terms are listed (segs, term menus, previous-term
    lists) use chronological order: Fall x, Spring x+1, Summer x+1 (oldest first).

Done when: Playwright asserts 1 (bounding-box centres within 2 px for title rows and
badges on each page), 6 (no layout shift on hover), 7, 8 and 10; `make check`,
`make test-browser`; design-shots for overview, courses and course reviewed by the lead.

## Comments

- Modern Web Guidance `css-layout` and `precise-text-alignment` informed centered flex rows, shrinking long course titles beside the desktop actions, and cap-height trimming on headings and badge labels. The graph readout uses the legend's reserved space. Browsers without `text-box` retain centered line boxes and their native font leading.
- An opened, matching heatmap slot with a missing section value shows “not offered yet.” Future and unmatched slots stay blank. A late addition can still have an event mark in a cell with no seat reading.
- Compared the nine owner screenshots with the Overview, Courses and Course artboards and phone variations. Chromium launch and local server checks require the lead's environment, so fixture captures and visual sign-off are pending.
- 2026-12-08: resolved in kspsqlns. Reviewer note: some components still strip ' · ' at render time with replaceAll (chips.ts:21, heatmap.ts:195, course.ts:423); ticket 20 removes the dots at source in eventText.mjs.
