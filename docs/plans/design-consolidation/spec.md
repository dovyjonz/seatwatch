# Design consolidation

Status: ready-for-agent. Start with slice 1 after this plan merges. Owner review precedes migration.

Source: 12 Dec owner review, [frames A–H and reproduction](evidence/review.md), [R25](../website-redesign-spec/issues/25-consistency-audit.md).

Checked: main 1650eddb (#134). R25 is unmerged. Its local build supplied the defect examples.

## Goal and boundaries

A student should be able to find their next registration time, scan watched courses
and understand a course verdict without relearning controls between pages. Before
registration the timetable leads. During registration seat movement leads. After
close keep the historical comparison.

This plan finishes R25 across Overview (including Watching), Courses, Course, the
shared 404 header and the same pages inside Telegram. It replaces the standalone
audit in the build order. Preserve the R25 contrast, grouping, heatmap and test
requirements below. Resolve R25 with slice 4. Do not run its old brief separately.

Start each slice from merged main. The clean lead checkout ending in
`048f1cb1-388ad298c070c1c9` is at 4d8d03aa. The R25 reference diff is in
`~/.t3/worktrees/seatwatch/t3-f8bee3a4-0694e4f214bd8bdd` against that same tree.
Read it for contrast tokens, tests and measurement helpers. Leave both checkouts
alone. No dependency on a scratch commit, blanket import or deployment.

## Decisions

| # | Decision | Basis |
| --- | --- | --- |
| 1 | Lead with the next matching time and Watching before opening. | **Owner, 12 Dec 2026** |
| 2 | Put “You” inside each matching milestone. | **Owner, 12 Dec 2026** |
| 3 | Approve a local inventory before migrating pages. | **Owner, 12 Dec 2026** |
| 4 | Keep design and implementation with Codex under the run's existing limits. | **Owner, 12 Dec 2026** |
| 5 | Keep compact rows, small tags, one-line section heads where space permits and light controls. Only the Course forecast gets large verdict type. | **Owner, 11–12 Dec 2026** |
| 6 | Keep existing slot eligibility and temporary handbook browsing. Simplify how both read. | *Assumed*. A cohort match cannot promise access to a course. |
| 7 | Use the inventory targets below as the first proposal, including dark yellow. | *Assumed*. Owner evaluates both themes at the first checkpoint. |
| 8 | Use a bounded shell failure state and stable order from first paint. | *Assumed*. Frame C reproduced with blocked scripts. |
| 9 | Use a separate “Other program…” button only when a saved profile has no matching tags and other tables exist. | *Assumed*. The current action lives inside the select that disappears. |
| 10 | Use middle dots sparingly. | **Owner, 12 Dec 2026**. Prefer natural phrasing and visual grouping. |
| 11 | Give each fact one place. Keep the only middle dot in the reviewed controls between year and program in the compact profile link. | *Assumed*. That pair identifies one profile. A schedule or explanation reads better as a sentence. |
| 12 | Distinguish cohort times, course priority and section forecasts. Distinguish missing observations from measured zero. | *Assumed*. Each answers a different question and has its own evidence. |
| 13 | Show one countdown in the Overview strip before opening, for the next year match when available. | *Assumed*. The highlighted first milestone and the reader’s next time can differ. |

## Ordered slices and acceptance

One branch and PR per slice, in order. Each leaves the site usable. The numbers
below are the acceptance checklist. Update status and record the checked revision
and evidence in Comments with each PR.

### 1. Local inventory and shared styles

1.1. Add a local `make design-inventory` target following
`frontend/scripts/design-shots.mjs` and the generated smoke fixtures. Render real
Jinja fragments and shipped components with fixture data, shared CSS and local fonts.
Use a test-only entry if needed. Output under ignored `output/design-inventory/`.
No standalone copies of production markup or CSS. Verify the production manifest,
`frontend/public` and Worker routes contain no inventory entry or fixture.
Scope proposed rules and palette overrides to a temporary inventory root
attribute in the shared stylesheets. Assert ordinary fixture pages lack the
attribute and still pass their smoke tests. Promote each approved rule to its
shared selector as its consumers migrate. Remove the last scope in slice 4.

1.2. Show light and dark at 390, 768 and 1440 CSS px. Group by job. Include short
and wrapped titles, captions, every tag tone and verdict, section heads with text,
tables and empty bodies, horizontal and stacked stats, strip states from 2.2 and
the registration states from 3.2. Include a combined header, timetable and first
section so spacing can be judged in context. Use real strings from A–H.
Review the whole sequence from Overview through a watched course at 390 and
1440. Keep “Y3 · Computer Science” as the single compact pairing. Use prose
or separate aligned fields for other labels, including accessible descriptions.
Do not substitute a chain of pipes, slashes or dashes. Check the longest program
and a two-line title with no stranded punctuation or truncated time.

| Job | Shared presentation and states |
| --- | --- |
| Overview / Courses and System / Light / Dark | Text, selected underline 2 px thick at 4 px offset, same distance from text. Keep links and mode buttons semantically distinct. |
| Term, level, section type and change filters | One segmented treatment with thin shared dividers and solid selected ink/paper inversion. Preserve single vs multiple selection. |
| Department, Counts as, My slot and profile fields | Native labeled selects, visible arrow, no enclosing box, explicit ink and paper. Keep the desktop department list where present. |
| Header and list search | Same thin rule, inset and focus treatment. Preserve distinct search behavior and keyboard results. |
| Watch / Watching | One unboxed text button everywhere. Reserve the longer width, use weight and pressed state, retain the course in its accessible name. |
| Inline links and disclosures | Sentence case, same solid underline. Keep disclosure triangle and open state. Plain timestamps stay plain. |
| Other actions | Apply the same unboxed action treatment to Reload, Save and Cancel. Keep the compact × removal action in Watching with its course-specific accessible name and watch count. |

Preserve System preference, pre-paint theme and local storage on the web.
Telegram follows its own color scheme on launch, resume and theme changes.
Keep the site switch hidden there. No change to watch import, sync, failure
or wrong-semester messages. These take precedence over ordinary empty states.

1.3. Show rest, hover on hover-capable pointers, pressed, selected, keyboard focus,
disabled and pending/error where applicable. Immediate feedback without moving text
or animating repeated actions. Preserve reduced motion, forced colors and zoom.
Use a visible 2 px focus ring, separate from the active underline, and existing
32 px control minimum (44 px on phones/coarse pointers). Tab through adjacent
controls and open/close the profile dialog with keyboard and touch. Restore focus
to the trigger. No clipped ring or overlapping hit areas.

1.4. Use EB Garamond for titles, Plex Sans for reading and Plex Sans Condensed for
codes and labels. Tabular figures for counts and times. Keep paper/ink
#ffffff/#151515 and #161615/#ebebe8. Trial highlights #ffd60a and #c4a642,
`--on-highlight` #151515 and a 25% ink track mixed over the highlight. Rename
`--accent-ink` to `--on-highlight` across all consumers and tests together in
slice 1, keeping its value unchanged. No alias. In
`tokens.test.mjs` check text including muted text on its actual background ≥4.5:1,
bar against highlight ≥3:1, both explicit and system themes. Preserve non-color cues.

**Stop after presenting the rendered inventory for owner approval.** Record changes
to the targets and approved frame references here before slice 2. Do not publish
a review route. The timetable is the visual anchor. Avoid extra cards and titles.

### 2. Shared shell, alignment and recovery

2.1. Apply the approved controls to the shared header, theme, search, profile and
strip. Keep the 1200 px content width and 600/1024 breakpoints. At 1440 keep the
header on one line. At 768 pair search and theme on the second line if needed,
align profile with clock above the cells. At 390 retain date, one divider and
the four-cell window. Provide “All slots” / “Fewer slots” when milestones are
hidden, revealing the remaining schedule in document order without page overflow.
Use the same disclosure at intermediate widths if weekday and time cannot fit.
Test F–G with long program names and a coarse pointer.

2.2. In `slotStrip.ts` keep year matches on Overview and Courses (Y3 P1, Y3 P2,
ALL P3 in D), just the resolved slot on Course, none for null or absent profile.
Show bold “You” inside the grid, including on the yellow current/next cell.
Reserve a consistent line for it when needed across the row. No outlines or changes
in cell height on selection. Keep `aria-current` independent, countdown, full count,
stale notice, deadline and ended states. A strong rule starts each new round
including P3, thin rules separate P3, Drop and Close. In browser tests change
profile and override, clear both and verify visible and accessible matches.
On Overview and Courses give each “You” marker the accessible description
“Matches your year”. On Course use “Your course slot”. Compare the same Y3
profile on D and A. A P1 year match must never override a P3 course result.

2.3. In `browser-smoke.spec.mjs` measure after fonts load at all three widths and
both themes. Exercise the inventory now and every migrated section in slices 3–4.

- Code and title share the first baseline within 1 CSS px, including B. Allow a
  long title to wrap naturally. Move actions to their own line before collision.
- Small same-line captions center on the title's actual lowercase x within 1 px.
  Measure baselines with a zero-height inline probe and ink with canvas font metrics.
  A caption on its own line must still end at the rule's right edge within 1 px.
- Center painted tags and verdicts within their own row within 1 px. For the
  inline OPEN badge compare the painted center to the x-height midpoint of
  the title line it sits beside, within 1 px. Keep it with the last title word
  on wrap. If the pair exceeds available width, center it in its own action row.
  Keep equal block padding of at least 4 px and all glyphs within the painted
  interior. Never trim a painted box. Test ascenders and descenders in A and B.
  Optional text-box enhancement only on bare text. Repeat with trim and its
  trim-specific correction disabled. Keep the fallback's own font alignment.
  Allow 2 px for optical centering, retain first-baseline and containment checks.
- One rule per head, including heatmap. Head owns 12 px to first content box,
  zero added body margin. Stat rows use 12 px block padding, counted once when
  first. Use existing section gap 16 px below 600 and 24 px above. Measure rule
  to first ink (including table labels) with font leading accounted for, ±2 px
  across comparable rows. Check Watching empty and populated and the panel
  heading. No stacked borders, orphan rules or negative margin corrections.

2.4. Render Course and Courses term segments oldest to newest in the shell and after initialization.
Identify route term by slug independent of button position. Exercise direct visit,
`?term=`, back, unavailable comparison and archived course. Preserve selected term,
manifest and latest-term semantics. In all three data shells show loading until
ready. Reuse “Couldn't load {semester} data. Reload the page to try again.” and
“Reload” on required data failure. Optional forecast, comparison or handbook
failure leaves available content usable.

2.5. Mark only Overview, Courses and Course as data shells in the generated HTML.
The 404 can inherit semester metadata. Exclude it explicitly. Use a static block
in the existing hashed head script, independent of theme early returns, and verify
the generated CSP in `website/config.py`. Listen for entry script errors before
the module loads. Show the same error immediately on entry failure and within
15 seconds of shell startup for a stalled entry or import. The first terminal
state wins. Each page signals ready on primary render or handled failure, cancels
the timer and suppresses duplicate announcements. On timeout hide loading UI,
announce once and keep Reload available even if a late response arrives.

With scripts disabled show “Enable JavaScript and reload to see enrollment data.”
in `<noscript>`. Keep loading placeholders hidden until the head script marks
JavaScript available using a root class and shared CSS. Keep navigation usable.
In Chromium test blocked entry, stalled import, failed manifest, delayed success
before timeout, late response after timeout, clean reload, disabled scripts and
an unaffected 404 past the deadline.

### 3. Overview, Watching and Courses

3.1. Drive layout from `getSlotState` in `overview.ts`. In `semester.html.jinja`
start with a neutral placeholder and keep `#overview-top` hidden until live or
ended. Place required-load errors outside the hidden region. Test first paint
with a delayed manifest and a failed manifest. In `before`, put the next time
in the strip header, followed by the schedule and Watching. Use the first future
year match, for example “Y3 P1 opens Tue 22 Dec at 11:00”. Without a match use
the first opening, “Registration opens Tue 22 Dec at 09:00”. Use “P3 opens to
all years” for an ALL group. With no future slot omit the time and countdown.
Use existing Almaty formatters. Give the time emphasis and the countdown a
quieter adjacent field that can wrap as a unit. Omit the global countdown from
the cells on this view so two timers never compete. Retain the highlighted
first milestone. Label the snapshot “Data as of {date and time}”. Change and
clear the profile without reloading and check the header, markers and Watching
update together. Verify the countdown targets 11:00 for Y3 and 09:00 on reset
in the Spring fixture, even when the first watched course opens in P3.
No empty graph, So far, recap, department
bars or duplicate change message. Empty Watching reads “Watch a course to see its
forecast here.” with “Browse courses” when a profile, priorities and a forecast
reference are present. Otherwise use “Watch a course to follow seat changes here.”
Do not fetch the course index or forecast for an empty list. Populated rows keep watches, forecasts when available
and browser vs Telegram storage copy. At first open on reload restore live panels,
including legitimate zeros. Preserve phone visibility rules for live and ended.
Test before/open/ended, stale data and ended with no watches (no vacant column).

3.2. Use one state mapping for `registerPanel.ts`, table and phone equivalents.
Preserve sorting/filter values independently of display copy. Check each row
with and without a forecast and after changing profile.

| State | Visible result |
| --- | --- |
| Round / override | Existing round, time and small verdict when available. Keep * and “Set by you” for all overrides. When no matching time exists, show the round alone without a countdown or marker. |
| Permission | One “Permission only” tag even without a forecast. No duplicate label. |
| Profile excluded (`notListed`) | Muted — with “Your program isn’t listed for this course.” |
| Course absent (`unknown`) | “Unknown” with “This course is missing from the priority list.” |
| No profile / priorities unavailable | Keep “Set your year and major” when supported. Omit unavailable personal filters and claims. |
| No handbook match | Hide empty Counts as. Show the separate button from decision 9 in its place. It opens the existing temporary scope picker. Cancel restores focus. Selecting a scope reveals Counts as and focuses it without changing the saved profile. Without a profile retain R32’s setup action when tables exist. Hide both controls when no tables exist. |
| Matching handbook | “Counts as” defaults to “Any”. Show temporary scope once beside the field as “Browsing {program} ({year})”, including when a tag is selected. Keep URL filters, reset and Back. Clear invalid tags on profile change. |

Make explanations available on touch and keyboard through an adjacent disclosure
or visible key and associate with each affected cell. No hover-only copy. Preserve
priority details and override access on Course.
Use “{round} opens {date} at {time}” for a future round and “{round} opened
{date} at {time}” for a past one. Give overrides a separate “Set by you” label.
In the tables the dash belongs only in the slot cell. On Course show the
explanation directly. Never translate an unmatched rule into a definitive denial.
Retain the forecast count, total and limiting type alongside the outcome in
Courses and Watching for the mixed-section check in 4.1. Keep sort order intact.

3.3. Before opening omit the empty Taken by slot header and all corresponding
cells in both `courses.ts` and `watching.ts`. Check header and cell alignment
after sorting and on return to live data, including Telegram. In Courses omit
redundant “with seats” totals and zero bars. Keep course counts, capacity and
useful seat numbers. Hide corresponding sort affordances. Normalize unavailable
trend and gain sorts to code in the URL and table. At 390 align Left with the numeric column and label stacked slot data
inline. No floating Your slot header. Check All vs ECON count, active department,
empty results and reset, full professor names on focus/tap, and a readable expansion
for type abbreviations using existing names. Keep codes legible in primary ink.

### 4. Course, graphs and final comparison

4.1. Apply 2.3 and 3.2 to `course.ts` and `registerPanel.ts`. One prominent
verdict, secondary opening sentence and countdown, then reasons in reading order.
Keep the capacity constraint next to the number, e.g. “of 150 tutorial seats”.
Use the existing type name. Give the fill estimate once, e.g. “Usually fills
by P2, before your slot.” Only state that ordering when the model supports it.
Use “Often full by your slot” for a tie. Avoid repeating the same explanation
in reasons. Keep source date, explanation, priority tiers and override reachable. Retain section counts
and seats left, omit zero Taken before opening. Keep live, ended, removed and
no-forecast paths. Compare A–C and a long title on phone with actions wrapped.

Test a mixed forecast with one likely-open tutorial out of three forecasted
tutorials and a fourth without a forecast. Directly below “Likely open” show
“1 of 3 forecasted tutorials” as the link to sections. The denominator covers only
the limiting type included in the prediction. Link the count to the section
rows. Keep compact table tags, with the same scope in their accessible text.
Permission, unknown and excluded states must never imply a personal forecast.

4.2. In `stepGraph.ts` and `graphScale.mjs` test both graph callers. Calendar
state alone cannot establish zero enrollment. Preserve observed Course samples
before opening. For positive capacity and observed zero, include capacity in the y domain, draw a visible
capacity reference even for one sample, and separate “No seats taken yet” from
the time and axes. A reference denotes known capacity, never future observations.
Use the selected section type. With capacity alone label the reference
“Capacity {count}” and show “No enrollment data yet”. With missing capacity and no observations show
“No seat data yet” without axes or legend. With zero capacity show “No seats
offered” for an empty series. Preserve real history, comparison, keyboard readout
and accessible table. Keep legend entries tied to drawn series. Replace the scale
caption with “Each slot gets equal space. The first minutes are shown in more detail.”

4.3. Check A at 150 seats and zero taken, capacity alone, pre-opening nonzero
enrollment, single snapshot, live zero, populated
and ended graphs at every visible width. Require ≥4 px between adjacent axis labels
after font load and resize. Drop +5m then +30m before losing “before”. Keep column
headings ≥12 px without horizontal compression. Give the graph full section width
at 768 when needed. Retain phone hiding where already intended.

4.4. Remove page-specific control skins and obsolete selectors. Extend
`frontend/scripts/lint-css-scale.mjs` or a sibling in `npm run lint` to reject
new control appearance rules outside registered shared selectors/files. Allow page
placement. Test a rejected page-local button skin and accepted grid placement.
No new scale exceptions. Complete the comparison below before closing R25.

## Verification

- Run focused `node --test frontend/test/tokens.test.mjs frontend/test/slots.test.mjs frontend/test/priority.test.mjs frontend/test/coursesFilter.test.mjs frontend/test/graphScale.test.mjs`,
  then `make check`, `make test-browser` and the new `make design-inventory`.
  Update superseded assertions including the before graph, retaining live and ended
  coverage. Use isolated smoke databases and ephemeral loopback ports.
- Run `make design-shots PAGE=overview`, `make design-shots PAGE=courses` and
  `make design-shots PAGE=course` for existing fixture comparisons. For real data
  copy the R25 worktree's enrollment databases, 11 Dec priorities and v8 forecast
  into the implementation worktree's ignored data directory. Check versions first.
  Run `make site-generate && make site-sizes`. Never overwrite source data or
  rebuild under an open review tab.
- Extend the local capture pattern in `frontend/scripts/design-shots.mjs` with a
  `make design-shots PAGE=real` mode that reads the generated site without rebuilding
  and writes under ignored `output/real-shots/`. Use this mode for
  real builds. The scratch `round3/run/real-shots.mjs` alone lacks theme, profile
  and target courses. Capture Spring 2027 A–H, Fall 2026 ended and a live fixture
  at 390/768/1440 × light/dark. Use fresh contexts, a fixed before-opening instant,
  Y3 Computer Science, empty and populated watches, ready content and loaded fonts.
  Compare rendered pages side by side with the approved inventory. Require no
  document overflow, cropped text, doubled rules, ambiguous markers or unexplained
  blank columns. Record frame paths and owner sign-off in Comments. Keep captures
  local, exclude browser chrome and private data.
- Run the existing mocked Telegram launch, theme, profile and watch flows. Check
  390 px safe areas, dialog focus and theme changes. Record actual iOS Telegram
  verification separately if available. Chromium with trim disabled cannot certify it.

## Out of scope

No changes to enrollment, eligibility, estimator, handbook coverage (R33), manifest
schema, bot API, publication, Worker routes or cutover dates. No new component
framework, animation system or hosted gallery.

## Comments

- 2026-12-12 — Owner chose next slot and Watching, explicit You labels, local
  inventory approval first and Codex throughout. R25 confirmed unmerged.
- 2026-12-12 — Independent review clarified style isolation, token replacement,
  wrapped badges, fallback metrics, startup failures and profile-driven states.
- 2026-12-12 — Owner flagged repeated middle dots. Simplified schedule copy and
  added checks for competing timers, forecast scope and unobserved enrollment.
