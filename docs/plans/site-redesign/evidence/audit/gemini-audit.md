# Independent rendered audit of `mockup.html` (Checkpoint 2b)

- **Target:** `mockup.html` (this folder)
- **Automated gate:** `node audit/run.mjs mockup.html` exited **0** (`192 frames, 0 findings in 18.66 s`: `overflow=0 clip=0 overlap=0 focus-clip=0 contrast=0 type-case=0 fonts=0 copy=0 type-scale=0 table-width=0 table-align=0 row-height-worst=0 motion=0`).
- **Scope audited:** 390, 768, and 1440 px; light and dark; `before`, `during`, `after`; web and Mini App (`390px`); `data=demo` and `data=worst`; all 14 A4 states (`loading`, `data-error`, `asset-error`, `wrong-semester`, `404`, `empty-filters`, `no-profile`, `permission-only`, `not-on-priority-list`, `33-sections`, `missing-history`, `profile-dialog`, `search-results`, `change-chips`); interactive flows (Profile edit, section-watch stars, graph Share/Seats readouts, Every slot heatmap, menu motion and `prefers-reduced-motion: reduce`).
- **Counts:** **5 blocking** / **8 should fix** / **6 nits**.

---

## Blocking for checkpoint 2b

### B1. Inverted sign on Overview and Courses `seats left in <slot>` caption during registration
- **Rule / Spec:** Spec §3 A4 (derivable copy & data accuracy); student clarity.
- **Where:** Overview (`#registration-graph .section-caption`) and Courses (`#results .section-caption`), `during`, all widths & themes, web & Mini App (`demo` and `worst`).
- **What is wrong:** Overview says `607 of 4,318 seats left (86% taken), 48 of 75 sections full, +86 seats left in P2 Y3.` directly below `Slots so far` showing `P2 Y3: −86 so far`. Courses (Economics) says `+85 seats left in P2 Y3.` directly above rows summing to `−85` (`−44`, `−46`, `+2`, `+3`); worst-case `d=All` says `+926 seats left in P2 Y3.` while every row is negative. A student reads `+86 seats left` as 86 seats freed when 86 seats were taken.
- **Cause:** `mockup.html:1558` (Courses) and `mockup.html:1670` (Overview) compute `taken - prevTaken` (positive when seats fill) and pass it as `gain` into `caption()` (`mockup.html:1075`), which formats `gain` as `"<signed> seats left in <slot>"`. By contrast, Course (`mockup.html:1673`) computes `now.left - prev.left` (`−1 seat left in P2 Y3`).
- **Fix:** Compute seats-left delta (`left - prevLeft`) in one shared helper everywhere `caption({ ..., gain })` is called, so every screen uses the same sign convention (`−86 seats left in P2 Y3`).

### B2. `Every slot` heatmap clips `"Close"` into `"Clo"` at 1440 px desktop
- **Rule:** Rule 19 (Nothing clips, ever); `layout-plan.md` (horizontal scroll inside `.heat-scroll` is the phone fallback).
- **Where:** Course `Sections by slot` → `Every slot` and `Spring 2025` tabs (`PHYS 162`, `ECON 101`), all phases, `1440px` (and `768px`), light & dark.
- **What is wrong:** At 1440 px (`.wrap` inner width `1152px`), `.heat-every` has `scrollWidth = 1178px` (`26px` overflow), cutting the rightmost `Close` column header in half to `"Clo"` with no affordance on desktop that the table scrolls.
- **Cause:** `.heat-every` (`mockup.html:466`, `480`, `483`) combines `min-inline-size: calc(990px + var(--target))`, `heat-prof: 12rem`, `section-status: 104px`, 11 `clamp(52px, 5cqi, 62px)` slot columns, and the `32px` Watch column, exceeding `1152px`.
- **Fix:** Size `.heat-every` columns so all 17 columns fit inside `1152px` at desktop (`>= 1150px` container: `min-inline-size: 0; inline-size: 100%`, `.heat-slot` `clamp(44px, 4.4cqi, 52px)`, `.heat-prof` `minmax(8rem, 1fr)`), keeping `.heat-scroll` scrolling only at narrower widths.

