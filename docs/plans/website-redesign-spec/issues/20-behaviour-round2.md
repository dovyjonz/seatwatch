# 20: Behaviour changes from the owner's review

Status: resolved
Blocked by: 18, 19
Size: pattern
Touches: `frontend/src/**`, `frontend/test/**`, `src/seatwatch/subscriptions/` Mini App list ordering only
Milestone: Round 2

## Work

Owner decisions, 2026-12-08:

1. **Your slot lives in the slot strip.** Remove "Pick your slot" and "Pick your year"
   from the Course page. Add one control in the slot strip on every page: "Your slot:
   P2 Y2", changeable there, saved in localStorage as today. The Course heatmap
   highlight and the answer panel follow it. Shape it so a later inferred slot (from
   year and major, via course priorities) fills the value and the control stays as the
   override. No slot chosen: nothing highlighted, answer panel shows the current or
   next slot. Ended terms: no highlight, no answer panel.
2. **Drop and Close cells** in the strip, from ticket 18's slot model, styled like the
   other milestones.
3. **Past slots greyed** in the strip; the current or next slot emphasised.
4. **All changes**: render ticket 18's net churn rows ("3L reopened 5 seats" in that
   slot's group). Times: `+N min` within the first hour of a slot, otherwise day and
   clock time (`Tue 29 Dec 14:05`). Update `eventText.mjs` and its catalogue test.
5. **Slots so far**: a `null` First 5 min shows a dash, not 0 or an empty bar.
6. **Departments**: heading "Departments, % of seats taken"; caption "today since
   08:00" while live, "at close" when ended; the section is hidden before
   registration opens.
7. **Every column in every table is sortable** (Courses, Course sections and
   Professors, heatmap rows by section/professor, Slots so far, Section changes,
   Departments, Watching), with `aria-sort` and keyboard access, using the existing
   sortable-column pattern.
8. **Mini App**: the watch list uses the same order as the web store; the Telegram
   BackButton is hidden when there is no in-app history (opened straight on a Course).

Done when: Playwright covers 1, 3, 4, 5, 6 and 7 (a sort click on every column header);
`eventText.test.mjs` updated; `make check`, `make test-browser`.

## Comments

- Modern Web Guidance was loaded. The offline cache lacked the package
  (`ENOTCACHED`). The implementation uses the repo's sortable-header buttons,
  invoker commands, click fallback and status announcements, with a native select
  for the slot override.
- Compared against the Overview, Courses and Course artboards, including the phone
  Course. The slot picker and deadline cells share the strip, Departments keep
  their tiles under sortable headers, and the phone Course exposes section sorts
  and the live slot answer. The owner screenshots were absent from this worktree.
- Browser and live visual verification are pending. The sandbox blocks loopback
  binding for `make test-browser` and Chromium startup for `make design-shots`.

### Review round 1

- Restored the department tile markup and moved sorting into a toolbar. The
  Since 08:00 sort uses the published day-start baseline when it covers 08:00.
- Moved Drop and Close labels above the graph's slot headings. The chart
  retains the deadline lines.
- Mini App destinations record their BackButton state on arrival using a
  one-use navigation marker. The browser fixture suppresses the referrer and
  checks direct launch, in-app navigation, reload, and Back.

### Review round 2

- Each department tile gives its desktop trend and phone bar one width-constrained
  area. The existing tile bounds assertion stays in place.
- Deadline label positioning uses measured text bounds and reserves space above
  the slot headings. A deadline line remains visible if its label cannot fit.
- The Telegram fixture applies `referrerpolicy="no-referrer"` to the actual
  course link and checks BackButton both on arrival and after reload.

### Owner follow-up, 2026-12-08

- Drop and Close share the graph axis with registration slots. Each has an
  equal-width column, the standard divider, and the same title and time rows.
  Comparison graphs match deadlines by name and leave unmatched columns empty.
- The strip highlights the current milestone and greys out prior milestones.
  Registration-only slot indexes still drive the heatmap, recap, and graph scrub
  context. The Open now band applies to the latest registration slot.

### Review round 4

- The Course trace shows a hover at the correct five-minute position before the
  graph finished its first draw after switching section types.
- The graph draws on mount and keeps pointer scrubbing active through redraws.
  The browser test derives the hover coordinates from the rendered axis and
  checks the same time and seat counts.

- 2026-12-08: resolved in change vsuxytom (feat(frontend): your slot in the strip…) (lead fixed one test locator and the Watching empty-state gap; make check and make test-browser 45/45 on the main checkout). Second ticket-review skipped at the owner's go-ahead; owner feedback on this build goes into round 3 (.scratch/website-redesign/round3-handover.md).
