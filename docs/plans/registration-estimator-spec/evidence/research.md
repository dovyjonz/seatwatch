# Registration estimator: research record (2026-12-05 to 2026-12-06)

What was tried, what worked and what didn't, so nobody repeats the dead ends. All
scripts and outputs are in `output/estimator/` (untracked, under `/output/`); the
paths below are relative to it. Numbers are cross-term backtests: train on one
term, test on the other (Spring 2026 <-> Fall 2026), grouped by course.

## Question

For each section of the next term: at the moment *my* registration slot opens, will
it still have a seat? How fast does it fill? Might seats appear or disappear later?

## Registration slots

Round 1: Y4+ 09:00, Y3 11:00, Y2 13:00 (14:00 in Fall 2026), Y1 15:00 (in Fall,
Y1 registers a week later, 09:00). Round 2 the next day at the same times. Round 3:
everyone at 09:00 the day after. Who registers in round 1 or 2 for a course is set
by the registrar's "Course Requirements and Registration Priorities" PDF per term
(1st/2nd/3rd priority lists; assumed to mean rounds 1/2/3, not confirmed by the
registrar).

A label `full_<slot>` means "the section had no free seat when that slot opened".
R1Y4 has no label: it opens first, so nothing is full yet.

Base rates (share of sections full at slot opening):

| Term | R1Y3 | R1Y2 | R1Y1 | R2Y4 | R2Y3 | R2Y2 | R2Y1 | ALL |
|---|---|---|---|---|---|---|---|---|
| Spring 2025 | 8% | 19% | 27% | 37% | 38% | 41% | 46% | 49% |
| Fall 2025 | 10% | 19% | 30% | 44% | 46% | 48% | 51% | 56% |
| Spring 2026 | 6% | 15% | 24% | 37% | 40% | 44% | 47% | 48% |
| Fall 2026 | 8% | 17% | 27% | 37% | 41% | 42% | 44% | 48% |

## Data used

| Source | Where | Notes |
|---|---|---|
| Per-term SeatWatch SQLite (v2) | `data/` synced from the VM 2026-12-05 | Usable full terms: Spring 2025, Fall 2025, Spring 2026, Fall 2026. 2024 DBs are fixtures. Old local copies in `data/local_backup_20261205/` (held a fake 2026-07-29 smoke snapshot). |
| Registrar XLS on this laptop | `laptop_xls_index.csv` | Fills Spring 2025 round 1 (9 Dec 2024), before the DB started at 22:17. Only rows matched to DB section ids are used. |
| Priority PDFs | `prio/*.pdf` -> `bt/prio.csv` via `bt/prio.py` | Spring 2025 to Spring 2027. Prereq/coreq/antireq, permission, 1st-3rd priority lists. |
| IRA grade reports | `nuspace/all_grades.csv`, `bt/grades_all.csv` | FA2023-SP2026. Published ~10 Feb (fall term) and ~30 Jul (spring term); features respect that lag. |
| Census headcount by major x year | `hb/cohorts.csv` from nu-statistics `enr_by_major_yos` | Fall 2014-2026. Fall 2026 has the new school structure (SCAI, SoE; Economics in GSB). |
| Handbooks | `hb/*.pdf`, `bt/plans2024.csv`, `bt/plans2026.csv` | Per cohort; rigid only for some majors. |

## Signals: kept

| Signal | Effect |
|---|---|
| Same course's history, matched by **instructor**, not section number; course fallback | The backbone. Copying history alone: AUC 0.72-0.89. |
| Second same-season term back, other season, instructor popularity over all terms, department x level prior | +0.03-0.06 AUC over copying history (v1). |
| Priority PDF features (prereqs, permission, number/kind of 1st-priority groups) | +0.01-0.04 AUC, consistent in both directions. |
| Monotone smoothing across slots + isotonic calibration on out-of-fold predictions | Brier -2 to -7%. Raw per-slot models disagreed with each other in 73-94% of rows. |
| Eligible pool vs seats (priority lists x census, projected to the term) | v3: R1 AUC +0.01-0.04 in both directions. Course-level rho +0.25 to +0.36 between pool-minus-seat growth and change in share full. |
| Eligible demand ahead of each slot, per seat (v4) | R1Y3/R1Y2 AUC +0.01-0.02, Brier -10-15%; rounds 2-3 within noise. |
| Live state when round 2 opens (fill, gain, siblings full) | Round 2 AUC 0.95-0.98, ALL 0.85-0.93. Partly trivial: sections already full stay full. |

## Signals: tested, no useful effect