### B3. Table headers wrap onto 2–3 lines at 768 px and 1440 px
- **Rule:** Rule 7 (Table headers never wrap at ≥768).
- **Where:**
  - Overview `Section changes today`: `Seats left change` wraps to 2 lines at `768px` and `1440px` (light & dark).
  - Overview `Department activity`: `Seats left` and `Seats left change` wrap to 2 lines at `1440px` despite ~700 px of bar width next to them.
  - Overview `Watching` (`during`, `768px`): `Seats left change` wraps to 3 lines, stretching the entire `<thead>` row to `55px`.
- **Cause:** Fixed narrow widths `.activity-table .activity-seats { width: 4rem }` (`mockup.html:570`) and `.dept-table .num { width: 4rem }` (`mockup.html:662`) paired with `white-space: normal` at `mockup.html:571`, plus 8 columns competing in `.watch-list` at `768px` (`mockup.html:651–654`).
- **Fix:** Remove `white-space: normal` on `thead th` at `>= 768px`, size numeric/delta header columns to fit their label (or standardize the delta header to a shorter label like `"Seat change"` / `"In slot"` across tables), and ensure `.watch-list` at `768px` keeps single-line headers.

### B4. Header search input `#global-search` is 22 px tall, failing Rule 12 hit-area minimum
- **Rule:** Rule 12 (Hit areas ≥32×32 px fine, ≥44×44 px coarse).
- **Where:** Every screen, every phase, `390px` (`194×22 < 44px`) and `1440px` (`216×22 < 32px`), web, light & dark.
- **What is wrong:** The header search box has an interactive height of `22px` on both desktop and phone.
- **Cause:** `.search::before` was set to `pointer-events: none` (`mockup.html:259`) so it would not block clicks, while `min-block-size: var(--target)` was only applied to `.filter-block .search input` (`mockup.html:193`), not `.bar .search input`.
- **Fix:** Apply `min-block-size: var(--target)` to `.search input` globally so every text input owns its 32 px / 44 px hit box natively.

### B5. Mini App `Why` splices multi-section names into single-section seat counts and contradicts forecast freshness
- **Rule / Spec:** Spec §3 A4 (derivable copy & data accuracy); student clarity.
- **Where:** Mini App `Overview` → `Watching` → `PHYS 162` → `Why`, `during`, `390px`, light & dark.
- **What is wrong:** The first bullet reads `"47 of 65 seats in sections 1R, 2L were taken at the latest update."` (`47 of 65` is section `1R` alone; `2L` is `188/220`), and the line inside `Why` says `"Forecast updated 10 Dec."` directly above `"Forecast frozen on 10 Dec"` at the bottom of the Watching table.
- **Cause:** `miniWatchingVerdict()` (`mockup.html:1264–1266`) passes the single limiting section's `observed` counts with `sectionCode: keys.join(", ")` (`"1R, 2L"`), and hardcodes `"Forecast updated "` instead of calling `forecastProvenance(frozen)`.
- **Fix:** Quote either only the limiting section's code (`observed.code`) or summed taken/capacity across all watched sections, and render the freshness line via `forecastProvenance(live)`.

---

## Should fix

### S1. Sentence-embedded actions missing `.inline-action` underline at rest
- **Rule:** Rule 14 (14 Dec exception: actions set inside a sentence underline at rest so they do not read as plain text).
- **Where:** `state=empty-filters` (`Clear filters`, `mockup.html:1564`), `state=search-results` (`Clear search`, `mockup.html:1562`), `state=missing-history` (`View sections`, `mockup.html:1660`), all widths & themes.
- **Cause:** These three `textButton()` calls omit the `inline-action` class that `Reload`, `Open Overview`, `Set profile`, and `Show all sections` use.
- **Fix:** Add `inline-action` via a shared `inlineAction()` helper for every action placed inside a sentence.

