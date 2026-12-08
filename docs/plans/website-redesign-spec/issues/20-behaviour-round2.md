# 20: Behaviour changes from the owner's review

Status: ready-for-agent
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
