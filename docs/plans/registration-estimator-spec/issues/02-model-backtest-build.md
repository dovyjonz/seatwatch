# 02: Model, backtest and forecast build

Status: resolved
Blocked by: 01
Size: subtle
Touches: `src/seatwatch/forecast/` (new: `timeline.py`, `labels.py`, `features.py`, `model.py`, `build.py`, `equivalents.py`), `src/seatwatch/main.py` (the `forecast` subcommands), `docs/operations.md` (inputs and commands), `tests/forecast/`
Milestone: E1

## Work

Spec §3, §3.2 (with §3.2.1, §3.2.2), §3.3, Decisions 4, 7, 10, 17, 18. Port `output/estimator/bt/estimator2.py` (v4)
with `timeline.py` and the Spring 2025 XLS merge (`xls_frames`). v5 is v4 trained on
one more term; `bt/freeze_v5.py` shows how Fall 2025's rows are built and pooled. Read
`evidence/research.md` first for what each part is for and what was dropped.

- Slots and their times come from `settings.toml` through `registration.py`, plus
  `past_slots.py` for Spring 2025 (Decision 13).
- Training rows: Decision 14 (Fall 2025, Spring 2026, Fall 2026 for Spring 2027). Fall's Y1 slot a week later, and Fall 2026's P1 Y2 at 14:00, are already in
  settings.
- Labels: `full_<slot>` = no free seat when the slot opens, from the timeline. Keep the
  research's exact definition (read `term_sections`).