### S2. Yellow `"your slot"` band appears on `Seats taken by slot` when the student has no slot
- **Rule:** Rule 16 (Yellow means "you or now" and nothing else).
- **Where:** `ECON 300` (`state=permission-only`) and `PHYS 162` (`state=not-on-priority-list`), `before`, all widths & themes.
- **What is wrong:** The verdict and strip correctly show no personal slot, yet the graph below paints a yellow band on `P3` / `P2 Y3` with `"Yellow band: your slot, ..."`.
- **Cause:** `graph()` (`mockup.html:1662`) calls `userSlot(code)` instead of `courseAccess(code)`.
- **Fix:** Resolve `mine` through `courseAccess(code)` and set `showReader = Number.isInteger(mine)`.

### S3. Faux-condensed `transform: scaleX(.85)` on mobile `Section ↑` header
- **Rule:** Rule 1 (IBM Plex Sans only; no condensed face).
- **Where:** Course `Sections by slot` table header, `390px`, all phases, web & Mini App, light & dark.
- **Cause:** `.section-list thead .heat-code .sort-label { transform: scaleX(.85); }` (`mockup.html:770`).
- **Fix:** Remove `transform: scaleX(.85)` and widen `.section-code` slightly at `< 600px` (e.g. `54px`) so `"Section ↑"` fits naturally at 1:1 aspect ratio.

### S4. `Watching 1R, 2L` truncates to `"Watching 1R,..."` at 1440/390 px and `"W..."` at 768 px
- **Rule:** Rule 19 (Nothing clips, ever).
- **Where:** Overview `Watching` (`PHYS 162`), `before` & `during`, `390px`, `768px`, `1440px`, web & Mini App.
- **Cause:** `.watch-list .course-link .watch-sections` (`mockup.html:631–634`) shares one flex row with `.course-name` and shrinks under `max-inline-size: 45%`, collapsing to `"W..."` at `768px`.
- **Fix:** Set `flex-shrink: 0` on `.watch-sections` (clamping only when a student watches many sections) and let `.course-name` flex/truncate first.

### S5. Override `★` in `At your slot` reuses the `Watch` star glyph without a legend
- **Rule:** Rules 16 & 18 (One mark per meaning; every mark explains itself).
- **Where:** Overview `Watching` and Courses (`PHYS 162`), `before` & `during`, all widths & themes.
- **What is wrong:** `P2 Y3 ★` uses the same `★` glyph as the `Watch` toggle column in the same row, with no legend explaining what `★` after a slot means.
- **Cause:** Override marker renders `★` and table `.legend` omits an entry for it.
- **Fix:** Add `"★ marks a slot you set."` to the legend whenever an override is shown, or switch the override mark to a distinct symbol/word (`"set by you"`) so it does not collide with the Watch star.

### S6. Zero stats (`0% taken`, `0 of N sections full`) and empty `All changes` disclosure before opening
- **Rule:** Rule 25 (Empty becomes a sentence; no stat equal to 0 shown before opening).
- **Where:** Overview (`4,658 of 4,658 seats left (0% taken), 0 of 73 sections full.`), Courses (`0 of 37 sections full.`), Course `Sections by slot` (`(0% taken)`), and Course `Changes` (`No changes before P1.` plus an `All changes v` disclosure that opens to `"No section changes to show"`), `before`, all widths & themes.
- **Cause:** `caption()` (`mockup.html:1071–1077`) prints `0% taken` and `0 of N sections full` in `before`, and `Changes` renders `All changes` unconditionally (`mockup.html:1903`).
- **Fix:** In `before`, omit `(0% taken)` and `0 of N sections full` from `caption()` (e.g. `"4,658 seats across 73 sections."`), and omit the `All changes` disclosure when the change log has 0 entries.

