# 30: Forecast verdicts on the site ("Can I register?")

Status: resolved
Blocked by: 29; estimator spec tickets 01–03 (`docs/plans/registration-estimator-spec/`: the forecast blob, `forecast.mjs`, the verdict vectors)
Size: subtle
Touches: `components/registerPanel.ts`, `pages/course.ts`, `pages/courses.ts`, `components/watching.ts`, `model/forecast.mjs` (from estimator 03, use only), `frontend/src/ui/components.css`, tests. Hot: `components.css`, `browser-smoke.spec.mjs`.
Milestone: R3-C

## Work

This ticket **replaces the estimator spec's ticket 04** (site verdicts) (Decision 35). Its
verdict rules, thresholds, reasons and "live state wins" are unchanged (estimator spec
§3.4–3.6). What changes is where the slot comes from and where verdicts show:

- **Slot**: the per-course slot from ticket 29 (profile + priority list + override), not
  the estimator 04 school/major picker. An override changes the slot the verdict is read
  at. `permission` gives `permission only`; `notListed` gives `Not open to you` and no
  verdict; `unknown` gives `usually fills by` only.
- **Course-level verdict**: the panel verdict and `usually fills by` use
  the best verdict among forecasted, non-live-full sections of the course's limiting type (as on
  Courses), with `usually fills by` the latest such slot among those sections. When a course has
  `> 1` forecasted non-live-full limiting-type section and their verdicts differ, add a compact
  spread line directly under the verdict counting sections at the **best** verdict over that
  denominator (e.g., `3 of 8 sections likely open at P2 Y3` or `2 of 8 sections risky at P2 Y3`
  — never `0 of 8 likely open`, estimator Decision 24). Per-section verdicts stay in the sections
  table.
- **Prominent** (owner item 7; estimator Decision 24): in the Course page's "Can I register?"
  panel, use **one** prominent verdict in the panel header (large verdict tag `Likely open` /
  `Risky` / `Likely full` / `Permission only` / `Your slot has opened` — no duplicate heading +
  tag), followed by your slot (`P2 Y3 · Wed 23 Dec, 11:00`), the two-state `fills by` line from
  `forecast.mjs` (`often full by the time your slot opens` when `fillsBy <= your_slot` vs
  `usually still open at your slot, fills later`, or `usually has seats` — avoiding the misleading
  `"at your slot"` phrasing and clarifying the wide `risky` bucket / Round 1 bottlenecks without
  percentages), the multi-section spread line when applicable, up to three reasons as a short list
  (including `No earlier priority group before your slot` when ahead == 0, `sum(p1) > 0`, and
  `!tiersChanged`; `demand` is suppressed when `tiersChanged` is true), then `Forecast from 16 Dec`
  (or `Updated …` when live; plus a muted note `Priority list updated since forecast — slot is
  current, forecast may lag` whenever the site build sets `course.tiersChanged === true`) linking
  to "How the forecast works" `<details>` (updated estimator §4 copy).
- **Sections table**: an `At your slot` column with each section's verdict tag and
  `fills by …` under it (phone: under the seats cell).
- **Courses page**: the `Your slot` column from 29 gains the course's best verdict among
  sections of its limiting type, and a `Likely open at my slot` filter beside `My slot`, in
  the URL as `likely=1`.
- **Watching**: each row shows its verdict tag.
- No forecast blob for the term → none of this, and 29's panel stands alone.

## Done when

- The estimator's verdict vectors' expected rounds are regenerated from 28's `rules.py`
  (Decision 34) where they differ; then they pass in `node --test` through `forecast.mjs` with
  slots supplied by `priority.mjs` (add 5 cases with overrides).
- Playwright (fixture forecast): with profile Y3 / SCAI Computer Science a section with
  `p_full` 0.8 at a round-2 or round-3 reader slot (Decision 8: round 1 has no `likely full`,
  rounds 2–3 require `p >= 0.75`) shows `likely full` and `usually fills by …` in the panel
  and the table; overriding the course to P1 changes the verdict to the P1 value; when the
  fixture makes the section full the panel shows the live state and no verdict; `Likely
  open at my slot` hides other courses; without a forecast blob nothing forecast-related
  renders.
- `make check`, `make test-browser`; design-shots of the course page in Comments.

## Comments

- 2026-12-10: fixed stale Decision 8 fixture threshold (`p_full` 0.7 -> 0.8 at a round-2/3 slot, matching `forecast/verdicts.py` `VERDICT_THRESHOLDS` and estimator spec criterion 7).
- 2026-12-10 (v8 presentation audit, Decision 24): unified panel verdict (removed redundant `Likely yes` + `likely open` double label), added relative `usually fills by` qualifier (`before/at/after your slot`) to disambiguate `risky` and Round 1 bottlenecks, added multi-section verdict spread line, and added stale-forecast note when hourly priorities update a course's tiers after `builtAt`.
- 2026-12-10 (Claude review fixes): replaced `before/at/after` with two-state `often full by the time your slot opens` vs `usually still open at your slot, fills later`, defined spread line to count sections at the best verdict over forecasted non-full limiting-type sections, and wired the stale-forecast note + `demand` suppression to Python's `course.tiersChanged` flag.

### 2026-12-12

- The shared verdict vectors use rounds checked against `rules.py` and slots from
  `priority.mjs`, including five overrides. The focused Node run passed 65 tests.
  The Python verdict suite passed 69.
- `make test-browser` passed all 56 tests. Coverage includes a Y3 Computer Science
  profile, a likely-full P2 verdict, a P1 override, seats filling, an opened slot, the
  `likely=1` filter, Watching, and the term without forecasts. A live fixture flips
  Likely full to Likely open across all three pages and shows the snapshot timestamp.
- Course, Courses, and Watching already use `loadForecast`, which applies the validated
  `forecastLive` blob. The shared source link uses `forecastTimestampText`. Course-level
  forecasts use the existing section-type mapping to match raw section codes to the
  canonical limiting type, including Seminar in the real read model.
- `make check` passed with 854 Python passes, six skips, and 258 Node passes.
  `make design-shots PAGE=course` wrote before, live, and ended views in both themes
  at 390 and 1280 px to `output/design-shots/course/`.
- `make site-generate` and `make site-sizes` passed with the copied databases, v8
  forecast, and archived priority list. PHIL 210 showed Risky at P2 Y2 across Course,
  Courses, and Watching for the saved Y2 SSH Anthropology profile. The panel counted
  four of nine sections at the best verdict. No page-width overflow appeared.
  The 36 captures are in `output/real-shots/` as
  `{course,courses,overview}{26,27}-{390,768,1440}-{light,dark}.png`.
- Modern Web Guidance cross-check covered the native profile dialog and forecast
  disclosure, native filter controls, existing sortable headers, and theme tokens.
  The controls retain their existing form and table keyboard behavior.
