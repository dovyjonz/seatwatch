# 30: Forecast verdicts on the site ("Can I register?")

Status: ready-for-agent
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
- **Course-level verdict**: the panel heading, its verdict tag and `usually fills by` use
  the best verdict among sections of the course's limiting type (as on Courses), with
  `usually fills by` the latest such slot among those sections. Per-section verdicts stay in
  the sections table.
- **Prominent** (owner item 7): in the Course page's "Can I register?" panel, directly
  under your slot, the verdict as a large tag (`likely open` / `risky` / `likely full`,
  the existing tag component at the KPI value size), `usually fills by P1 Y2` beside it,
  then up to three reasons as a short list, then `Forecast from 16 Dec` (or `Updated …`
  when live) linking to a "How the forecast works" `<details>` (estimator §4 copy). The
  panel's heading reads the answer in words: `Likely yes`, `Risky`, `Likely no`,
  `Permission only`, or `Your slot has opened` once live state wins.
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
  `p_full` 0.7 at the reader's slot shows `likely full` and `usually fills by …` in the panel
  and the table; overriding the course to P1 changes the verdict to the P1 value; when the
  fixture makes the section full the panel shows the live state and no verdict; `Likely
  open at my slot` hides other courses; without a forecast blob nothing forecast-related
  renders.
- `make check`, `make test-browser`; design-shots of the course page in Comments.

## Comments