### S7. Hardcoded `"Spring 2027"` in Courses filter note when viewing Spring 2026
- **Rule / Spec:** Spec §3 A4 (derivable copy).
- **Where:** Courses filter block (`during` and `after`), all widths & themes.
- **What is wrong:** Reads `"Professor and capacity changes compare Spring 2027 with Spring 2025."` while the active term is **Spring 2026**.
- **Cause:** Hardcoded string at `mockup.html:1475`.
- **Fix:** Interpolate the selected term label (`Spring 2026` / `Spring 2027`) into the note.

### S8. Courses sidebar `ECON` capacity (`2,720`) disagrees with table caption (`2,480`) in `before`
- **Rule / Spec:** Spec §3 A4 (one source of truth for numbers).
- **Where:** Courses `before`, `1440px`, light & dark.
- **What is wrong:** Left department list shows `ECON 2,720`, while `15 courses in Economics` on the right sums to `2,480 of 2,480 seats left`.
- **Cause:** Static `DEPTS` catalog numbers vs the 15-course inline `DATA` subset.
- **Fix:** Derive `DEPTS` capacity from `DATA` for departments present in `DATA` (and keep both sourced from the same manifest aggregate in phase B).

---

## Nits (6 / 10 cap)

1. **`Section changes today` repeats `<thead>` per observation group and omits the Rule 35 netting note:** In Overview `during`, `11:05` and `09:00` render as separate `<table>`s with repeated headers and no meta line explaining per-slot netting (Course `Changes` includes the meta line).
2. **Table sort headers use 13 px (`--t-meta`) instead of 15 px (`--t-body`) (Rule 4):** `.sort-header` inherits `13px` from `.grid-table thead th`. Confirm at checkpoint 2b whether 13 px table-header sort buttons are an intended exception to Rule 4.
3. **5-seat courses show amber `"Only 5 left"` before opening:** `ECON 300` and `ECON 400` (`0/5` taken) trigger `Few left` (`--risky`) before registration starts because `status()` checks `left <= 5` without checking `taken > 0`.
4. **Lone `Clear filters` button on desktop Courses with no visible filter chips:** With only the default `Economics` department selected, `.active-filters` shows no chips on desktop, leaving a standalone `Clear filters` button under `Show`.
5. **Phone Watching clamps `.course-name` to 1 line instead of 2:** `.watch-list .course-link .course-name` (`mockup.html:638`) uses `-webkit-line-clamp: 1` (clipping `"Intermediate Microeconomics"` to `"Intermediate..."`), whereas Courses uses 2 lines below 600 px per the 14 Dec decision.
6. **Profile `Save profile` does not recompute `READER_SLOT` in the mockup:** Changing Year from Year 3 to Year 1 saves the profile summary, but the strip stays on `Tue 22 Dec 11:00` (Y3) because `READER_SLOT` is a `const` in mockup JS (`Clear` correctly switches to `First slot`). Fine for phase A if phase B recomputes dynamically.

---

## Checkpoint 2 & post-checkpoint-2 decisions check

- **V1=2 (both searches stay):** Verified — header search + local `Filter courses` both present.
- **V2=2 (sparklines on phones):** Verified — visible on phone Courses and Watching.
- **V3=2 (graph labels, no separate recap before opening):** Verified — labels on before-opening graph; `Slots so far` is one sentence (`Starts Tue 22 Dec 09:00.`).
- **V4=1 (ledger page order per phase):** Verified across Overview, Courses, Course, and Mini App in `before`, `during`, `after`.
- **V5 (three tabs in Sections by slot):** Verified — `At your slot`, `Every slot`, `Spring 2025`, unified single-table structure.
- **V6=1 (Overview/Mini App Watching during):** Verified.
- **Restored + new filters & phone disclosure:** Verified — multi-select `Level` and `At your slot`, `Show` checkboxes, `My slot`, `Counts as` type-ahead, `Seats changed`, no `Section type` filter, phone `Filters, N on` disclosure, active chips row.
- **Section-watch stars on PHYS 162:** Verified — star per section row in all three tabs, syncs to Overview `Watching` inline (see S4 for truncation).
- **Profile edit flow:** Verified — `Profile` menu → `Edit profile` → borderless `Year`/`Major` selects on one row + underlined `Save profile` / `Clear` / `Cancel`, same in Mini App (see Nit 6).
- **Menu panel motion & reduced motion:** Verified — Profile, Theme, Import panels animate `transform`/`opacity` only, reverse on interruption, and report `0` running animations and `0s` durations under `prefers-reduced-motion: reduce`.
- **Slop tells & unmotivated decoration:** Clean — no eyebrows, taglines, decorative cards, or implementation-detail leaks (`replay` wording is gone). Only unmotivated mark is the unexplained `★` override collision (S5) and bogus yellow band on non-slot courses (S2).

