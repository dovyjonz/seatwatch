# Review frames and reproduction

12 Dec 2026. Local inputs under `~/Code/seatwatch/.scratch/round3/design-consolidation/`.
The handoff and original screenshots stay there (the owner's captures include browser chrome).
These are defect references. The approved inventory will supply the target frames.

| Frame | Source | What to compare |
| --- | --- | --- |
| A | owner-shots/1-course-ant140.png | 150 seats, zero taken. Border crosses Likely open. Slot competes with verdict. Graph tops out at 2 with no red line. Check the first three labels together. |
| B | owner-shots/2-course-phys162.png | Two lines, code midway down title, Risky background too short. |
| C | owner-shots/3-course-phys370-blank.png | Three placeholders, newest term first. Compare shell, success and asset failure. |
| D | owner-shots/4-courses.png | Count filter with no options for profile, redundant permission text, sparse table, three outlined cells. |
| E | owner-shots/5-overview.png | Compare space below Watching and Slots so far rules and theme/nav underline offsets. |
| F | lead-shots/overview-390-light.png | Four milestones, date absent and doubled rule. Check continuity after Watching and discoverability of later slots. |
| G | lead-shots/overview-768-light.png | Detached search, wrapped weekday, profile on own line, tiny graph headings, repeated opening message. |
| H | lead-shots/overview-1440-dark.png | White outlines, empty space and yellow surface against light type. |

Owner frames are described as desktop 1440 in the handoff. Use CSS viewport sizes for
new comparisons, not pixel coordinates in browser screenshots. Spring 2027, Y3 Computer
Science, before opening. The clock shows the snapshot (Mon 30 Nov 12:48), while
countdowns use browser time. Do not backdate the browser to match that clock.
Both slotStrip and registerPanel already call `formatCountdown`. A different target
time explains different durations. Check the same instant and target in tests.

## What was checked

- At 1650eddb, `templates/course.html.jinja` puts the route term first.
  `pages/course.ts:608–618` takes the first button as route identity then moves it.
  In the R25 worktree's existing local build, Chromium at 1440 with requests fulfilled
  from disk on a secure origin rendered PHYS 370 with one sections table, zero visible
  skeletons, Spring 2026 then Spring 2027. Blocking JS gave three visible skeletons,
  no visible course error and the reverse order after 3.5 seconds. An insecure
  non-loopback origin instead reached the existing error UI. Use localhost or HTTPS.
  The original cause is unknown. No evidence of a missing registrar course.
- `slotStrip.ts` builds all cells. `phoneMilestoneWindow` selects four. Verify
  access to hidden cells explicitly. `highlightProfileSlots` already distinguishes
  omitted course slot from explicit null. Preserve that distinction.
- `pages/courses.ts:470–511` offers Other program… even for an unmatched profile.
  R32 allows a temporary browsing scope. A missing table is data-dependent.
- `pages/course.ts:491–505` passes an empty taken series before opening.
  `stepGraph.ts` samples through now. Exercise a single snapshot, timestamps later
  than the display clock, and repeated zeros separately before attributing a cause.
- [Can I Use, CSS text box](https://caniuse.com/css-text-box-trim) lists default
  support from Chrome 133, Firefox 154 and iOS Safari 18.2. Modern Web Guidance
  (`precise-text-alignment`) still lists Firefox as unsupported. Follow its progressive
  enhancement advice. Neither table verifies an installed Telegram WebView.
  The R25 handoff reports EB Garamond ex 0.52 em vs measured x 0.405 em.
  Treat −0.113 em as a trial adjustment for that face only. Judge the rendered ink.

## Decision costs

| Choice | Recommended | Alternative and risk | Scope |
| --- | --- | --- | --- |
| E–G before opening | Next slot and Watching (M), verify transition | Keep capacity chart (S), more empty space | 3 |
| A, D–H personal cells | Visible You (S), allow for width | Inset bar with key (M), requires scanning back | 1–2 |
| Local inventory | Review first (M), extra checkpoint | Review at end (S), repeats page rework risk | All |
| Routing | Codex (S), standing owner rule in PROGRESS.md | Opus design pass (M), needs an explicit exception and handoff | 1 |