- Features as v4, minus grades and handbooks (Decision 7). Section matching by
  instructor identity uses `seatwatch.data.instructor_normalization.instructor_identity`
  (public function; don't edit the module).
- Model: the v4 HGB settings, seeds, out-of-fold isotonic calibration and monotone
  smoothing. Drop columns that are all-NaN in training (the research hit a crash there).
- **Two steps** (spec §3.2). First reproduce v5 exactly and paste its backtest. Then
  build v6 on top, in the same code (no v5 switch is kept):
  - calibration: out-of-fold predictions from the same 3-seed ensemble as the final
    model, course-grouped 5-fold over all training rows; isotonic vs per-slot logistic
    recalibration by out-of-fold Brier; Decision 17's keep rule;
  - `equivalents.py` with the §3.2.1 table, applied to every history lookup listed
    there (same-season, second same-season, other-season, `p_new_course`, department ×
    level prior, `cap_ratio`, `list_changed`, the `history` reason's `as`);
  - section types compared case-insensitively, with `PLB`, `CHLB` and `CLB` matched as
    `B` (§3.2.1);
  - the review list of §3.2.1 ("Finding candidates"), printed by `build` and
    `backtest`;
  - the requisite-count test of §3.2 (Decision 20): backtest without `n_prereq` and
    `max_prereq_level`, apply the keep rule, and paste both tables in Comments.
- `backtest` also prints the chronological Fall 2025 → Spring 2026 row, per-slot
  reliability bins with counts (0–0.1, 0.1–0.25, 0.25–0.4, 0.4–0.5, 0.5–0.6, 0.6–0.75,
  0.75–0.9, 0.9–1), and, per slot, the count, mean prediction and full rate of sections
  with no eligible demand ahead.
- `seatwatch forecast backtest` and `seatwatch forecast build --semester … [--replace]`
  (§3.2), both importing sklearn and pandas lazily. `build` writes §3.3's JSON
  (`schemaVersion` 1, `model` "v6", slots in the redesign's names) and the diagnostics
  CSV (§3.2.2: raw, calibrated and final `p_full`, `history`, `cap_change`,
  `list_changed`), and prints both sha256.
  Writing JSON from a DataFrame: round to 2 dp, sort keys, no NaN (omit sections with
  no prediction). Also write §3.5's facts: `reasons` per section (`history` or `new`,
  `seats`, `popular`) and `p1`, `p2`, `changed` per course, from the same feature
  frame the model used.
- `docs/operations.md`: a short "Registration forecast" section: inputs under
  `data/estimator/`, the build command, that it runs on the laptop, and how the file
  reaches the VM (ticket 07).
- Tests with a temporary SQLite fixture of two small terms (a dozen sections each):
  labels at each slot, monotone output, JSON schema, refusal to overwrite without
  `--replace`, an equivalence row redirecting a renamed course's history (and a `None`
  row making it new, and a target-term limit), a `PLB` section finding its `B`
  history, and the candidate list flagging a course whose 1st-tier years changed. The full-data checks (criteria 1 and 2) are tests marked to skip when
  `data/` lacks the DBs.

## Done when

- Spec acceptance criteria 1, 2 and 3 hold on the owner's laptop. Comments hold the
  backtest tables of the v5 step and of v6 (with the calibrator chosen, Decision 17's
  outcome, the chronological row and the reliability bins), the no-demand-ahead check,
  the candidate list for Spring 2027 (with any rows the owner added from it), the
  P1 Y1 `p_full` of the `WCS 210/ASC 200` sections before and after, and the number of
  Spring 2027 sections without history before and after the type aliases.
- If any slot misses v5 by more than 0.01 AUC, the grade features are ported back
  (`g_rel`, `g_n`, `g_course_gpa`, `g_course_fw` with publication lags from
  `evidence/research.md`) and the result is recorded. Don't tune further.
- `make check-fast` green; `uv run --group forecast pytest tests/forecast` green.

## Comments

### v5 reproduction before v6

Each row is in slot order P1 Y3, P1 Y2, P1 Y1, P2 Y4+, P2 Y3, P2 Y2, P2 Y1, P3.
The port used ticket 01 pools and initially omitted grades. The copy-history baseline
is independent of PDF source.

| Test | Run | AUC by slot | Mean AUC | Brier by slot | Mean Brier |
| --- | --- | --- | ---: | --- | ---: |
| Fall 2026 | Research v5 (late PDFs) | .922 .950 .888 .837 .832 .839 .837 .777 | .860 | — | .136 |
| Fall 2026 | Copy history | .8684 .8440 .8074 .7444 .7383 .7388 .7453 .7235 | .7763 | .0504 .1001 .1653 .2244 .2357 .2377 .2416 .2591 | .1893 |
| Fall 2026 | Port, late PDFs | .9730 .9622 .8879 .8334 .8218 .8204 .8213 .7668 | .8608 | .0357 .0639 .1219 .1589 .1685 .1695 .1723 .1981 | .1361 |
| Fall 2026 | Port, point-in-time PDFs | .9801 .9681 .8898 .8327 .8261 .8356 .8341 .7782 | .8681 | .0303 .0556 .1175 .1590 .1661 .1616 .1662 .1966 | .1316 |
| Spring 2026 | Research v5 (late PDFs) | .951 .938 .894 .843 .836 .839 .829 .798 | .866 | — | .134 |
| Spring 2026 | Copy history | .7978 .8172 .7929 .7837 .7763 .7939 .8108 .7656 | .7923 | .0694 .1198 .1661 .2049 .2129 .2071 .1958 .2285 | .1756 |
| Spring 2026 | Port, late PDFs | .9439 .9315 .8879 .8418 .8274 .8295 .8243 .8033 | .8612 | .0413 .0791 .1201 .1591 .1711 .1662 .1706 .1829 | .1363 |
| Spring 2026 | Port, point-in-time PDFs | .9415 .9289 .8849 .8466 .8353 .8364 .8279 .8085 | .8638 | .0434 .0781 .1216 .1577 .1662 .1648 .1687 .1789 | .1349 |

The late-PDF port beat copy history in all slots. Fall 2026 missed the research gate at
P2 Y3, P2 Y2, P2 Y1 and P3. Substituting only frozen pool rows for Fall 2026
gave .9311 .9462 .8793 .8262 .8208 .8257 .8326 .7691. This explains much of the
early-slot difference and improves P2 Y1, but leaves misses at P2 Y4+, P2 Y3
and P2 Y2. Also substituting the research's distinct major-only `p1_pool` and
frozen requisite/priority features gave .9283 .9514 .8847 .8301 .8230 .8322
.8364 .7728. These substitutions were diagnostic only. Decision 7 therefore
restores the four grade features, using the research publication lags.

The grade-restored port passes the one-sided 0.01 AUC gate in every slot and still
beats copy history in all slots. The point-in-time rows below are the Decision 17
reference for v6.

| Test | Run | AUC by slot | Mean AUC | Brier by slot | Mean Brier |
| --- | --- | --- | ---: | --- | ---: |
| Fall 2026 | v5 + grades, late PDFs | .9742 .9598 .8912 .8416 .8360 .8334 .8290 .7773 | .8678 | .0335 .0617 .1192 .1542 .1619 .1643 .1694 .1940 | .1323 |
| Fall 2026 | v5 + grades, point-in-time | .9848 .9667 .8958 .8372 .8337 .8368 .8419 .7783 | .8719 | .0272 .0566 .1172 .1559 .1626 .1626 .1632 .1975 | .1303 |
| Spring 2026 | v5 + grades, late PDFs | .9509 .9344 .8898 .8415 .8263 .8304 .8261 .8051 | .8631 | .0421 .0774 .1208 .1593 .1688 .1652 .1689 .1823 | .1356 |
| Spring 2026 | v5 + grades, point-in-time | .9399 .9285 .8828 .8462 .8336 .8355 .8335 .8097 | .8637 | .0422 .0777 .1219 .1579 .1655 .1642 .1666 .1793 | .1344 |

### v6 decisions on point-in-time PDFs

The calibration comparison cross-fitted each calibrator on course-grouped
out-of-fold ensemble scores. Logistic had lower mean OOF Brier in both directions
with either requisite feature set.

| Held-out term | Counts | Isotonic OOF Brier | Logistic OOF Brier |
| --- | --- | ---: | ---: |
| Fall 2026 | with | .1325 | .1298 |
| Fall 2026 | without | .1322 | .1298 |
| Spring 2026 | with | .1383 | .1368 |
| Spring 2026 | without | .1373 | .1365 |

| Held-out term | Logistic model | AUC by slot | Mean AUC | Brier by slot | Mean Brier |
| --- | --- | --- | ---: | --- | ---: |
| Fall 2026 | With requisite counts | .9834 .9670 .8980 .8371 .8302 .8384 .8377 .7793 | .8714 | .0277 .0563 .1138 .1563 .1656 .1624 .1646 .1937 | .1300 |
| Fall 2026 | Without requisite counts | .9817 .9663 .8964 .8356 .8303 .8412 .8388 .7784 | .8711 | .0281 .0566 .1146 .1571 .1651 .1613 .1644 .1942 | .1302 |
| Spring 2026 | With requisite counts | .9448 .9313 .8842 .8518 .8375 .8374 .8380 .8076 | .8666 | .0412 .0759 .1222 .1551 .1632 .1642 .1651 .1835 | .1338 |
| Spring 2026 | Without requisite counts | .9444 .9318 .8851 .8523 .8371 .8367 .8382 .8083 | .8667 | .0412 .0754 .1221 .1547 .1634 .1645 .1649 .1830 | .1336 |

Decision 20 drops `n_prereq` and `max_prereq_level`. The coarse counts did
not meet the keep rule, with a .0003 AUC loss and .0002 Brier increase on Fall,
and a .0001 AUC gain and .0002 Brier decrease on Spring. The requisite flags
stay. Decision 17 ships ensemble OOF logistic calibration with equivalences and
type aliases. Compared with the grade-restored v5 point-in-time baseline,
mean AUC changes from .8719 to .8711 on Fall and .8637 to .8667 on Spring.
Mean Brier changes from .1303 to .1302 and .1344 to .1336, respectively.

With equivalents held fixed, type aliases reduce Spring 2027 sections without
same-season history from 182 to 108, and sections without any model history from
93 to 66, out of 857. The exact-type v5 port had 181 and 93 respectively before
the equivalents. No new equivalence rows were inferred from the candidate list.

The pool helper now exposes the normalized first-tier fingerprint so equivalent
courses can use the same list-change comparison as ticket 01. The local
Dev-only environment excluded pandas and scikit-learn. It retained pdfplumber,
which is a main dependency per §2 and redesign 28, despite criterion 3's wording.

### Final v6 backtests

The cross-term Spring result is optimistic because Fall 2026 history contains
Spring outcomes. The chronological Spring row trains on Fall 2025 alone.

| PDF set | Training → test | Model | AUC by slot | Mean AUC | Brier by slot | Mean Brier |
| --- | --- | --- | --- | ---: | --- | ---: |
| Point-in-time | Spring 2026 + Fall 2025 → Fall 2026 | Copy history | 0.8864 0.8576 0.8191 0.7649 0.7579 0.7595 0.7625 0.7403 | 0.7935 | 0.0498 0.0983 0.1615 0.2149 0.2264 0.2268 0.2309 0.2491 | 0.1822 |
| Point-in-time | Spring 2026 + Fall 2025 → Fall 2026 | v6 | 0.9817 0.9663 0.8964 0.8356 0.8303 0.8412 0.8388 0.7784 | 0.8711 | 0.0281 0.0566 0.1146 0.1571 0.1651 0.1613 0.1644 0.1942 | 0.1302 |
| Point-in-time | Fall 2026 + Fall 2025 → Spring 2026 | Copy history | 0.7978 0.8172 0.7929 0.7837 0.7763 0.7939 0.8108 0.7656 | 0.7923 | 0.0694 0.1198 0.1661 0.2049 0.2129 0.2071 0.1958 0.2285 | 0.1756 |
| Point-in-time | Fall 2026 + Fall 2025 → Spring 2026 | v6 | 0.9444 0.9318 0.8851 0.8523 0.8371 0.8367 0.8382 0.8083 | 0.8667 | 0.0412 0.0754 0.1221 0.1547 0.1634 0.1645 0.1649 0.1830 | 0.1336 |
| Point-in-time | Fall 2025 → Spring 2026 | Copy history | 0.7978 0.8172 0.7929 0.7837 0.7751 0.7931 0.8123 0.7649 | 0.7921 | 0.0693 0.1194 0.1658 0.2045 0.2125 0.2065 0.1947 0.2279 | 0.1751 |
| Point-in-time | Fall 2025 → Spring 2026 | v6 | 0.9339 0.9155 0.8619 0.8155 0.8057 0.8063 0.8036 0.7669 | 0.8387 | 0.0465 0.0878 0.1335 0.1738 0.1813 0.1803 0.1841 0.2093 | 0.1496 |
| Research | Spring 2026 + Fall 2025 → Fall 2026 | Copy history | 0.8864 0.8576 0.8191 0.7649 0.7579 0.7595 0.7625 0.7403 | 0.7935 | 0.0498 0.0983 0.1615 0.2149 0.2264 0.2268 0.2309 0.2491 | 0.1822 |
| Research | Spring 2026 + Fall 2025 → Fall 2026 | v6 | 0.9781 0.9607 0.8930 0.8383 0.8298 0.8328 0.8320 0.7799 | 0.8681 | 0.0358 0.0627 0.1170 0.1571 0.1666 0.1648 0.1681 0.1932 | 0.1332 |
| Research | Fall 2026 + Fall 2025 → Spring 2026 | Copy history | 0.7978 0.8172 0.7929 0.7837 0.7763 0.7939 0.8108 0.7656 | 0.7923 | 0.0694 0.1198 0.1661 0.2049 0.2129 0.2071 0.1958 0.2285 | 0.1756 |
| Research | Fall 2026 + Fall 2025 → Spring 2026 | v6 | 0.9510 0.9333 0.8879 0.8462 0.8305 0.8372 0.8356 0.8027 | 0.8656 | 0.0402 0.0767 0.1213 0.1587 0.1670 0.1642 0.1662 0.1850 | 0.1349 |
| Research | Fall 2025 → Spring 2026 | Copy history | 0.7978 0.8172 0.7929 0.7837 0.7751 0.7931 0.8123 0.7649 | 0.7921 | 0.0693 0.1194 0.1658 0.2045 0.2125 0.2065 0.1947 0.2279 | 0.1751 |
| Research | Fall 2025 → Spring 2026 | v6 | 0.9241 0.9170 0.8752 0.8180 0.8086 0.8114 0.8137 0.7844 | 0.8441 | 0.0496 0.0834 0.1280 0.1729 0.1797 0.1794 0.1803 0.2033 | 0.1471 |

### Reliability and no eligible demand ahead

Cells are count / mean final probability / observed full rate. The final
column checks zero modeled demand among sections with known priority rules.

**Spring 2026 + Fall 2025 → Fall 2026**

| Slot | 0–0.1 | 0.1–0.25 | 0.25–0.4 | 0.4–0.5 | 0.5–0.6 | 0.6–0.75 | 0.75–0.9 | 0.9–1 | no demand |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P1 Y3 | 800:0.009:0.005 | 34:0.155:0.147 | 9:0.349:0.333 | 9:0.447:0.667 | 22:0.554:0.500 | 30:0.679:0.833 | 27:0.813:0.889 | 2:0.904:0.500 | 341:0.004:0.000 |
| P1 Y2 | 657:0.018:0.009 | 85:0.163:0.165 | 37:0.295:0.459 | 24:0.455:0.542 | 22:0.550:0.636 | 52:0.668:0.788 | 52:0.825:0.942 | 4:0.912:0.750 | 256:0.011:0.004 |
| P1 Y1 | 466:0.030:0.032 | 140:0.162:0.307 | 103:0.318:0.340 | 40:0.453:0.425 | 47:0.546:0.574 | 50:0.676:0.760 | 81:0.832:0.938 | 6:0.911:0.833 | 163:0.027:0.049 |
| P2 Y4+ | 185:0.058:0.032 | 199:0.168:0.156 | 150:0.321:0.327 | 83:0.451:0.530 | 115:0.554:0.557 | 89:0.677:0.517 | 98:0.825:0.898 | 14:0.916:0.929 | 57:0.094:0.140 |
| P2 Y3 | 146:0.059:0.021 | 188:0.170:0.138 | 141:0.325:0.383 | 112:0.453:0.527 | 107:0.552:0.570 | 125:0.667:0.640 | 97:0.826:0.887 | 17:0.919:0.941 | 48:0.088:0.167 |
| P2 Y2 | 103:0.058:0.019 | 189:0.168:0.122 | 119:0.322:0.261 | 104:0.451:0.471 | 107:0.556:0.514 | 166:0.676:0.663 | 107:0.810:0.832 | 38:0.925:0.974 | 48:0.102:0.167 |
| P2 Y1 | 79:0.055:0.025 | 184:0.172:0.103 | 116:0.317:0.284 | 91:0.455:0.440 | 116:0.550:0.517 | 178:0.686:0.596 | 127:0.815:0.866 | 42:0.936:0.976 | 48:0.112:0.146 |
| P3 | 76:0.054:0.026 | 178:0.183:0.298 | 113:0.314:0.336 | 79:0.459:0.367 | 107:0.545:0.505 | 187:0.686:0.578 | 142:0.813:0.831 | 51:0.946:0.980 | 48:0.126:0.146 |

**Fall 2026 + Fall 2025 → Spring 2026**

| Slot | 0–0.1 | 0.1–0.25 | 0.25–0.4 | 0.4–0.5 | 0.5–0.6 | 0.6–0.75 | 0.75–0.9 | 0.9–1 | no demand |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P1 Y3 | 870:0.007:0.017 | 37:0.169:0.324 | 15:0.309:0.533 | 8:0.460:0.250 | 7:0.567:0.571 | 10:0.658:0.600 | 20:0.829:0.550 | 2:0.911:1.000 | 304:0.005:0.000 |
| P1 Y2 | 724:0.022:0.030 | 76:0.152:0.329 | 50:0.311:0.240 | 13:0.460:0.538 | 16:0.548:0.688 | 28:0.674:0.714 | 42:0.821:0.833 | 20:0.936:0.700 | 213:0.013:0.000 |
| P1 Y1 | 522:0.036:0.021 | 104:0.163:0.240 | 73:0.328:0.438 | 49:0.443:0.490 | 35:0.550:0.486 | 54:0.667:0.630 | 84:0.821:0.810 | 48:0.935:0.479 | 90:0.040:0.000 |
| P2 Y4+ | 140:0.070:0.007 | 266:0.160:0.098 | 146:0.319:0.384 | 108:0.445:0.537 | 54:0.556:0.519 | 71:0.663:0.620 | 124:0.840:0.815 | 60:0.933:0.767 | 70:0.094:0.000 |
| P2 Y3 | 111:0.071:0.018 | 233:0.156:0.094 | 144:0.320:0.340 | 107:0.448:0.458 | 86:0.555:0.593 | 91:0.673:0.593 | 101:0.833:0.782 | 96:0.931:0.812 | 70:0.097:0.000 |
| P2 Y2 | 71:0.065:0.000 | 245:0.161:0.122 | 130:0.314:0.346 | 110:0.455:0.445 | 100:0.555:0.650 | 105:0.674:0.514 | 106:0.828:0.849 | 102:0.930:0.882 | 70:0.102:0.000 |
| P2 Y1 | 54:0.059:0.000 | 233:0.166:0.120 | 128:0.316:0.336 | 106:0.451:0.566 | 94:0.549:0.543 | 124:0.675:0.621 | 115:0.823:0.843 | 115:0.933:0.878 | 70:0.106:0.000 |
| P3 | 52:0.058:0.000 | 191:0.167:0.110 | 122:0.315:0.402 | 89:0.455:0.494 | 81:0.556:0.519 | 178:0.678:0.539 | 102:0.831:0.765 | 154:0.946:0.857 | 70:0.108:0.000 |

**Fall 2025 → Spring 2026**

| Slot | 0–0.1 | 0.1–0.25 | 0.25–0.4 | 0.4–0.5 | 0.5–0.6 | 0.6–0.75 | 0.75–0.9 | 0.9–1 | no demand |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P1 Y3 | 864:0.010:0.023 | 42:0.148:0.333 | 13:0.297:0.000 | 5:0.475:0.400 | 5:0.567:0.200 | 9:0.695:0.444 | 29:0.836:0.621 | 2:0.910:0.500 | 304:0.007:0.000 |
| P1 Y2 | 713:0.022:0.041 | 81:0.155:0.272 | 37:0.321:0.405 | 24:0.447:0.375 | 19:0.563:0.316 | 37:0.684:0.595 | 46:0.830:0.804 | 12:0.922:0.500 | 213:0.015:0.000 |
| P1 Y1 | 475:0.039:0.019 | 150:0.162:0.260 | 89:0.327:0.427 | 54:0.448:0.463 | 30:0.543:0.533 | 52:0.691:0.577 | 88:0.841:0.705 | 31:0.918:0.484 | 90:0.028:0.000 |
| P2 Y4+ | 50:0.059:0.000 | 240:0.176:0.079 | 217:0.323:0.300 | 107:0.442:0.439 | 91:0.546:0.538 | 99:0.680:0.545 | 134:0.848:0.746 | 31:0.918:0.839 | 70:0.097:0.000 |
| P2 Y3 | 41:0.057:0.000 | 212:0.177:0.075 | 212:0.323:0.325 | 125:0.446:0.376 | 77:0.559:0.623 | 110:0.677:0.536 | 158:0.846:0.728 | 34:0.916:0.882 | 70:0.102:0.000 |
| P2 Y2 | 37:0.058:0.000 | 185:0.180:0.086 | 209:0.326:0.359 | 137:0.450:0.387 | 76:0.559:0.605 | 125:0.682:0.552 | 166:0.845:0.789 | 34:0.916:0.971 | 70:0.106:0.000 |
| P2 Y1 | 37:0.058:0.000 | 166:0.177:0.102 | 201:0.324:0.368 | 114:0.449:0.482 | 95:0.556:0.537 | 101:0.678:0.564 | 137:0.828:0.723 | 118:0.928:0.881 | 70:0.107:0.000 |
| P3 | 37:0.059:0.000 | 137:0.174:0.124 | 169:0.323:0.361 | 110:0.445:0.436 | 68:0.552:0.588 | 95:0.671:0.547 | 214:0.832:0.603 | 139:0.955:0.827 | 70:0.109:0.000 |

### Spring 2027 candidate list

<details>
<summary>Point-in-time candidate review</summary>

```text
ACCT 201 vs Spring 2025 ACCT 201: first tier ([4], ['major', 'school']) -> ([1], ['major'])
ACCT 201 vs Spring 2026 ACCT 201: first tier ([], ['major']) -> ([1], ['major'])
ANT 214/SOC 214 vs Spring 2025 ANT 214: first tier ([3, 4, 5], ['major']) -> ([3, 4, 5], ['major', 'school'])
ANT 214/SOC 214 vs Fall 2025 ANT 214: first tier ([3, 4, 5], ['major']) -> ([3, 4, 5], ['major', 'school'])
ANT 214/SOC 214 vs Spring 2026 ANT 214: first tier ([3, 4, 5], ['major']) -> ([3, 4, 5], ['major', 'school'])
ANT 214/SOC 214 vs Fall 2026 ANT 214: first tier ([3, 4, 5], ['major']) -> ([3, 4, 5], ['major', 'school'])
ANT 285/SOC 212 vs Fall 2025 ANT 285: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
ANT 285/SOC 212 vs Fall 2026 ANT 285: first tier ([2, 3], ['major']) -> ([], ['major'])
ANT 400 vs Fall 2026 ANT 400: seats 20 -> 5
ANT 499 vs Spring 2025 ANT 499: seats 25 -> 5
ANT 499 vs Spring 2026 ANT 499: seats 25 -> 5
ANT 499 vs Spring 2026 ANT 499: first tier ([], ['major']) -> ([], [])
BBA 201 vs Spring 2026 BBA 201: seats 1 -> 25
BBA 201 vs Spring 2026 BBA 201: first tier ([3, 4], ['major']) -> ([1], ['major'])
BBA 203 vs Spring 2026 BBA 203: seats 7 -> 25
BBA 203 vs Spring 2026 BBA 203: first tier ([2, 3, 4], ['major']) -> ([2], ['major'])
BBA 209 vs Spring 2026 BBA 209: seats 7 -> 25
BBA 209 vs Spring 2026 BBA 209: first tier ([2, 3, 4], ['major']) -> ([2], ['major'])
BBA 240 vs Spring 2026 BBA 240: seats 1 -> 25
BBA 240 vs Spring 2026 BBA 240: first tier ([3, 4], ['major']) -> ([1], ['major'])
BBA 260 vs Spring 2026 BBA 260: seats 7 -> 25
BBA 260 vs Spring 2026 BBA 260: first tier ([2, 3, 4], ['major']) -> ([2], ['major'])
BIOL 101 vs Spring 2025 BIOL 101: seats 110 -> 375
BIOL 101 vs Spring 2025 BIOL 101: first tier ([], ['major', 'school']) -> ([], ['school'])
BIOL 101 vs Fall 2025 BIOL 101: first tier ([5], ['major', 'school']) -> ([], ['school'])
BIOL 101 vs Spring 2026 BIOL 101: first tier ([5], ['major', 'school']) -> ([], ['school'])
BIOL 101 vs Fall 2026 BIOL 101: first tier ([5], ['major', 'school']) -> ([], ['school'])
BIOL 110 vs Spring 2025 BIOL 110: first tier ([1, 2], ['major']) -> ([1], ['major', 'school'])
BIOL 110 vs Fall 2025 BIOL 110: first tier ([2], ['major', 'school']) -> ([1], ['major', 'school'])
BIOL 110 vs Spring 2026 BIOL 110: first tier ([1, 2], ['major', 'school']) -> ([1], ['major', 'school'])
BIOL 110 vs Fall 2026 BIOL 110: seats 30 -> 100
BIOL 110 vs Fall 2026 BIOL 110: first tier ([2], ['major', 'school']) -> ([1], ['major', 'school'])
BIOL 110L vs Spring 2025 BIOL 110L: first tier ([1, 2], ['major']) -> ([1], ['major', 'school'])
BIOL 110L vs Fall 2025 BIOL 110L: seats 20 -> 96
BIOL 110L vs Fall 2025 BIOL 110L: first tier ([2], ['major', 'school']) -> ([1], ['major', 'school'])
BIOL 110L vs Spring 2026 BIOL 110L: first tier ([1, 2], ['major']) -> ([1], ['major', 'school'])
BIOL 120 vs Spring 2025 BIOL 120: first tier ([1, 2], ['major']) -> ([2, 3], ['major', 'school'])
BIOL 120 vs Fall 2025 BIOL 120: first tier ([2], ['major', 'school']) -> ([2, 3], ['major', 'school'])
BIOL 120 vs Spring 2026 BIOL 120: first tier ([1, 2], ['major', 'school']) -> ([2, 3], ['major', 'school'])
BIOL 120 vs Fall 2026 BIOL 120: first tier ([2, 3, 4], ['major', 'school']) -> ([2, 3], ['major', 'school'])
BIOL 230 vs Spring 2025 BIOL 230: first tier ([2], ['major']) -> ([2, 3], ['major', 'school'])
BIOL 230 vs Fall 2025 BIOL 230: first tier ([2], ['major']) -> ([2, 3], ['major', 'school'])
BIOL 230 vs Spring 2026 BIOL 230: first tier ([2], ['major']) -> ([2, 3], ['major', 'school'])
BIOL 230 vs Fall 2026 BIOL 230: first tier ([], ['major']) -> ([2, 3], ['major', 'school'])
BIOL 301 vs Spring 2025 BIOL 301: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 301 vs Fall 2025 BIOL 301: first tier ([2, 3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 301 vs Spring 2026 BIOL 301: first tier ([2, 3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 301 vs Fall 2026 BIOL 301: first tier ([2, 3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 301L vs Spring 2025 BIOL 301L: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 301L vs Spring 2026 BIOL 301L: first tier ([2, 3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 305 vs Spring 2025 BIOL 305: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 305 vs Fall 2025 BIOL 305: first tier ([2, 3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 305 vs Spring 2026 BIOL 305: first tier ([2, 3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 305 vs Fall 2026 BIOL 305: first tier ([3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 305L vs Spring 2025 BIOL 305L: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 305L vs Fall 2025 BIOL 305L: first tier ([2, 3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 305L vs Spring 2026 BIOL 305L: first tier ([2, 3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 305L vs Fall 2026 BIOL 305L: first tier ([4], ['major']) -> ([4, 5], ['major'])
BIOL 310 vs Spring 2025 BIOL 310: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 310 vs Fall 2025 BIOL 310: first tier ([2, 3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 310 vs Spring 2026 BIOL 310: first tier ([2, 3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 310 vs Fall 2026 BIOL 310: first tier ([3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 321 vs Spring 2025 BIOL 321: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 321 vs Fall 2025 BIOL 321: first tier ([2, 3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 321 vs Spring 2026 BIOL 321: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 321 vs Fall 2026 BIOL 321: first tier ([3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 331 vs Spring 2025 BIOL 331: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 331 vs Spring 2026 BIOL 331: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 341 vs Spring 2025 BIOL 341: first tier ([3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 341 vs Fall 2025 BIOL 341: first tier ([2], ['major']) -> ([4, 5], ['major'])
BIOL 341 vs Spring 2026 BIOL 341: first tier ([2, 3, 5], ['major']) -> ([4, 5], ['major'])
BIOL 341 vs Fall 2026 BIOL 341: first tier ([3, 4], ['major']) -> ([4, 5], ['major'])
BIOL 355 vs Spring 2025 BIOL 355: first tier ([3, 5], ['major']) -> ([3], ['major'])
BIOL 355 vs Fall 2025 BIOL 355: first tier ([3, 4], ['major']) -> ([3], ['major'])
BIOL 355 vs Spring 2026 BIOL 355: first tier ([3, 5], ['major']) -> ([3], ['major'])
BIOL 355 vs Fall 2026 BIOL 355: first tier ([3, 4], ['major', 'school']) -> ([3], ['major'])
BIOL 370 vs Spring 2025 BIOL 370: first tier ([3, 5], ['major']) -> ([3], ['major'])
BIOL 370 vs Fall 2025 BIOL 370: first tier ([2, 3, 4], ['major']) -> ([3], ['major'])
BIOL 370 vs Spring 2026 BIOL 370: first tier ([3, 5], ['major']) -> ([3], ['major'])
BIOL 370 vs Fall 2026 BIOL 370: first tier ([3, 4], ['major']) -> ([3], ['major'])
BIOL 370L vs Spring 2025 BIOL 370L: first tier ([3, 5], ['major']) -> ([3], ['major'])
BIOL 471 vs Spring 2026 BIOL 471: first tier ([3, 4, 5], ['major']) -> ([4, 5], ['major'])
BIOL 471L vs Spring 2026 BIOL 471L: first tier ([3, 4, 5], ['major']) -> ([4, 5], ['major'])
BIOL 481 vs Spring 2026 BIOL 481: first tier ([3, 4, 5], ['major']) -> ([4, 5], ['major'])
BIOL 491 vs Fall 2025 BIOL 491: seats 1 -> 27
BIOL 491 vs Spring 2026 BIOL 491: first tier ([4, 5], ['major']) -> ([], [])
BIOL 492 vs Spring 2025 BIOL 492: first tier ([4, 5], ['major']) -> ([], [])
BIOL 492 vs Spring 2026 BIOL 492: first tier ([4, 5], ['major']) -> ([], [])
BUS 101 vs Spring 2025 BUS 101: first tier ([2, 3, 4, 5], ['major', 'school']) -> ([], ['major'])
BUS 101 vs Fall 2025 BUS 101: first tier ([2, 3, 4, 5], ['major', 'school']) -> ([], ['major'])
BUS 101 vs Spring 2026 BUS 101: first tier ([], ['major', 'school']) -> ([], ['major'])
BUS 101 vs Fall 2026 BUS 101: first tier ([1], ['major']) -> ([], ['major'])
BUS 420 vs Spring 2025 BUS 420: first tier ([4], ['school']) -> ([1], ['major'])
BUS 420 vs Spring 2026 BUS 420: first tier ([], ['major']) -> ([1], ['major'])
CEE 350 vs Spring 2025 CEE 350: seats 80 -> 20
CEE 400 vs Spring 2025 CEE 400: first tier ([3, 4], ['major']) -> ([4], ['major'])
CEE 458 vs Spring 2025 CEE 458: seats 80 -> 20
CEE 466 vs Spring 2025 CEE 466: seats 80 -> 20
CHEM 100 vs Fall 2025 CHEM 100: first tier ([4, 5], ['school']) -> ([5], ['major', 'school'])
CHEM 101 vs Spring 2025 CHEM 101: seats 52 -> 160
CHEM 101 vs Fall 2025 CHEM 101: first tier ([], ['major']) -> ([], ['major', 'school'])
CHEM 101 vs Fall 2026 CHEM 101: first tier ([], ['major']) -> ([], ['major', 'school'])
CHEM 102 vs Fall 2025 CHEM 102: seats 20 -> 192
CHEM 102 vs Fall 2026 CHEM 102: seats 50 -> 192
CHEM 105 vs Spring 2025 CHEM 105: first tier ([], ['major', 'school']) -> ([5], ['major', 'school'])
CHEM 105 vs Spring 2026 CHEM 105: first tier ([], ['major', 'school']) -> ([5], ['major', 'school'])
CHEM 212 vs Fall 2026 CHEM 212: seats 24 -> 80
CHME 403 vs Spring 2025 CHME 403: first tier ([4], ['major']) -> ([4, 5], ['major'])
CHME 403 vs Spring 2026 CHME 403: first tier ([4], ['major']) -> ([4, 5], ['major'])
CHME 421 vs Spring 2025 CHME 421: first tier ([4], ['major']) -> ([4, 5], ['major'])
CHME 421 vs Spring 2026 CHME 421: first tier ([4], ['major']) -> ([4, 5], ['major'])
CHME 454 vs Spring 2025 CHME 454: first tier ([4], ['major']) -> ([4, 5], ['major'])
CHME 454 vs Spring 2026 CHME 454: first tier ([4], ['major']) -> ([4, 5], ['major'])
CHME 461 vs Spring 2025 CHME 461: first tier ([4], ['major']) -> ([4, 5], ['major'])
CHME 461 vs Spring 2026 CHME 461: first tier ([4], ['major']) -> ([4, 5], ['major'])
CSCI 111 vs Spring 2025 CSCI 111: first tier ([], ['major', 'school']) -> ([4, 5], ['school'])
CSCI 111 vs Fall 2025 CSCI 111: first tier ([], ['school']) -> ([4, 5], ['school'])
CSCI 111 vs Spring 2026 CSCI 111: first tier ([], ['major', 'school']) -> ([4, 5], ['school'])
CSCI 115 vs Fall 2026 CSCI 115: first tier ([2, 3, 4], ['major', 'school']) -> ([], ['major', 'school'])
CSCI 151 vs Spring 2025 CSCI 151: first tier ([], ['major', 'school']) -> ([], ['major'])
CSCI 399 vs Spring 2025 CSCI 399: seats 8 -> 50
CSCI 436 vs Fall 2026 CSCI 436: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
CSCI 438 vs Fall 2026 CSCI 438: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
CSCI 462 vs Spring 2025 CSCI 462: first tier ([], ['major']) -> ([3, 4, 5], ['major', 'school'])
CSCI 462 vs Spring 2026 CSCI 462: first tier ([], ['major']) -> ([3, 4, 5], ['major', 'school'])
ECON 101 vs Spring 2025 ECON 101: first tier ([5], ['school']) -> ([], ['school'])
ECON 101 vs Fall 2025 ECON 101: first tier ([5], ['major', 'school']) -> ([], ['school'])
ECON 101 vs Spring 2026 ECON 101: first tier ([5], ['school']) -> ([], ['school'])
ECON 101 vs Fall 2026 ECON 101: first tier ([], ['major']) -> ([], ['school'])
ECON 102 vs Spring 2025 ECON 102: first tier ([5], ['major', 'school']) -> ([], ['school'])
ECON 102 vs Fall 2025 ECON 102: first tier ([5], ['school']) -> ([], ['school'])
ECON 102 vs Spring 2026 ECON 102: first tier ([5], ['school']) -> ([], ['school'])
ECON 102 vs Fall 2026 ECON 102: first tier ([], ['major']) -> ([], ['school'])
ECON 201 vs Spring 2025 ECON 201: seats 80 -> 280
ECON 201 vs Spring 2026 ECON 201: seats 40 -> 280
ECON 211 vs Fall 2025 ECON 211: seats 270 -> 50
ECON 211 vs Fall 2026 ECON 211: seats 260 -> 50
ECON 300 vs Spring 2025 ECON 300: seats 25 -> 5
ECON 300 vs Fall 2025 ECON 300: seats 40 -> 5
ECON 300 vs Spring 2026 ECON 300: seats 30 -> 5
ECON 300 vs Fall 2026 ECON 300: seats 20 -> 5
ECON 301 vs Fall 2025 ECON 301: seats 270 -> 50
ECON 301 vs Fall 2026 ECON 301: seats 280 -> 50
ECON 305 vs Spring 2025 ECON 305: first tier ([3, 5], ['major', 'school']) -> ([3, 5], ['major'])
ECON 305 vs Fall 2025 ECON 305: first tier ([3, 5], ['major', 'school']) -> ([3, 5], ['major'])
ECON 319 vs Spring 2025 ECON 319: first tier ([3, 5], ['major', 'school']) -> ([3, 5], ['major'])
ECON 319 vs Spring 2026 ECON 319: first tier ([3, 5], ['major', 'school']) -> ([3, 5], ['major'])
ECON 335 vs Spring 2025 ECON 335: first tier ([], []) -> ([3, 5], ['major'])
ECON 335 vs Spring 2026 ECON 335: first tier ([3, 5], ['major', 'school']) -> ([3, 5], ['major'])
ECON 400 vs Spring 2025 ECON 400: seats 25 -> 5
ECON 400 vs Fall 2025 ECON 400: seats 30 -> 5
ECON 400 vs Spring 2026 ECON 400: seats 20 -> 5
ECON 400 vs Fall 2026 ECON 400: seats 20 -> 5
ELCE 352 vs Spring 2025 ELCE 352: first tier ([4], ['major']) -> ([3], ['major'])
ELCE 355 vs Fall 2025 ELCE 355: first tier ([4], ['major']) -> ([4, 5], ['major'])
ELCE 469 vs Spring 2025 ELCE 469: first tier ([4], ['major']) -> ([5], ['major'])
ELCE 486 vs Spring 2025 ELCE 486: first tier ([5], ['major']) -> ([4, 5], ['major'])
ELCE 486 vs Spring 2026 ELCE 486: first tier ([4], ['major']) -> ([4, 5], ['major'])
ENG 101 vs Fall 2025 ENG 101: seats 520 -> 62
ENG 101 vs Fall 2025 ENG 101: first tier ([1], ['major']) -> ([], ['major'])
ENG 101 vs Spring 2026 ENG 101: first tier ([], ['school']) -> ([], ['major'])
ENG 101 vs Fall 2026 ENG 101: seats 312 -> 62
ENG 101 vs Fall 2026 ENG 101: first tier ([1], ['major']) -> ([], ['major'])
ENG 400 vs Spring 2025 ENG 400: first tier ([4], ['major']) -> ([4, 5], ['major'])
ENG 400 vs Fall 2025 ENG 400: first tier ([4], ['major']) -> ([4, 5], ['major'])
ENG 400 vs Spring 2026 ENG 400: first tier ([4], ['major']) -> ([4, 5], ['major'])
ENG 400 vs Fall 2026 ENG 400: first tier ([4], ['major']) -> ([4, 5], ['major'])
FIN 201 vs Spring 2025 FIN 201: first tier ([4], ['major', 'school']) -> ([1], ['major'])
FIN 201 vs Spring 2026 FIN 201: first tier ([], ['major']) -> ([1], ['major'])
GEOL 101 vs Spring 2025 GEOL 101: first tier ([1], ['school']) -> ([1, 2], ['major'])
GEOL 101 vs Spring 2026 GEOL 101: first tier ([1, 2], ['school']) -> ([1, 2], ['major'])
GEOL 205 vs Spring 2025 GEOL 205: first tier ([2], ['major']) -> ([2, 3], ['major'])
GEOL 309 vs Spring 2025 GEOL 309: first tier ([3, 4], ['major']) -> ([3], ['major'])
GEOL 405 vs Spring 2025 GEOL 405: seats 4 -> 25
HST 100 vs Fall 2026 HST 100: first tier ([4, 5], ['major', 'school']) -> ([4, 5], ['school'])
HST 274/WLL 274 vs Spring 2025 HST 274: first tier ([], ['major']) -> ([2], ['major'])
HST 274/WLL 274 vs Fall 2025 HST 274: first tier ([], ['major']) -> ([2], ['major'])
HST 274/WLL 274 vs Spring 2026 HST 274: first tier ([], ['major']) -> ([2], ['major'])
HST 274/WLL 274 vs Fall 2026 HST 274: first tier ([], ['major', 'school']) -> ([2], ['major'])
HST 400 vs Spring 2025 HST 400: seats 1 -> 5
KAZ 201 vs Spring 2025 KAZ 201: first tier ([1, 4, 5], ['major', 'school']) -> ([4], ['school'])
KAZ 201 vs Fall 2025 KAZ 201: first tier ([1], ['major', 'school']) -> ([4], ['school'])
KAZ 201 vs Spring 2026 KAZ 201: first tier ([1, 2], ['major', 'school']) -> ([4], ['school'])
KAZ 201 vs Fall 2026 KAZ 201: first tier ([1], ['school']) -> ([4], ['school'])
KAZ 202 vs Spring 2025 KAZ 202: first tier ([1, 4, 5], ['major', 'school']) -> ([4], ['school'])
KAZ 202 vs Fall 2025 KAZ 202: first tier ([1], ['major', 'school']) -> ([4], ['school'])
KAZ 202 vs Spring 2026 KAZ 202: first tier ([1, 2], ['major', 'school']) -> ([4], ['school'])
KAZ 202 vs Fall 2026 KAZ 202: first tier ([1], ['school']) -> ([4], ['school'])
KAZ 300 vs Spring 2025 KAZ 300: seats 30 -> 450
KAZ 300 vs Spring 2025 KAZ 300: first tier ([1, 2, 3, 5], ['major', 'school']) -> ([2], ['school'])
KAZ 300 vs Fall 2025 KAZ 300: first tier ([], []) -> ([2], ['school'])
KAZ 300 vs Spring 2026 KAZ 300: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([2], ['school'])
KAZ 300 vs Fall 2026 KAZ 300: first tier ([1], ['school']) -> ([2], ['school'])
KAZ 304 vs Fall 2026 KAZ 304: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([3], ['school'])
KAZ 312 vs Spring 2025 KAZ 312: first tier ([1, 2, 3, 5], ['major', 'school']) -> ([1], ['school'])
KAZ 312 vs Spring 2026 KAZ 312: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([1], ['school'])
KAZ 312 vs Fall 2026 KAZ 312: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([1], ['school'])
KAZ 313 vs Spring 2025 KAZ 313: first tier ([1, 2, 3, 5], ['major', 'school']) -> ([1], ['school'])
KAZ 313 vs Fall 2025 KAZ 313: first tier ([1, 2, 3, 4], ['major']) -> ([1], ['school'])
KAZ 313 vs Spring 2026 KAZ 313: first tier ([1, 2, 3], ['major', 'school']) -> ([1], ['school'])
KAZ 313 vs Fall 2026 KAZ 313: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([1], ['school'])
KAZ 349 vs Spring 2025 KAZ 349: first tier ([1, 2, 3, 5], ['major', 'school']) -> ([3], ['school'])
KAZ 349 vs Fall 2025 KAZ 349: first tier ([1, 2, 3, 4], ['major']) -> ([3], ['school'])
KAZ 349 vs Spring 2026 KAZ 349: first tier ([1, 2, 3], ['major', 'school']) -> ([3], ['school'])
KAZ 350 vs Spring 2025 KAZ 350: seats 120 -> 30
KAZ 350 vs Spring 2025 KAZ 350: first tier ([1, 2, 3, 5], ['major', 'school']) -> ([4], ['school'])
KAZ 350 vs Fall 2025 KAZ 350: seats 120 -> 30
KAZ 350 vs Fall 2025 KAZ 350: first tier ([1, 2, 3, 4], ['major']) -> ([4], ['school'])
KAZ 350 vs Spring 2026 KAZ 350: seats 120 -> 30
KAZ 350 vs Spring 2026 KAZ 350: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([4], ['school'])
KAZ 350 vs Fall 2026 KAZ 350: seats 120 -> 30
KAZ 350 vs Fall 2026 KAZ 350: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([4], ['school'])
KAZ 356 vs Fall 2025 KAZ 356: first tier ([1, 2, 3, 4], ['major']) -> ([2], ['school'])
KAZ 356 vs Spring 2026 KAZ 356: first tier ([1, 2, 3], ['major', 'school']) -> ([2], ['school'])
KAZ 357 vs Spring 2025 KAZ 357: first tier ([1, 2, 3, 5], ['major', 'school']) -> ([4], ['school'])
KAZ 357 vs Fall 2025 KAZ 357: first tier ([1, 2, 3, 4], ['major']) -> ([4], ['school'])
KAZ 357 vs Spring 2026 KAZ 357: first tier ([1, 2, 3], ['major', 'school']) -> ([4], ['school'])
KAZ 357 vs Fall 2026 KAZ 357: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([4], ['school'])
KAZ 359 vs Spring 2025 KAZ 359: first tier ([1, 2, 3, 5], ['major', 'school']) -> ([], ['school'])
KAZ 359 vs Fall 2025 KAZ 359: first tier ([1, 2, 3, 4], ['major']) -> ([], ['school'])
KAZ 359 vs Spring 2026 KAZ 359: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([], ['school'])
KAZ 359 vs Fall 2026 KAZ 359: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([], ['school'])
KAZ 363 vs Fall 2025 KAZ 363: first tier ([1, 2, 3, 4], ['major']) -> ([3], ['school'])
KAZ 363 vs Fall 2026 KAZ 363: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([3], ['school'])
KAZ 371 vs Spring 2025 KAZ 371: first tier ([1, 4, 5], ['major', 'school']) -> ([3], ['school'])
KAZ 371 vs Fall 2025 KAZ 371: first tier ([2, 4], ['major']) -> ([3], ['school'])
KAZ 371 vs Spring 2026 KAZ 371: first tier ([1, 2, 3], ['major', 'school']) -> ([3], ['school'])
KAZ 371 vs Fall 2026 KAZ 371: first tier ([2, 4], ['major']) -> ([3], ['school'])
KAZ 372 vs Spring 2025 KAZ 372: first tier ([1, 4, 5], ['major', 'school']) -> ([4], ['school'])
KAZ 372 vs Fall 2025 KAZ 372: first tier ([2, 4], ['major']) -> ([4], ['school'])
KAZ 372 vs Spring 2026 KAZ 372: first tier ([1, 2, 3], ['major', 'school']) -> ([4], ['school'])
KAZ 373 vs Spring 2025 KAZ 373: first tier ([1, 4, 5], ['major', 'school']) -> ([4], ['school'])
KAZ 373 vs Fall 2025 KAZ 373: first tier ([2, 4], ['major']) -> ([4], ['school'])
KAZ 373 vs Spring 2026 KAZ 373: first tier ([1, 2, 3], ['major', 'school']) -> ([4], ['school'])
KAZ 373 vs Fall 2026 KAZ 373: first tier ([2, 4], ['major', 'school']) -> ([4], ['school'])
KAZ 374 vs Spring 2025 KAZ 374: first tier ([1, 4, 5], ['major', 'school']) -> ([], ['major'])
KAZ 374 vs Fall 2025 KAZ 374: first tier ([2, 4], ['major']) -> ([], ['major'])
KAZ 374 vs Spring 2026 KAZ 374: first tier ([1, 2, 3], ['major', 'school']) -> ([], ['major'])
KAZ 374 vs Fall 2026 KAZ 374: first tier ([2, 4], ['major', 'school']) -> ([], ['major'])
KAZ 376 vs Spring 2025 KAZ 376: first tier ([1, 4, 5], ['major', 'school']) -> ([1], ['school'])
KAZ 376 vs Fall 2025 KAZ 376: first tier ([2, 4], ['major']) -> ([1], ['school'])
KAZ 376 vs Spring 2026 KAZ 376: first tier ([1, 2, 3], ['major', 'school']) -> ([1], ['school'])
KAZ 376 vs Fall 2026 KAZ 376: first tier ([2, 4], ['major', 'school']) -> ([1], ['school'])
KAZ 377 vs Spring 2025 KAZ 377: first tier ([1, 4, 5], ['major', 'school']) -> ([1], ['school'])
KAZ 377 vs Fall 2025 KAZ 377: first tier ([2, 4], ['major']) -> ([1], ['school'])
KAZ 377 vs Spring 2026 KAZ 377: first tier ([1, 2, 3], ['major', 'school']) -> ([1], ['school'])
KAZ 378 vs Spring 2025 KAZ 378: first tier ([1, 4, 5], ['major', 'school']) -> ([4], ['school'])
KAZ 378 vs Fall 2025 KAZ 378: first tier ([2, 4], ['major']) -> ([4], ['school'])
KAZ 378 vs Spring 2026 KAZ 378: first tier ([1, 2, 3], ['major', 'school']) -> ([4], ['school'])
KAZ 378 vs Fall 2026 KAZ 378: first tier ([2, 4], ['major', 'school']) -> ([4], ['school'])
KAZ 379 vs Spring 2026 KAZ 379: first tier ([1, 2, 3, 4], ['major', 'school']) -> ([1], ['school'])
KAZ 379 vs Fall 2026 KAZ 379: first tier ([2, 4], ['major', 'school']) -> ([1], ['school'])
KAZ 412 vs Spring 2026 KAZ 412: first tier ([4], ['school']) -> ([2], ['school'])
LING 131 vs Spring 2025 LING 131: first tier ([2], ['major', 'school']) -> ([], ['major', 'school'])
LING 131 vs Fall 2025 LING 131: first tier ([2], ['major', 'school']) -> ([], ['major', 'school'])
LING 131 vs Fall 2026 LING 131: first tier ([1], ['major', 'school']) -> ([], ['major', 'school'])
LING 140 vs Spring 2025 LING 140: first tier ([2], ['major', 'school']) -> ([4], ['school'])
LING 140 vs Spring 2026 LING 140: first tier ([1, 2, 3], ['major', 'school']) -> ([4], ['school'])
LING 271 vs Spring 2025 LING 271: first tier ([2], ['major', 'school']) -> ([2], ['major'])
LING 273 vs Spring 2026 LING 273: first tier ([2], ['major']) -> ([], ['major'])
LING 273 vs Fall 2026 LING 273: first tier ([2], ['major']) -> ([], ['major'])
LING 371 vs Fall 2026 LING 371: seats 17 -> 5
MATH 109 vs Spring 2025 MATH 109: first tier ([5], ['major', 'school']) -> ([], ['school'])
MATH 109 vs Spring 2026 MATH 109: first tier ([5], ['major', 'school']) -> ([], ['school'])
MATH 161 vs Spring 2025 MATH 161: first tier ([5], ['major', 'school']) -> ([1], ['major', 'school'])
MATH 161 vs Fall 2025 MATH 161: seats 2000 -> 600
MATH 161 vs Fall 2025 MATH 161: first tier ([], ['major', 'school']) -> ([1], ['major', 'school'])
MATH 161 vs Spring 2026 MATH 161: first tier ([1, 5], ['major', 'school']) -> ([1], ['major', 'school'])
MATH 161 vs Fall 2026 MATH 161: seats 2040 -> 600
MATH 161 vs Fall 2026 MATH 161: first tier ([], ['major', 'school']) -> ([1], ['major', 'school'])
MATH 162 vs Spring 2025 MATH 162: first tier ([5], ['major', 'school']) -> ([], ['major', 'school'])
MATH 162 vs Fall 2025 MATH 162: seats 180 -> 1800
MATH 162 vs Fall 2025 MATH 162: first tier ([5], ['major', 'school']) -> ([], ['major', 'school'])
MATH 162 vs Spring 2026 MATH 162: first tier ([5], ['major', 'school']) -> ([], ['major', 'school'])
MATH 162 vs Fall 2026 MATH 162: seats 120 -> 1800
MATH 162 vs Fall 2026 MATH 162: first tier ([5], ['major', 'school']) -> ([], ['major', 'school'])
MATH 251 vs Spring 2026 MATH 251: first tier ([2], ['major']) -> ([], ['major'])
MATH 263 vs Fall 2025 MATH 263: seats 374 -> 120
MATH 273 vs Spring 2025 MATH 273: first tier ([2], ['major']) -> ([], ['major', 'school'])
MATH 273 vs Fall 2025 MATH 273: first tier ([], ['major']) -> ([], ['major', 'school'])
MATH 273 vs Spring 2026 MATH 273: first tier ([2], ['major']) -> ([], ['major', 'school'])
MATH 273 vs Fall 2026 MATH 273: first tier ([], ['major']) -> ([], ['major', 'school'])
MATH 302 vs Spring 2026 MATH 302: first tier ([3, 4], ['major']) -> ([], ['major'])
MATH 302 vs Fall 2026 MATH 302: first tier ([], []) -> ([], ['major'])
MATH 310 vs Spring 2025 MATH 310: first tier ([2], ['major']) -> ([], ['major'])
MATH 310 vs Spring 2026 MATH 310: first tier ([2], ['major']) -> ([], ['major'])
MATH 321 vs Spring 2025 MATH 321: first tier ([], ['major']) -> ([], ['school'])
MATH 321 vs Fall 2025 MATH 321: first tier ([], ['major']) -> ([], ['school'])
MATH 321 vs Spring 2026 MATH 321: first tier ([], ['major']) -> ([], ['school'])
MATH 321 vs Fall 2026 MATH 321: first tier ([], ['major']) -> ([], ['school'])
MATH 322 vs Spring 2026 MATH 322: first tier ([3, 4], ['major']) -> ([], ['major'])
MATH 351 vs Spring 2026 MATH 351: first tier ([3, 4], ['major']) -> ([], ['major'])
MATH 361 vs Spring 2026 MATH 361: first tier ([3, 4], ['major']) -> ([], ['major'])
MATH 412 vs Spring 2025 MATH 412: first tier ([], []) -> ([], ['major'])
MATH 471 vs Spring 2025 MATH 471: first tier ([], []) -> ([], ['major'])
MATH 499 vs Spring 2025 MATH 499: first tier ([], []) -> ([4], ['major'])
MATH 499 vs Spring 2026 MATH 499: first tier ([], []) -> ([4], ['major'])
MINE 201 vs Spring 2025 MINE 201: seats 24 -> 88
MINE 201 vs Spring 2025 MINE 201: first tier ([2], ['major']) -> ([2, 3], ['major'])
MINE 304 vs Spring 2025 MINE 304: seats 20 -> 4
MINE 404 vs Spring 2025 MINE 404: seats 10 -> 36
MINE 490 vs Spring 2025 MINE 490: seats 10 -> 36
NUR 305 vs Spring 2025 NUR 305: first tier ([], []) -> ([1], ['major'])
NUR 306 vs Spring 2025 NUR 306: first tier ([], []) -> ([1], ['major'])
NUR 307 vs Spring 2025 NUR 307: first tier ([], []) -> ([1], ['major'])
NUR 402 vs Spring 2025 NUR 402: first tier ([], []) -> ([2], ['major'])
NUR 405 vs Spring 2025 NUR 405: first tier ([], []) -> ([2], ['major'])
NUR 406.2 vs Spring 2025 NUR 406.2: seats 25 -> 82
NUR 406.2 vs Spring 2025 NUR 406.2: first tier ([], []) -> ([2], ['major'])
NUR 407 vs Spring 2025 NUR 407: first tier ([], []) -> ([2], ['major'])
NUR 415C vs Spring 2025 NUR 415C: first tier ([], []) -> ([4], ['major'])
NUR 422 vs Spring 2025 NUR 422: first tier ([], []) -> ([4], ['major'])
NUSM 301 vs Fall 2025 NUSM 301: first tier ([3], ['major']) -> ([2], ['major'])
NUSM 301 vs Fall 2026 NUSM 301: first tier ([3], ['major']) -> ([2], ['major'])
NUSM 303 vs Fall 2025 NUSM 303: first tier ([3], ['major']) -> ([2], ['major'])
NUSM 303 vs Fall 2026 NUSM 303: first tier ([3], ['major']) -> ([2], ['major'])
PETE 305 vs Spring 2025 PETE 305: first tier ([3], ['major']) -> ([3, 4, 5], ['major'])
PETE 306 vs Spring 2025 PETE 306: first tier ([3], ['major']) -> ([3, 4, 5], ['major'])
PETE 306 vs Spring 2026 PETE 306: first tier ([3, 4], ['major']) -> ([3, 4, 5], ['major'])
PETE 307 vs Spring 2025 PETE 307: first tier ([3], ['major']) -> ([3, 4, 5], ['major'])
PETE 307 vs Spring 2026 PETE 307: first tier ([3, 4], ['major']) -> ([3, 4, 5], ['major'])
PETE 311 vs Spring 2025 PETE 311: first tier ([3], ['major']) -> ([3, 4, 5], ['major'])
PETE 311 vs Spring 2026 PETE 311: first tier ([3, 4], ['major']) -> ([3, 4, 5], ['major'])
PETE 404 vs Spring 2025 PETE 404: first tier ([4], ['major']) -> ([4, 5], ['major'])
PETE 404 vs Spring 2026 PETE 404: first tier ([4], ['major']) -> ([4, 5], ['major'])
PETE 407 vs Spring 2025 PETE 407: first tier ([4], ['major']) -> ([4, 5], ['major'])
PHIL 210 vs Spring 2026 PHIL 210: first tier ([3, 4, 5], ['school']) -> ([3, 4, 5], ['major', 'school'])
PHYS 161 vs Spring 2025 PHYS 161: first tier ([1], ['major', 'school']) -> ([1, 2], ['major', 'school'])
PHYS 161 vs Fall 2025 PHYS 161: seats 2612 -> 720
PHYS 161 vs Fall 2025 PHYS 161: first tier ([1], ['major', 'school']) -> ([1, 2], ['major', 'school'])
PHYS 161 vs Fall 2026 PHYS 161: seats 2938 -> 720
PHYS 161 vs Fall 2026 PHYS 161: first tier ([1], ['major', 'school']) -> ([1, 2], ['major', 'school'])
PHYS 162 vs Spring 2026 PHYS 162: first tier ([1, 2], ['major', 'school']) -> ([1], ['major', 'school'])
PHYS 202 vs Spring 2025 PHYS 202: first tier ([5], ['major', 'school']) -> ([], ['school'])
PHYS 202 vs Spring 2026 PHYS 202: first tier ([], ['major', 'school']) -> ([], ['school'])
PHYS 270 vs Spring 2025 PHYS 270: seats 20 -> 80
PLS 140 vs Spring 2025 PLS 140: first tier ([5], ['school']) -> ([1, 2], ['major', 'school'])
PLS 140 vs Fall 2025 PLS 140: first tier ([5], ['major', 'school']) -> ([1, 2], ['major', 'school'])
PLS 140 vs Spring 2026 PLS 140: first tier ([5], ['school']) -> ([1, 2], ['major', 'school'])
PLS 140 vs Fall 2026 PLS 140: first tier ([1], ['major', 'school']) -> ([1, 2], ['major', 'school'])
PLS 150 vs Spring 2025 PLS 150: first tier ([5], ['school']) -> ([1, 2], ['major', 'school'])
PLS 150 vs Fall 2025 PLS 150: first tier ([5], ['major', 'school']) -> ([1, 2], ['major', 'school'])
PLS 150 vs Spring 2026 PLS 150: first tier ([5], ['school']) -> ([1, 2], ['major', 'school'])
PLS 150 vs Fall 2026 PLS 150: first tier ([1], ['major', 'school']) -> ([1, 2], ['major', 'school'])
PLS 391 vs Spring 2026 PLS 391: first tier ([], []) -> ([3], ['major'])
PLS 395 vs Spring 2025 PLS 395: seats 5 -> 25
PLS 416 vs Fall 2025 PLS 416: first tier ([], ['major']) -> ([4], ['major'])
PLS 431 vs Fall 2025 PLS 431: first tier ([], ['major']) -> ([4], ['major'])
PLS 432 vs Fall 2025 PLS 432: first tier ([], ['major']) -> ([4], ['major'])
PLS 441 vs Spring 2025 PLS 441: first tier ([], ['major']) -> ([4], ['major'])
PLS 441 vs Fall 2025 PLS 441: first tier ([], ['major']) -> ([4], ['major'])
PLS 441 vs Spring 2026 PLS 441: first tier ([], ['major']) -> ([4], ['major'])
PLS 451 vs Fall 2025 PLS 451: first tier ([], ['major']) -> ([4], ['major'])
PLS 451 vs Spring 2026 PLS 451: first tier ([], ['major']) -> ([4], ['major'])
POL 101 vs Spring 2025 POL 101: first tier ([2], ['major', 'school']) -> ([1, 2], ['major', 'school'])
POL 101 vs Fall 2025 POL 101: first tier ([2], ['major', 'school']) -> ([1, 2], ['major', 'school'])
ROBT 391 vs Spring 2025 ROBT 391: first tier ([3, 4], ['major']) -> ([3], ['major'])
SMG 400 vs Spring 2025 SMG 400: first tier ([4], ['major']) -> ([4, 5], ['major'])
SMG 400 vs Spring 2026 SMG 400: first tier ([4], ['major']) -> ([4, 5], ['major'])
SOC 201 vs Spring 2025 SOC 201: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
SOC 201 vs Fall 2025 SOC 201: first tier ([3, 4, 5], ['major', 'school']) -> ([], ['major'])
SOC 201 vs Spring 2026 SOC 201: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
SOC 201 vs Fall 2026 SOC 201: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
SOC 203 vs Spring 2025 SOC 203: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
SOC 203 vs Fall 2025 SOC 203: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
SOC 213 vs Spring 2025 SOC 213: first tier ([3, 4, 5], ['major']) -> ([], ['major'])
SOC 301 vs Spring 2025 SOC 301: first tier ([4, 5], ['major']) -> ([], ['major'])
SOC 301 vs Fall 2025 SOC 301: first tier ([4, 5], ['major']) -> ([], ['major'])
SOC 310 vs Fall 2025 SOC 310: first tier ([3, 4, 5], ['major']) -> ([3, 4], ['major'])
SOC 317 vs Spring 2025 SOC 317: first tier ([3, 4, 5], ['major']) -> ([3, 4], ['major'])
SOC 318 vs Spring 2025 SOC 318: first tier ([3, 4, 5], ['major']) -> ([3, 4], ['major'])
SOC 320 vs Spring 2025 SOC 320: first tier ([3, 4, 5], ['major']) -> ([3, 4], ['major'])
SOC 322 vs Spring 2025 SOC 322: first tier ([3, 4, 5], ['major']) -> ([3, 4], ['major'])
SOC 410 vs Spring 2025 SOC 410: first tier ([4, 5], ['major']) -> ([3, 4], ['major'])
SOC 416 vs Spring 2025 SOC 416: first tier ([4, 5], ['major']) -> ([3, 4], ['major'])
SOC 425 vs Spring 2025 SOC 425: first tier ([4, 5], ['major']) -> ([3, 4], ['major'])
SOC 485 vs Fall 2025 SOC 485: first tier ([], ['major']) -> ([3, 4], ['major'])
SOC 499 vs Spring 2026 SOC 499: first tier ([], ['major']) -> ([], [])
TUR 100 vs Spring 2026 TUR 100: first tier ([], ['major', 'school']) -> ([], ['school'])
TUR 180/LING 180 vs Spring 2026 TUR 180: first tier ([], ['major', 'school']) -> ([], ['school'])
TUR 235 vs Spring 2026 TUR 235: first tier ([], ['major', 'school']) -> ([], ['school'])
TUR 280/LING 280 vs Spring 2025 TUR 280: first tier ([2], ['major']) -> ([], ['school'])
TUR 280/LING 280 vs Fall 2025 TUR 280: first tier ([], ['major', 'school']) -> ([], ['school'])
TUR 280/LING 280 vs Spring 2026 TUR 280: first tier ([], ['major']) -> ([], ['school'])
TUR 305 vs Spring 2026 TUR 305: first tier ([], ['major', 'school']) -> ([], ['school'])
TUR 451 vs Fall 2025 TUR 451: first tier ([], ['major', 'school']) -> ([], ['school'])
WCS 150/ASC 100 vs Fall 2026 WCS 150: first tier ([], []) -> ([], ['school'])
WCS 200 vs Spring 2025 WCS 200: seats 192 -> 30
WCS 200 vs Spring 2025 WCS 200: first tier ([2], ['school']) -> ([2], ['major', 'school'])
WCS 200 vs Fall 2025 WCS 200: seats 168 -> 30
WCS 200 vs Spring 2026 WCS 200: seats 240 -> 30
WCS 200 vs Spring 2026 WCS 200: first tier ([2], ['school']) -> ([2], ['major', 'school'])
WCS 210/ASC 200 vs Spring 2025 WCS 150: first tier ([], ['school']) -> ([1], ['major', 'school'])
WCS 210/ASC 200 vs Fall 2025 WCS 150: first tier ([], ['major', 'school']) -> ([1], ['major', 'school'])
WCS 210/ASC 200 vs Spring 2026 WCS 150: first tier ([], ['major', 'school']) -> ([1], ['major', 'school'])
WCS 240 vs Spring 2025 WCS 240: seats 96 -> 30
WCS 240 vs Spring 2025 WCS 240: first tier ([2], ['school']) -> ([2], ['major', 'school'])
WCS 240 vs Fall 2025 WCS 240: seats 96 -> 30
WCS 240 vs Spring 2026 WCS 240: seats 144 -> 30
WCS 240 vs Spring 2026 WCS 240: first tier ([2], ['school']) -> ([2], ['major', 'school'])
WLL 110 vs Spring 2025 WLL 110: first tier ([2], ['major', 'school']) -> ([], ['school'])
WLL 110 vs Fall 2025 WLL 110: first tier ([2], ['major', 'school']) -> ([], ['school'])
WLL 110 vs Spring 2026 WLL 110: first tier ([1], ['major', 'school']) -> ([], ['school'])
WLL 110 vs Fall 2026 WLL 110: first tier ([1], ['school']) -> ([], ['school'])
WLL 235/WCS 260 vs Spring 2025 WLL 235: first tier ([2], ['school']) -> ([2], ['major', 'school'])
WLL 235/WCS 260 vs Fall 2025 WLL 235: first tier ([2], ['school']) -> ([2], ['major', 'school'])
WLL 235/WCS 260 vs Spring 2026 WLL 235: first tier ([2], ['school']) -> ([2], ['major', 'school'])
NUR 306: no history for B
NUR 406.2: no history for B
SCAI 101: no course history (1500 seats)
SSH 111: no course history (700 seats)
CEE 353: no course history (240 seats)
NUSM 304: no course history (140 seats)
NUSM 305: no course history (140 seats)
NUSM 306: no course history (140 seats)
CEE 352: no course history (110 seats)
ECON 320: no course history (80 seats)
ECON 402: no course history (65 seats)
CSCI 395: no course history (60 seats)
ECON 412: no course history (55 seats)
CHME 306: no course history (54 seats)
CSCI 321: no course history (50 seats)
PHIL 101: no course history (50 seats)
ECON 339: no course history (40 seats)
CSCI 431: no course history (35 seats)
CSCI 493: no course history (35 seats)
CHME 404: no course history (30 seats)
CSCI 491: no course history (30 seats)
HST 320/REL 320: no course history (30 seats)
PHIL 213: no course history (30 seats)
PHYS 474: no course history (30 seats)
ANT 316: no course history (27 seats)
WLL 349: no course history (26 seats)
PHIL 393: no course history (24 seats)
WLL 440: no course history (24 seats)
ANT 421: no course history (22 seats)
ANT 483: no course history (22 seats)
ELCE 471: no course history (20 seats)
HST 433: no course history (20 seats)
CHME 459: no course history (15 seats)
PLS 418: no course history (12 seats)
PLS 421: no course history (12 seats)
ASC 110: no course history (10 seats)
CEE 455: no course history (10 seats)
PLS 413: no course history (10 seats)
ROBT 405: no course history (10 seats)
BBA 313: no course history (8 seats)
BBA 314: no course history (8 seats)
Catalog ID 2183: WCS 150/ASC 100, WCS 150
Catalog ID 4881: WCS 210/ASC 200, WCS 210
Catalog ID 702: KAZ 211, KAZ 303
Catalog ID 6197: ECON 220/SMG 200, SMG 200/ECON 220
```

</details>

### Spring 2027 validation build

Spearman against frozen v5 on 857 matching sections. The v5 port row used
point-in-time PDFs and restored grades, before aliases and v6 calibration.

| Output | P1 Y3 | P1 Y2 | P1 Y1 | P2 Y4+ | P2 Y3 | P2 Y2 | P2 Y1 | P3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v5 port, unrounded | 0.8453 | 0.9304 | 0.9416 | 0.9676 | 0.9611 | 0.9626 | 0.9625 | 0.9637 |
| v6 diagnostics | 0.8653 | 0.9297 | 0.9299 | 0.9612 | 0.9570 | 0.9532 | 0.9522 | 0.9460 |
| v6 JSON | 0.8297 | 0.9034 | 0.9248 | 0.9613 | 0.9570 | 0.9535 | 0.9524 | 0.9459 |

Before round 1 review, the build missed criterion 2's original P1 Y3 Spearman
floor and the raw size budget. That JSON was 349,272 bytes (22,647 gzip) with
priority tiers and the full reason fields. The review decisions below supersede
that output shape and the P1 Y3 floor.
The specified history checks pass. ASC 100 uses the Fall 2026 course fallback
in diagnostics, while the model can still match its other-season instructor.

P1 Y1 final `p_full` for `WCS 210/ASC 200`. The v5 port used the
point-in-time PDFs and grades. The v6 values are from the diagnostics CSV.

| Section | Frozen v5 | v5 port | v6 |
| --- | ---: | ---: | ---: |
| 11L | 0.385 | 0.0881 | 0.0400 |
| 12L | 0.385 | 0.0881 | 0.0400 |
| 13L | 0.385 | 0.0881 | 0.0400 |
| 14L | 0.385 | 0.0881 | 0.0400 |
| 15L | 0.217 | 0.0881 | 0.0260 |
| 16L | 0.175 | 0.0881 | 0.0260 |
| 17L | 0.175 | 0.0881 | 0.0260 |
| 18L | 0.175 | 0.0881 | 0.0260 |
| 19L | 0.426 | 0.2626 | 0.0759 |
| 20L | 0.426 | 0.2626 | 0.0759 |
| 21L | 0.426 | 0.2626 | 0.0759 |
| 22L | 0.426 | 0.2626 | 0.0759 |
| 23L | 0.175 | 0.0881 | 0.0165 |
| 24L | 0.175 | 0.0881 | 0.0165 |
| 25L | 0.175 | 0.0881 | 0.0165 |
| 26L | 0.175 | 0.0881 | 0.0165 |
| 28L | 0.426 | 0.1889 | 0.0447 |
| 29L | 0.426 | 0.1889 | 0.0447 |
| 2L | 0.237 | 0.0881 | 0.0368 |
| 31L | 0.426 | 0.1889 | 0.0447 |
| 32L | 0.217 | 0.0881 | 0.0182 |
| 33L | 0.175 | 0.0881 | 0.0182 |
| 34L | 0.175 | 0.0881 | 0.0182 |
| 35L | 0.175 | 0.0881 | 0.0182 |
| 36L | 0.385 | 0.0881 | 0.0423 |
| 37L | 0.385 | 0.0881 | 0.0423 |
| 3L | 0.237 | 0.0881 | 0.0368 |
| 4L | 0.237 | 0.0881 | 0.0411 |
| 5L | 0.385 | 0.0881 | 0.0423 |
| 6L | 0.237 | 0.0881 | 0.0368 |
| 7L | 0.237 | 0.0881 | 0.0368 |
| 8L | 0.237 | 0.0881 | 0.0411 |
| 9L | 0.237 | 0.0881 | 0.0411 |

SHA-256 from the CLI builds. The refusal left both original hashes intact.

```text
Initial
f5d61ce8829a119245886c129928901865bab310cee9d8081f8a295a94f94afa  data/forecasts/spring-2027.json
a651f3ec10171d2880e39c68f02f5975f4a270dd01870114b72613020a4f80e7  data/forecasts/spring-2027.diagnostics.csv
Replacement
21b36b8129840d8674d88d0eb089e18593b2b58c96853c00edaf2fc8610c801d  data/forecasts/spring-2027.json
a651f3ec10171d2880e39c68f02f5975f4a270dd01870114b72613020a4f80e7  data/forecasts/spring-2027.diagnostics.csv
```

### Round 1 lead review

- Criterion 3 excludes pdfplumber, but §2 and redesign 28 require it as a main
  dependency. The dev install excludes pandas and scikit-learn.
- Criterion 2 now uses a 0.8 Spearman floor for P1 Y3. Ticket 01's census aliases
  resolve previously unmatched Political Science majors. Every other slot keeps
  the 0.9 floor.
- The forecast meets the 250 KB raw budget after removing tiers. The Spring 2027
  JSON is **199,880 bytes**, down from 349,272. Redesign 28's refreshed priority
  lists and redesign 29's site priorities blob supply the current round. Forecast
  schema version 1 retains permission, counts, change flags, sections and
  programs. Reason fields omit empty strings and nulls and encode whole seat
  counts as integers.

Spearman against the frozen v5 forecast on 857 matching sections. The
serialization changes leave the forecast probabilities unchanged.

| Output | P1 Y3 | P1 Y2 | P1 Y1 | P2 Y4+ | P2 Y3 | P2 Y2 | P2 Y1 | P3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v6 JSON | 0.8297 | 0.9034 | 0.9248 | 0.9613 | 0.9570 | 0.9535 | 0.9524 | 0.9459 |
| Floor | 0.8000 | 0.9000 | 0.9000 | 0.9000 | 0.9000 | 0.9000 | 0.9000 | 0.9000 |

The ten largest absolute P1 Y3 probability differences compare frozen v5 with
the two-decimal v6 JSON. The intermediate v5 port column shows that all ten
shifts were already visible before v6 equivalents, type aliases and calibration.

| Course | Section | Frozen v5 | v5 port | v6 JSON | Absolute difference | Input change |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| PLS 416 | 1L | .197 | .736 | .73 | .533 | Census alias restored Y4+ pool, 0 → 71 |
| PLS 418 | 1S | .317 | .859 | .85 | .533 | Census alias restored Y4+ pool, 0 → 71 |
| PLS 431 | 1L | .317 | .867 | .83 | .513 | Census alias restored Y4+ pool, 0 → 71 |
| PLS 413 | 1L | .197 | .706 | .70 | .503 | Census alias restored Y4+ pool, 0 → 71 |
| PLS 421 | 1L | .197 | .697 | .66 | .463 | Census alias restored Y4+ pool, 0 → 71 |
| PLS 432 | 1S | .317 | .756 | .77 | .453 | Census alias restored Y4+ pool, 0 → 71 |
| ELCE 486 | 1L | .680 | .301 | .32 | .360 | `p1_pool` 0 → 54 and previous Spring's tier-1 pool 45 → 50 |
| CHME 459 | 1L | .363 | .024 | .02 | .343 | `p1_pool` 0 → 27, with the eligible Y4+ pool unchanged at 27 |
| PLS 441 | 1L | .197 | .500 | .52 | .323 | Census alias restored Y4+ pool, 0 → 71 |
| PLS 451 | 1L | .317 | .690 | .62 | .303 | Census alias restored Y4+ pool, 0 → 71 |

The two engineering rows show changes to the legacy exact-name `p1_pool`
feature when the port switches to projected rule eligibility. The separate
contribution of each changed training input was not isolated.

SHA-256 from the reviewed replacement build.

```text
af71843ce5051f93b2a57c2959474972535d2efa302f4d05de5dfe70774368e4  data/forecasts/spring-2027.json
a651f3ec10171d2880e39c68f02f5975f4a270dd01870114b72613020a4f80e7  data/forecasts/spring-2027.diagnostics.csv
```

### Round 3 tuning

The original Spring 2026 reverse test used that term's outcome history in
Fall 2026 training features. Its reported mean AUC and Brier were .8667 and
.1336. The tuning baseline rebuilds training features without the held-out
term's enrollment outcomes. Fall 2026 and the chronological baseline match
the original run. Calibration training folds see only the outer training
terms. The leave-one-term-out trial also masks the inner held-out term from
fitting-side history and falls back to course grouping for the one-term
chronological split.

Evaluated 21 configurations, including the untuned baseline.
Cells show mean Brier / mean AUC across the eight slots. Candidates in each
comparison block use the last retained setup. The gate requires lower Brier
in both directions, and limits chronological loss to .002 Brier and .005
AUC against both the previous choice and the baseline. The lowest mean Brier
among eligible siblings wins. The two weighted smoothing trials change the
final monotone projection with inverse training calibration Brier or inverse
predicted variance. The three archived exports named by the old end-of-term
research were used read-only for its retest.

| Configuration | Fall 2026 | Spring 2026 | Chronological Spring | Decision |
| --- | ---: | ---: | ---: | --- |
| baseline | 0.130167 / 0.871088 | 0.131364 / 0.870230 | 0.149588 / 0.838656 | Baseline |
| calibration by held-out term | 0.135244 / 0.870547 | 0.130935 / 0.870316 | 0.149588 / 0.838656 | Rejected |
| pooled calibration with slot offsets | 0.130275 / 0.871457 | 0.130716 / 0.870233 | 0.149001 / 0.839048 | Rejected |
| isotonic calibration | 0.131151 / 0.869173 | 0.132584 / 0.867195 | 0.151693 / 0.836317 | Rejected |
| logistic with season | 0.130573 / 0.871216 | 0.131364 / 0.870230 | 0.149588 / 0.838656 | Rejected |
| smooth before calibration | 0.129699 / 0.871301 | 0.131060 / 0.870572 | 0.149524 / 0.839535 | Kept |
| depth 3 | 0.130770 / 0.869298 | 0.131522 / 0.869133 | 0.151113 / 0.836532 | Rejected |
| 5 leaves | 0.129733 / 0.872301 | 0.132443 / 0.869109 | 0.151539 / 0.835415 | Rejected |
| 11 leaves | 0.131631 / 0.866439 | 0.131875 / 0.868894 | 0.148044 / 0.842681 | Rejected |
| 0.05 rate / 200 iterations | 0.129447 / 0.871324 | 0.130920 / 0.870348 | 0.148853 / 0.840661 | Kept |
| 0.02 rate / 450 iterations | 0.129221 / 0.872170 | 0.131893 / 0.869022 | 0.150047 / 0.838732 | Rejected |
| 175 iterations | 0.129965 / 0.870599 | 0.132071 / 0.870269 | 0.150806 / 0.838123 | Rejected |
| 450 iterations | 0.130259 / 0.869532 | 0.131185 / 0.869745 | 0.149157 / 0.840150 | Rejected |
| min leaf 15 | 0.130693 / 0.869661 | 0.131320 / 0.870806 | 0.151364 / 0.836083 | Rejected |
| min leaf 50 | 0.130787 / 0.868818 | 0.131878 / 0.868698 | 0.148399 / 0.842535 | Rejected |
| L2 0.5 | 0.129611 / 0.871430 | 0.131739 / 0.869088 | 0.150082 / 0.836190 | Rejected |
| L2 6 | 0.130220 / 0.869497 | 0.132394 / 0.869108 | 0.149749 / 0.839915 | Rejected |
| 10 seeds | 0.129447 / 0.871324 | 0.130920 / 0.870348 | 0.148853 / 0.840661 | Rejected |
| slot Brier weighted smoothing | 0.129520 / 0.870967 | 0.130952 / 0.870320 | 0.149348 / 0.840342 | Rejected |
| probability variance weighted smoothing | 0.129439 / 0.871283 | 0.130919 / 0.870382 | 0.149034 / 0.840519 | Kept |
| old end-of-term signal | 0.129627 / 0.870366 | 0.130845 / 0.873109 | 0.146770 / 0.846780 | Rejected |

The selected artifact is **v7**. It uses per-slot logistic calibration
on course-grouped out-of-fold scores after monotone smoothing. The final
monotone projection now uses inverse predicted variance, floored at .05
before inversion. This smoothing change makes the model v7.
HGB uses 200 iterations at learning rate 0.05, 7 leaves, minimum leaf size 30, L2 2.0,
and 3 seeds. The seed comparison checked that the raw fits
were identical at this sample size. The archived enrollment feature raised
Fall 2026 Brier relative to the kept setup and failed the two-direction gate.
The model uses the existing feature set and verdict thresholds.

| Evaluation | Brier gain [5%, 95%] | AUC gain [5%, 95%] |
| --- | ---: | ---: |
| Fall 2026 | +0.000728 [-0.000059, +0.001504] | +0.000195 [-0.001466, +0.001726] |
| Spring 2026 | +0.000446 [-0.000286, +0.001186] | +0.000153 [-0.001163, +0.001414] |
| Chronological | +0.000554 [-0.000064, +0.001142] | +0.001863 [+0.000450, +0.003213] |

Paired intervals use 2,000 bootstrap draws of courses within each held-out
term with seed 20261209. The draws keep all sections and slots from a course
together.
A positive gain means lower Brier or higher AUC relative to the masked
baseline. These intervals describe the selected setup on these evaluations.

#### Calibration and reliability

Intercept and slope come from a held-out diagnostic regression on the
logits of final probabilities, clipped at 1e-6. The fit is used for reporting.

| Slot | Fall 2026 intercept / slope | Spring 2026 intercept / slope | Chronological intercept / slope |
| --- | ---: | ---: | ---: |
| P1 Y3 | +0.176 / 1.226 | -0.109 / 0.795 | -0.498 / 0.677 |
| P1 Y2 | +0.398 / 1.283 | -0.037 / 0.782 | -0.215 / 0.765 |
| P1 Y1 | +0.312 / 0.992 | -0.270 / 0.782 | -0.375 / 0.718 |
| P2 Y4+ | -0.032 / 1.112 | -0.192 / 1.087 | -0.411 / 1.003 |
| P2 Y3 | +0.136 / 1.109 | -0.205 / 1.050 | -0.378 / 0.940 |
| P2 Y2 | -0.031 / 1.184 | -0.054 / 1.157 | -0.232 / 0.992 |
| P2 Y1 | -0.126 / 1.143 | +0.026 / 1.157 | -0.188 / 0.877 |
| P3 | +0.036 / 0.818 | -0.193 / 0.895 | -0.357 / 0.666 |

Reliability cells show section count / mean prediction / observed full rate.

The Spring top bins still overpredict. In P1 Y1 the .9–1 bin has 53 sections
at mean .932 against .528 observed. In P1 Y3 the .75–.9 bin has 21 sections
at mean .841 against .476 observed.

Spring 2026 reverse-direction test.

| Slot | 0–.1 | .1–.25 | .25–.4 | .4–.5 | .5–.6 | .6–.75 | .75–.9 | .9–1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| P1 Y3 | 872 / 0.008 / 0.016 | 27 / 0.172 / 0.333 | 24 / 0.319 / 0.458 | 4 / 0.445 / 0.250 | 3 / 0.551 / 0.000 | 15 / 0.675 / 0.800 | 21 / 0.841 / 0.476 | 3 / 0.924 / 1.000 |
| P1 Y2 | 731 / 0.018 / 0.031 | 67 / 0.157 / 0.358 | 32 / 0.323 / 0.312 | 26 / 0.445 / 0.308 | 16 / 0.543 / 0.438 | 26 / 0.673 / 0.731 | 47 / 0.829 / 0.830 | 24 / 0.933 / 0.667 |
| P1 Y1 | 531 / 0.036 / 0.024 | 94 / 0.164 / 0.277 | 80 / 0.327 / 0.388 | 47 / 0.454 / 0.489 | 33 / 0.556 / 0.455 | 53 / 0.666 / 0.679 | 78 / 0.811 / 0.795 | 53 / 0.932 / 0.528 |
| P2 Y4+ | 112 / 0.070 / 0.000 | 274 / 0.158 / 0.084 | 164 / 0.332 / 0.317 | 92 / 0.450 / 0.522 | 68 / 0.547 / 0.632 | 76 / 0.660 / 0.645 | 118 / 0.832 / 0.788 | 65 / 0.928 / 0.800 |
| P2 Y3 | 86 / 0.069 / 0.023 | 254 / 0.158 / 0.079 | 143 / 0.321 / 0.287 | 108 / 0.445 / 0.426 | 102 / 0.543 / 0.667 | 89 / 0.671 / 0.640 | 121 / 0.839 / 0.785 | 66 / 0.927 / 0.833 |
| P2 Y2 | 62 / 0.065 / 0.000 | 252 / 0.160 / 0.107 | 142 / 0.322 / 0.331 | 102 / 0.448 / 0.451 | 119 / 0.550 / 0.597 | 97 / 0.676 / 0.639 | 129 / 0.837 / 0.845 | 66 / 0.928 / 0.924 |
| P2 Y1 | 53 / 0.060 / 0.000 | 218 / 0.165 / 0.119 | 163 / 0.318 / 0.325 | 95 / 0.450 / 0.432 | 130 / 0.555 / 0.654 | 95 / 0.677 / 0.684 | 146 / 0.835 / 0.842 | 69 / 0.930 / 0.928 |
| P3 | 52 / 0.059 / 0.000 | 192 / 0.166 / 0.104 | 138 / 0.317 / 0.413 | 98 / 0.446 / 0.449 | 89 / 0.544 / 0.674 | 133 / 0.674 / 0.429 | 147 / 0.826 / 0.789 | 120 / 0.941 / 0.900 |

Top bins for Fall 2026 and chronological Spring 2026.

| Slot | Fall .75–.9 | Fall .9–1 | Chronological .75–.9 | Chronological .9–1 |
| --- | ---: | ---: | ---: | ---: |
| P1 Y3 | 29 / 0.826 / 0.897 | 3 / 0.919 / 0.667 | 25 / 0.840 / 0.600 | 11 / 0.919 / 0.636 |
| P1 Y2 | 55 / 0.832 / 0.927 | 7 / 0.918 / 0.857 | 40 / 0.826 / 0.800 | 28 / 0.926 / 0.679 |
| P1 Y1 | 83 / 0.835 / 0.940 | 8 / 0.917 / 0.875 | 72 / 0.832 / 0.639 | 58 / 0.923 / 0.655 |
| P2 Y4+ | 94 / 0.832 / 0.915 | 16 / 0.919 / 0.938 | 116 / 0.845 / 0.707 | 60 / 0.922 / 0.867 |
| P2 Y3 | 89 / 0.834 / 0.899 | 21 / 0.920 / 0.952 | 135 / 0.843 / 0.704 | 63 / 0.922 / 0.889 |
| P2 Y2 | 91 / 0.817 / 0.835 | 40 / 0.920 / 0.975 | 146 / 0.842 / 0.753 | 64 / 0.921 / 0.969 |
| P2 Y1 | 120 / 0.819 / 0.867 | 44 / 0.935 / 0.977 | 133 / 0.823 / 0.707 | 127 / 0.930 / 0.866 |
| P3 | 135 / 0.819 / 0.837 | 48 / 0.946 / 0.979 | 209 / 0.830 / 0.593 | 147 / 0.953 / 0.837 |

#### Spring 2027 replacement build

The JSON is **199,752 bytes**. Spearman against the frozen v5
forecast uses 857 matching sections.

| Output | P1 Y3 | P1 Y2 | P1 Y1 | P2 Y4+ | P2 Y3 | P2 Y2 | P2 Y1 | P3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Round 3 JSON | 0.8353 | 0.9148 | 0.9322 | 0.9611 | 0.9568 | 0.9508 | 0.9534 | 0.9478 |
| Acceptance floor | 0.8000 | 0.9000 | 0.9000 | 0.9000 | 0.9000 | 0.9000 | 0.9000 | 0.9000 |

The reviewed rank floors remain in effect.

SHA-256 from the replacement build.

```text
1afde63d02ae2b13fb09889608915762724c1bdedfebd02471af6a1bae7bb0e6  data/forecasts/spring-2027.json
6c78749de808068165ca9548ef39208e33a00d0689c8da4b093e731f95b5ec01  data/forecasts/spring-2027.diagnostics.csv
```

### Round 4: verdict thresholds

Owner, 2026-12-09: thresholds may change if that benefits the project. The grid
scored the v7 backtest predictions (rounded to two decimals, as the JSON stores
them) in all three evaluations: Spring 2026 + Fall 2025 → Fall 2026, Fall 2026 +
Fall 2025 → Spring 2026 (history masked) and Fall 2025 → Spring 2026. A ran over
.05, .075, .10, .125, .15, .20, .25 and B over .5, .6, .7, .75, .8, .85, .9. The
rule: false reassurance ≤ 10% and likely-full precision ≥ 75% in every
evaluation, for all slots pooled, round 1 pooled and rounds 2–3 pooled, then the
largest pooled share of definite verdicts.

**No global pair passes, and no round-1 pair passes.** False reassurance is never
the problem in round 1 (at most 5.4%, at A = .25). Its likely-full precision tops
out at 91.9% on Fall 2026 but 72.2% (B = .7) on masked Spring and 68.3% (B = .75)
on chronological Spring. This is the Spring top-bin overprediction in the round-3
reliability tables. Rounds 2–3 have 24 passing pairs. The best five by definite
share over the three evaluations:

| Rounds 2–3 A | B | Definite share | Worst false reassurance | Worst likely-full precision |
| ---: | ---: | ---: | ---: | ---: |
| .20 | .75 | 44.6% | 8.1% | 75.8% |
| .20 | .80 | 40.8% | 8.1% | 78.1% |
| .15 | .75 | 37.3% | 4.1% | 75.8% |
| .20 | .85 | 36.7% | 8.1% | 81.0% |
| .125 | .75 | 34.2% | 3.4% | 75.8% |

The 24 passing pairs are exactly A in {.05, .075, .10, .125, .15, .20} × B in
{.75, .8, .85, .9}; A = .25 fails on Fall 2026 (11.1%) and every B ≤ .7 fails
precision on chronological Spring.

Proposed, per round (`VERDICT_THRESHOLDS` in `forecast/verdicts.py`):

- Round 1: A = .25, no `likely full` (p ≥ .25 is `risky`). No B meets 75%
  precision on Spring 2026. The nearest alternative is B = .75, with
  91.9 / 70.2 / 68.3% precision.
- Rounds 2–3: A = .20, B = .75. The chronological precision, 75.8%, is near the
  limit.
- C stays .5.

Old (.25 / .6 everywhere) against new. Shares are of section-slot rows;
brackets are distinct sections / courses. FR is false reassurance and Prec is
likely-full precision.

| Evaluation | Slots | Thresholds | Likely open | Risky | Likely full | Definite | FR | Prec |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fall 2026 | Round 1 | old | 77.0% [831/342] | 11.5% | 11.6% [148/104] | 88.5% | 3.6% | 85.2% |
| Fall 2026 | Round 1 | new | 77.0% [831/342] | 23.0% | 0 | 77.0% | 3.6% | — |
| Fall 2026 | Rounds 2–3 | old | 33.3% [381/199] | 35.0% | 31.7% [368/170] | 65.0% | **11.1%** | **74.6%** |
| Fall 2026 | Rounds 2–3 | new | 27.9% [329/170] | 57.0% | 15.1% [184/98] | 43.0% | 8.1% | 88.9% |
| Fall 2026 | All | old | 49.7% | 26.2% | 24.2% | 73.8% | 6.7% | 76.5% |
| Fall 2026 | All | new | 46.3% | 44.3% | 9.4% | 55.7% | 5.3% | 88.9% |
| Spring masked | Round 1 | old | 79.6% [896/403] | 9.3% | 11.1% [186/122] | 90.7% | 4.4% | **69.9%** |
| Spring masked | Round 1 | new | 79.6% [896/403] | 20.4% | 0 | 79.6% | 4.4% | — |
| Spring masked | Rounds 2–3 | old | 31.3% [377/219] | 36.9% | 31.8% [400/174] | 63.1% | 7.0% | 75.7% |
| Spring masked | Rounds 2–3 | new | 26.8% [325/190] | 51.3% | 21.9% [270/130] | 48.7% | 6.2% | 83.6% |
| Spring masked | All | old | 49.4% | 26.5% | 24.0% | 73.5% | 5.5% | **74.7%** |
| Spring masked | All | new | 46.6% | 39.7% | 13.7% | 60.3% | 5.1% | 83.6% |
| Chronological | Round 1 | old | 79.3% [903/406] | 9.6% | 11.1% [177/121] | 90.4% | 5.4% | **63.5%** |
| Chronological | Round 1 | new | 79.3% [903/406] | 20.7% | 0 | 79.3% | 5.4% | — |
| Chronological | Rounds 2–3 | old | 23.7% [272/152] | 41.0% | 35.3% [441/198] | 59.0% | 7.3% | **69.6%** |
| Chronological | Rounds 2–3 | new | 16.6% [190/119] | 58.1% | 25.3% [359/148] | 41.9% | 2.7% | 75.8% |
| Chronological | All | old | 44.6% | 29.2% | 26.2% | 70.8% | 6.0% | **68.6%** |
| Chronological | All | new | 40.1% | 44.0% | 15.8% | 56.0% | 4.7% | 75.8% |

Bold cells break the rule. The old thresholds failed in every evaluation.
The new ones pass everywhere, but cut definite verdicts by about 13–18 points,
mostly through fewer `likely full` verdicts.

C ("usually fills by"), pooled over sections that reach C at some slot. "Full
at slot" means the section is full when the stated slot opens. "Full before"
means it was already full when the slot before opened. For P1 Y3, the slot
before is P1 Y4+, when no section is full yet. "Full at, open before" is the
intended meaning.

| Evaluation | C | Sections [courses] | Full at slot | Full before | Full at, open before |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fall 2026 | .4 | 563 [244] | 59.1% | 19.4% | 40.3% |
| Fall 2026 | .5 | 464 [207] | 64.0% | 23.9% | **40.9%** |
| Fall 2026 | .6 | 368 [170] | 70.4% | 34.5% | 36.4% |
| Spring masked | .4 | 591 [253] | 50.8% | 16.9% | 34.0% |
| Spring masked | .5 | 493 [211] | 55.8% | 21.9% | 34.3% |
| Spring masked | .6 | 400 [174] | 58.5% | 23.8% | **35.0%** |
| Chronological | .4 | 633 [289] | 46.4% | 17.2% | 29.4% |
| Chronological | .5 | 511 [234] | 50.5% | 19.8% | **31.1%** |
| Chronological | .6 | 441 [198] | 53.1% | 25.6% | 27.9% |

C = .5 is best or within .7 points in each evaluation. No other value is clearly
better, so C stays .5.

`seatwatch forecast backtest` now prints the verdict table for these thresholds
per evaluation. The table gives shares with section-slot rows / sections /
courses, false reassurance and likely-full precision per slot, round 1 pooled,
rounds 2–3 pooled and all slots pooled.

This contradicts the spec in three places: §3.4's rows and Decision 8 (.25 /
.6), and acceptance criterion 7. Under criterion 7, a Y3 SCAI/CS reader at
`p_full` 0.7 would get `risky` instead of `likely full`. That reader is
`risky` in round 1, or in rounds 2–3 because .7 < .75. Ticket 03's fixture
needs, for example, p ≥ .75 at a round-2 or round-3 slot.

- 2026-12-09: resolved in c05ff204 (v7, per-round thresholds; spec Decisions 8, 21, 22). Reviewer note, not fixed: the masked Spring 2026 backtest still gives Fall 2026 training rows Spring 2026 grades (`with_grades`, published 2026-07-30).