- Grade leniency (mean GPA): no added signal.
- Course GPA, F/W rates as a "retake surge": no signal for the next regular offering. F/W does correlate with summer enrollment (rho 0.53); summers were excluded.
- Handbook planned demand: tracks enrollment for rigid majors (rho 0.96 level, 0.79 change), but the registrar moves seats with it (rho 0.53), so no fill signal (rho 0.04).
- Cohort size alone (same priority list, only headcounts moved): rho ~0. The pool signal comes from seat changes and from priority-list changes (rho +0.46 when the list changed, Spring).
- Time of day: about +-3 pp within a course.
- Seats added later (`cap_grew`, AUC 0.40-0.68) and seats reopening (`reopened`, 0.57-0.66): not predictable.

## Fill speed (minutes)

The first snapshot after a slot opens comes 80-300 s late in every term, which
matches the registrar hanging for a couple of minutes. Snapshot cadence at
openings: Spring 2026 ~20 s, Fall 2025 ~25 s, Fall 2026 ~300 s. In Spring 2026, 64%
of round-1 fills happened within 3 minutes. Minute-level timing repeats across falls
only weakly (rho 0.32). Predicting "1 vs 3 vs 5 minutes" needs faster polling through
the hang first.

## Final backtest (v4, calibrated AUC)

| Test term | R1Y3 | R1Y2 | R1Y1 | R2Y4 | R2Y3 | R2Y2 | R2Y1 | ALL |
|---|---|---|---|---|---|---|---|---|
| Fall 2026 (copy history) | .868 | .844 | .808 | .744 | .738 | .739 | .745 | .720 |
| Fall 2026 (v4) | .947 | .927 | .878 | .824 | .819 | .815 | .828 | .769 |
| Spring 2026 (copy history) | .798 | .817 | .793 | .784 | .776 | .794 | .812 | .764 |
| Spring 2026 (v4) | .943 | .902 | .876 | .824 | .813 | .828 | .835 | .797 |

Brier (v4, Fall 2026 / Spring 2026): R1Y1 0.127 / 0.122, ALL 0.199 / 0.183.
Calibration is good in the middle; the 0.9-1.0 bin is overconfident in Spring 2026
(53% full). Full logs: `bt/estimator4.log` (v3: `estimator3.log`, v2: `estimator2.log`).

## Model families compared (2026-12-06)

Same v4 features, same cross-term split, `bt/compare.py` -> `bt/compare.log`. Mean AUC
over the eight slots; the interval is a course-grouped bootstrap (5th-95th percentile)
of the mean-AUC gap to v4.

| Model | Fall 2026 test | gap to v4 | Spring 2026 test | gap to v4 | Monotone by design |
|---|---|---|---|---|---|
| v4: per-slot GBM, calibrated, smoothed (spec) | .851 | — | .852 | — | no (raw disagrees 69-86%) |
| Logistic per slot | .802 | -.072 to -.025 | .837 | -.030 to -.001 | no |
| EBM per slot (interpret, no interactions) | .842 | -.020 to +.003 | .845 | -.022 to +.007 | no |
| Discrete-time hazard GBM (one model, slot as feature) | .798 | -.084 to -.018 | .849 | -.020 to +.014 | yes |
| Ordinal GBM (predicts the slot it fills in) | .846 | -.019 to +.009 | .832 | -.040 to -.005 | yes |

Hierarchical Bayesian model (`bt/hbm.py` -> `bt/hbm.log`; PyMC + nutpie, r-hat <= 1.01):
logit = increasing slot cutoffs + v4 features + demand ahead of the slot, with
partially pooled course, instructor and department effects. Mean AUC .809 (Fall
2026 test, gap -.063 to -.020) and .799 (Spring 2026 test, -.076 to -.027), Brier
.168 / .200: clearly worse both ways, worst in round 1. The course effect's sd is
3.7-4.0 logits, so it memorises the training term's outcome per course on top of
the history features, and one set of slopes for all slots cannot let a feature
matter more in round 1 than in round 3, as the per-slot trees do.

No family beats v4 in either direction; logistic and hazard are clearly worse when
tested on Fall 2026, ordinal when tested on Spring 2026. Calibration changes Brier
(.151 -> .146, .144 -> .137), not AUC. v4 stays. The noise band (about ±0.02 AUC on
the mean) is wider than the spec's 0.01 porting gate, so that gate should compare
the port with v4 on identical data, not across runs with different inputs.

## More training terms (2026-12-06)

Laptop search for older data (repo `data/registrar_archive/` manifests,
`~/Programming/RegistrarTest`, `~/Downloads`): nothing registration-time before
Spring 2025. Spring 2024 and Fall 2024 DBs are fixtures (fake 2024-01 timestamps);
Fall 2023, Spring 2024, Summer 2024 and Fall 2024 have one real XLS each, all taken
Dec 2024, so end-of-term state only, no slot labels. `RegistrarTest/{1,2,3,456}years`
and `RegistrarTest/data` are the Spring 2025 round-1 files already used.

Fall 2025 can be a training term (970 sections, all slots labelled; Spring 2025 as
other-season history for 52%, no same-season history). Spring 2025 cannot (no earlier
term). v4 unchanged, `bt/extra_terms.py` -> `bt/extra_terms.log`:

| Test term | Train | Mean AUC | Mean Brier | Gap (course bootstrap 5-95%) |
|---|---|---|---|---|
| Fall 2026 | Spring 2026 | .851 | .146 | — |
| Fall 2026 | Spring 2026 + Fall 2025 | .860 | .136 | -.002 to +.022 |
| Spring 2026 | Fall 2026 | .852 | .137 | — |
| Spring 2026 | Fall 2026 + Fall 2025 | .866 | .134 | +.004 to +.023 |

Better in both directions and in 14 of 16 slot cells; the exceptions are R1Y3 on Fall
2026 (.947 -> .922) and R2Y1 on Spring 2026 (.835 -> .829). The first real gain since v4, and from data, not architecture. Adopted as v5
(spec Decision 14). Its Spring 2027 forecast ranks sections much as v4's does:
Spearman .91 (R1Y3) to .97 (R2Y1) across the 857 sections.

## Five more signals on top of v5 (2026-12-06)

`bt/signals2.py` -> `bt/signals2.log`; each added to v5 alone, then all together;
train the other term + Fall 2025. Coverage is the share of sections with a value.

| Signal | Built from | Coverage | Fall 2026 test: mean AUC, gap | Spring 2026 test: mean AUC, gap |
|---|---|---|---|---|
| v5 | — | — | .860 | .866 |
| Prerequisite feeders: students in the prerequisite courses now, per seat, and change from a year ago | prereq codes from the priority PDFs (`bt/prereq_codes.csv`), previous term's DB at the target's first slot | 48-57% | .860, -.003 to +.002 | .865, -.003 to +.001 |
| Old end-of-term state: same-season course share full and fill, instructor share full | the single Fall 2023 / Spring 2024 / Fall 2024 XLS files | 96-97% | **.867, +.001 to +.012** | .866, -.004 to +.005 |
| Competing seats: same department and level, and same-level courses sharing a 1st-priority group | DBs + priority lists | 96-100% | .859, -.008 to +.004 | .861, -.009 to -.000 |
| Summer enrollment of the course before the term, per seat | summer DBs | 100% | .859, -.003 to +.001 | .864, -.003 to +.000 |
| Timetable clashes with same-level peer lectures (shared 1st-priority group) | XLS days and times before the first slot | 80-86% | .859, -.006 to +.005 | .867, -.002 to +.003 |
| All five | | | .868, -.001 to +.018 | .858, -.014 to -.001 |

None holds in both directions, so v5 is unchanged. Only the old end-of-term state helps,
and only for a Fall test: Fall rows get Fall 2024 and Fall 2023 as same-season history,
while Spring rows get only Spring 2024. Spring 2027 would also get only Spring 2024, so
expect nothing there. Revisit it for Fall 2027. All five together overfits (worse on
Spring 2026). The prerequisite signal is thin: half the courses list no prerequisite
codes, and the priority lists and pools already carry who is eligible.

## Frozen Spring 2027 forecasts (to score after 22 Dec 2026)

| File | Frozen | sha256 (prefix) |
|---|---|---|
| `bt/forecast_spring_2027.csv` (v1) | 2026-12-06T01:05 | `cbbfbd75300680f9` |
| `bt/forecast_spring_2027_v2.csv` | 2026-12-06T01:23 | `29640fb8460a27e7` |
| `bt/forecast_spring_2027_v3.csv` | 2026-12-06T01:32 | `25990d5ebfa92ae7` |
| `bt/forecast_spring_2027_v4.csv` | 2026-12-06T01:40 | `de24fc0744e2a494` |
| `bt/forecast_spring_2027_v5.csv` (v4 model, trained on Fall 2025 + Spring 2026 + Fall 2026; `bt/freeze_v5.py`) | 2026-12-06T09:31 | `b6697fd718aa1747` |

Columns: course, key, sec, typ, prof, cap0, history, `p_full_<slot>` for the eight
slots, `p_cap_grew`.

## Scripts

- `bt/timeline.py`: rebuilds per-section timelines from checkpoints + events.
- `bt/prio.py`: parses priority PDFs (`pdfplumber`).
- `bt/cohort_signal.py`: eligible pools -> `bt/pools.csv`; course-level tests. `--pools-only` just writes the CSV.
- `bt/estimator2.py`: the v4 model, backtest and forecast. Run from the repo root:
  `uv run --with scikit-learn --with pandas --with xlrd python output/estimator/bt/estimator2.py` (~5 min).
- `bt/personal.py --school SCAI --major "Computer Science" --year 3`: your slot per course and the chance each section is still open then.
- Older experiments: `backtest*.py`, `grades*.py`, `gradesig*.py`, `handbook.py`, `demand.py`, `signals.py`, `minutes.py`, `timefx.py`, `tune.py`.