---

## Inline data spot-check (10 items)

| # | Screen / phase | Rendered text | Inline data check | Match |
| --- | --- | --- | --- | --- |
| 1 | Overview `before` graph caption | `4,658 of 4,658 seats left ... 73 sections` | `sum(DATA.*.sections.cap) = 4,658`, count `= 73` | Yes (but see S6 on `0%`) |
| 2 | Overview `during` `Slots so far` P2 Y3 | `−86 so far`, `0` filled | Matches `HIST` P2 Y3 delta `−86` | Yes |
| 3 | Overview `during` graph caption | `+86 seats left in P2 Y3` | `now.left - prev.left = −86` | **No (B1)** |
| 4 | Courses `before` ECON caption | `15 courses`, `2,480 of 2,480 seats left` | `DATA` ECON count `= 15`, cap `= 2,480` | Yes |
| 5 | Courses `before` sidebar ECON | `ECON 2,720` | Inline `DATA` ECON cap is `2,480` | **No (S8)** |
| 6 | Courses `during` ECON caption | `+85 seats left in P2 Y3` | Row deltas `−44 − 46 + 2 + 3 = −85` | **No (B1)** |
| 7 | PHYS 162 `before` Sections caption | `1,980 of 1,980 seats left, 33 of 33 sections` | `DATA['PHYS 162']` = 33 sections, cap `1,980` | Yes |
| 8 | PHYS 162 `during` Sections & Verdict | `74 of 1,958 seats left (96% taken), 4 of 31 open. Lab: 20 left.` | Matches `HISTORY['PHYS 162']` at P2 Y3 | Yes |
| 9 | ANT 140 `during` Sections & Graph | `70 of 100 seats left (30% taken), −1 seat left in P2 Y3.` | Matches `HISTORY['ANT 140']` (`30/100`, `−1`) | Yes |
| 10 | Mini App `during` PHYS 162 `Why` | `47 of 65 seats in sections 1R, 2L` | `47/65` is `1R` only (`2L` is `188/220`) | **No (B5)** |

---

## Owner rules 1–35 checklist

| # | Rule | Status | Notes |
| --- | --- | --- | --- |
| 1 | One family, two weights (Plex Sans 400/600, no condensed) | **Violated** | Mobile `.section-list thead .heat-code .sort-label` uses `transform: scaleX(.85)` (S3); otherwise holds. |
| 2 | Few sizes; emphasis is weight and position | **Holds** | 4 sizes + `.verdict` only; `type-scale=0`. |
| 3 | No uppercase, no tracking | **Holds** | `type-case=0` across all 192 frames and A4 states. |
| 4 | Controls are text-sized | **Holds*** | Body 15 px on controls; `.sort-header` inherits 13 px meta (Nit 2). |
| 5 | No wasted space | **Holds** | Compact sections and consistent section spacing token. |
| 6 | Even rhythm | **Holds** | `.shead` rule-to-content gap is uniform across sections and screens. |
| 7 | One-line heads and rows | **Violated** | `Seats left change` / `Seats left` headers wrap at 768 & 1440 px in `Section changes today`, `Department activity`, and 768 `Watching` (B3). |
| 8 | What belongs together sits together | **Holds** | Filter grid, Course head, and Watching actions are cleanly grouped. |
| 9 | Neighbours keep one gap | **Holds** | Consistent gap tokens across titles, rows, strip, and verdict. |
| 10 | Visible alignment | **Holds** | Columns, right-aligned numbers, and side-by-side blocks align. |
| 11 | Nothing boxed except real text inputs | **Holds** | Menu panels use the owner-approved 1 px border; controls are borderless text. |
| 12 | Hit areas 32×32 / 44×44 coarse | **Violated** | Header `#global-search` input is 22 px tall at 390 and 1440 px (B4). |
| 13 | One primitive per job | **Holds** | Shared `.tab`, `.tbtn`, `.select`, `.search`, `.star`, and disclosure primitives. |
| 14 | Nothing underlined at rest (inline/menu action exception) | **Violated** | `Clear filters`, `Clear search`, and `View sections` inside sentences omit `.inline-action` (S1); tabs/links hold with no layout shift. |
| 15 | Disclosures carry a chevron | **Holds** | Every visible `summary` and `[aria-expanded]` carries `.chevron`. |
| 16 | One mark per meaning | **Violated** | Yellow band renders on `permission-only` / `not-on-priority-list` graphs (S2); override `★` collides with Watch `★` (S5). |
| 17 | No status dots, outlined badges or double rules | **Holds** | Single continuous rules; no status dots or outlined badges. |
| 18 | Every mark explains itself | **Violated** | Override `★` in `At your slot` has no legend (S5). |
| 19 | Nothing clips, ever | **Violated** | `Every slot` clips `"Close"` to `"Clo"` at 1440 px (B2); `Watching 1R, 2L` truncates to `"W..."` at 768 px and `"Watching 1R,..."` at 1440/390 px (S4). |
| 20 | Few middle dots (≤1 per line) | **Holds** | `copy=0`; no text node has ≥2 `·`. |
| 21 | Compact countdowns beside their time | **Holds** | Uses `in 9d 16h` / `in 10d 16h` format everywhere. |
| 22 | No placeholder words | **Holds** | No `perm`, `not listed`, `replay`, `fixture`, or `TBD`. |
| 23 | No slop tells | **Holds** | Clean typography and motivated structure throughout. |
| 24 | Phase leads the page | **Holds** | Section order adapts cleanly across `before`, `during`, and `after`. |
| 25 | Empty becomes a sentence (no 0 stats before opening) | **Violated** | Shows `(0% taken)`, `0 of N sections full`, and an empty `All changes` disclosure before opening (S6). |
| 26 | Motivated moves only & reduced motion | **Holds** | `transform`/`opacity` only, interruptible, `0s` / `0` animations under `prefers-reduced-motion: reduce`. |
| 27 | Phone chrome stays small (≤150 / ≤260 px, strip ≤120 px) | **Holds** | Collapsed & expanded phone chrome and `.slot-body` stay within limits. |
| 28 | Rows in a grid share columns | **Holds** | Phone slot strip, recap, and lists align columns across all rows. |
| 29 | Graphs answer on touch/keyboard + Seats/Capacity mode | **Holds** | Overview, Course, and Mini App graphs support Share/Seats modes, capacity line, and interactive readouts. |
| 30 | Tables fill their section | **Holds** | `table-width=0`; every data table spans its section rule at 768 and 1440 px. |
| 31 | Tables in one section line up (and Section col across screens) | **Holds** | `table-align=0`; `Professor` column starts at identical x across `PHYS 162`, `ANT 140`, `ECON 101`. |
| 32 | Sensible default order, never plain alphanumeric | **Holds** | Sections grouped by type + natural number; Courses by dept + number; Professors by seats left then name; logs newest first. |
| 33 | Section keeps one structure across phases/tabs/states | **Holds** | `Sections by slot` keeps one table, real type names, and identical headers/captions across phases and tabs. |
| 34 | Table rows stay one line tall when width allows | **Holds** | `row-height-worst=0`; 6 px cell padding preserved in Courses/Watching. |
| 35 | Change logs net per section per slot, ≤5 per slot + meta line | **Holds*** | Course `Changes` holds in full; Overview `Section changes today` caps at 5 per observation but omits the netting meta line (Nit 1). |
