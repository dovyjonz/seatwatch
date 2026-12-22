# 09: Live re-forecast during registration

Status: resolved
Blocked by: 10 (v8 clean training/backtest), 03 (read side, blob), [staggering](../../stagger-runtime-work/spec.md) slice 1
Size: subtle
Touches: `src/seatwatch/forecast/` (`live.py` new; `model.py`, `build.py` for the coefficients; `read.py`), `frontend/src/model/forecast.mjs`, `src/seatwatch/main.py` (`forecast live`), `src/seatwatch/website/static_manifest.py` and `src/seatwatch/services/website_service.py` (hot: the `forecastLive` blob), `frontend/src/manifestData.mjs` (hot), `tests/fixtures/forecast/verdict_cases.json`, `tests/forecast/`, `frontend/test/forecast.test.mjs`, `src/seatwatch/website/checksums.py`, `src/seatwatch/automation/scheduler.py`, `tests/test_scheduler_*.py`, `docs/operations.md`
Milestone: E2b

## Work

Spec §3.6, Decisions 10, 11. Read `output/estimator/bt/estimator2.py` lines 100-130
(live features) and 241 (`LIVE`) first.

1. Live features 30 minutes after a slot opens, for any slot (the research only built them
   for P2 Y4+, at its opening). Same definitions. Training uses the last snapshot at or
   before +30 min, and drops a term's slot when that snapshot is from before the opening
   (Fall 2025 P2 Y3: its first one came at +31 min). See the 2026-12-11 comment.
2. In `build`: one logistic regression per (opened slot, later slot) pair on the
   **out-of-fold**, calibrated, smoothed, and damped frozen v8 `logit(p_t)` (never in-sample
   `p_t`, which would over-trust the frozen forecast) plus the live features, trained on the clean
   pre-registration (`first_seen < opening - 1 min`) training rows; write the
   coefficients into the JSON (`live`). `backtest`: the per-pair table (AUC, Brier,
   frozen vs live, both directions), the ship decision per pair, and the research's HGB
   live update at P2 Y4+ for comparison. Pairs that don't beat the frozen forecast in
   both directions are left out of `live`.
3. `seatwatch forecast live --semester …`: plain Python (no pandas or sklearn), reads
   the JSON and the semester's DB, writes `data/forecasts/<slug>.live.json` and the
   archive copy with its sha256 (§3.6). It uses the newest snapshot and the newest
   opened slot. It refuses until 30 minutes after that slot opened, and once the last slot
   has opened; prints the slot it used.
4. Read side: `read.py` and `forecast.mjs` take the live `p` when present, `Updated …`
   wording, the `live` reason. Shared vectors gain live cases.
5. Site build: publish the live file as a `forecastLive` blob referenced next to
   `forecast` (both validators; pruning keeps it). Add the live file's digest to
   `compute_semester_hash`, or a build with no new snapshot skips the new forecast.
6. Run it from the scheduler's heavy-work queue, as described in
   [the staggering spec](../../stagger-runtime-work/spec.md) §3 (no systemd timer), and
   document it in `docs/operations.md`.

## Done when

- Spec criterion 14; criterion 1's tables include the live table, pasted in Comments.
- Scheduler tests with a fake clock: for a 09:00 slot the re-forecast starts at 09:30, not
  before, then one site build follows it; with no successful poll since 09:20 it waits for
  one, and is skipped if none comes before the next slot; it never runs for P3, a
  deadline or a term without a forecast; after a restart at 09:45 and a successful poll it doesn't run again if the live file already covers that
  slot, and does if it doesn't.
- `backtest` compares the input at the opening, +10, +20, +30 and +60 min with the real
  frozen forecast included. If +30 is not clearly better than the opening, tell the owner.
- With no new snapshot since the last build, a new live file still changes the published
  manifest.
- Its duration and peak memory on real data are recorded in Comments.
- `make check` green.

## Comments

- 2026-12-10: updated `Blocked by` from 02 to 10 so live logistic models train on clean pre-registration v8 probabilities without `late_added` leakage.
- 2026-12-10 (Claude review fix): specified out-of-fold, calibrated, smoothed, and damped frozen `p_t` for training the live logistic models (never in-sample `p_t`).
- 2026-12-11: input moved from just before the slot to 30 minutes after it opens. Measured on
  the Fall 2025, Spring 2026 and Fall 2026 databases (27 slots, copies synced from
  production 5 Dec).
  - Median share of a slot's net section enrollments, counted up to the next slot (P3: the next
    24 hours): 87% by +10 min, 92% by +20, 93% by +30, 96% by +60.
  - Predicting which sections are full at the next slot, trained on two terms and tested on
    the third (about 900 sections per slot, 24 cases):

    | Input taken | Brier | Sections wrong per slot |
    | --- | --- | --- |
    | 1 min before the slot | 0.070 | 77 |
    | +10 min | 0.028 | 28 |
    | +20 min | 0.018 | 20 |
    | +30 min | 0.017 | 17 |
    | +60 min | 0.014 | 14 |
    | +90 min | 0.012 | 12 |

  - Median share of the sections that fill by the next slot and were already full: 71% by
    +10 min, 83% by +20, 85% by +30, 90% by +60.
  - Limits: a simple stand-in model (logistic on live state plus how full the course was in
    the other terms), not the v8 forecast. Two slots had no new snapshot until +10 and +31
    min, which makes +10 look worse; without them it is 25 wrong against 16 at +30. Fall 2026
    was polled every 5–15 min around openings, which also ages its +10 data.

**2026-12-12 — Implementation and verification.**

- The live layer fits clean pre-registration rows. Course-grouped nested folds exclude
  the scored courses from both the frozen model fit and its calibration. The live
  model uses the rounded, smoothed and damped v8 probabilities shipped to readers.
- The fake-clock scheduler suite passed (90 tests, including staggering §8). It covers
  the 09:30 start, poll freshness and expiry, last slot, deadline, missing forecast,
  restart and the build after a live update. `bash -n scripts/setup_vps.sh` passed.
- A fixture SQLite run verified the latest snapshot, archive bytes and SHA-256.
  Python and Node share the live verdict, reason and timestamp vectors. The site
  generated a new manifest for the same snapshot after the live file changed, and
  pruning kept the referenced blob.
- The runtime and fixtures passed in a clean environment with neither pandas nor
  scikit-learn. Local site generation and size checks passed. Browser smoke tests
  reached the cached Playwright web server, where the sandbox denied a loopback bind.
- `make check-fast` and `make check` stopped at the subscription webhook test because
  the sandbox denied its loopback bind. With that test deselected, `make check`
  passed (810 Python and 211 Node tests, Ruff, ty, frontend lint and types, Vite build).
- `uv run --group forecast pytest -q tests/forecast` passed (86 passed, two reference
  checks skipped). The last positive-capacity baseline also handles a section that
  disappears and returns. All 107,142 historical feature rows matched the evaluated
  backtest inputs after this change.

**2026-12-12 — Input timing.** Macro-average over slot pairs on matched
section/pair observations (31,923 for Fall and 32,652 for grade-masked Spring).
The opening uses the last snapshot at or before the opening. At +30, a term/slot
with no snapshot at or after the opening is excluded.

| Input | Fall 2026 AUC | Fall 2026 Brier | Spring 2026 AUC | Spring 2026 Brier |
| --- | ---: | ---: | ---: | ---: |
| Frozen v8 | 0.84051 | 0.15552 | 0.85554 | 0.15190 |
| Opening | 0.89273 | 0.11864 | 0.90388 | 0.11390 |
| +10 min | 0.89755 | 0.11050 | 0.92573 | 0.09329 |
| +20 min | 0.91199 | 0.09937 | 0.92786 | 0.09055 |
| +30 min | 0.91181 | 0.09843 | 0.92833 | 0.08967 |
| +60 min | 0.91242 | 0.09763 | 0.92919 | 0.08858 |

At +30, mean Brier drops by 0.02021 in Fall and 0.02423 in Spring from the
opening, and AUC increases by 0.01908 and 0.02445. Most of the gain is
already present by +20.

**2026-12-12 — Research HGB comparison.** The P2 Y4+ opening update uses the
research HGB recipe and its isotonic calibration on the clean v8 inputs.
Values are frozen v8 → HGB (AUC/Brier).

| Later slot | Fall 2026 | Spring 2026 masked |
| --- | --- | --- |
| P2 Y3 | 0.8419/0.1611 → 0.9859/0.0408 | 0.8415/0.1640 → 0.9801/0.0330 |
| P2 Y2 | 0.8413/0.1618 → 0.9747/0.0568 | 0.8441/0.1630 → 0.9590/0.0559 |
| P2 Y1 | 0.8343/0.1660 → 0.9619/0.0738 | 0.8460/0.1635 → 0.9444/0.0801 |
| P3 | 0.7658/0.1986 → 0.8951/0.1323 | 0.8383/0.1662 → 0.9203/0.1031 |

**2026-12-12 — Per-pair ship decisions.** The two directions hold out Fall 2026
and grade-masked Spring 2026. Each cell gives matched frozen v8 → live
AUC/Brier with the section count. 34 of 36 pairs qualify. P1 Y4+ → P1 Y3
and P1 Y4+ → P3 keep frozen probabilities.

| Opened | Later | Fall 2026 | Spring 2026 | Ship |
| --- | --- | --- | --- | --- |
| P1 Y4+ | P1 Y3 | 0.9835/0.0265 → 0.9496/0.0113 [888] | 0.9583/0.0376 → 0.9979/0.0047 [907] | no |
| P1 Y4+ | P1 Y2 | 0.9690/0.0530 → 0.9712/0.0504 [888] | 0.9355/0.0786 → 0.9539/0.0657 [907] | yes |
| P1 Y4+ | P1 Y1 | 0.8886/0.1199 → 0.8895/0.1192 [888] | 0.8824/0.1246 → 0.8939/0.1188 [907] | yes |
| P1 Y4+ | P2 Y4+ | 0.8586/0.1464 → 0.8607/0.1455 [888] | 0.8559/0.1569 → 0.8651/0.1519 [907] | yes |
| P1 Y4+ | P2 Y3 | 0.8427/0.1606 → 0.8444/0.1591 [888] | 0.8415/0.1640 → 0.8485/0.1614 [907] | yes |
| P1 Y4+ | P2 Y2 | 0.8423/0.1613 → 0.8436/0.1605 [888] | 0.8441/0.1630 → 0.8523/0.1587 [907] | yes |
| P1 Y4+ | P2 Y1 | 0.8353/0.1655 → 0.8367/0.1651 [888] | 0.8460/0.1635 → 0.8529/0.1593 [907] | yes |
| P1 Y4+ | P3 | 0.7674/0.1980 → 0.7712/0.1998 [888] | 0.8383/0.1662 → 0.8441/0.1640 [907] | no |
| P1 Y3 | P1 Y2 | 0.9690/0.0530 → 0.9997/0.0042 [888] | 0.9355/0.0786 → 0.9989/0.0068 [907] | yes |
| P1 Y3 | P1 Y1 | 0.8886/0.1199 → 0.9157/0.0981 [888] | 0.8824/0.1246 → 0.9430/0.0762 [907] | yes |
| P1 Y3 | P2 Y4+ | 0.8586/0.1464 → 0.8939/0.1235 [888] | 0.8559/0.1569 → 0.9085/0.1216 [907] | yes |
| P1 Y3 | P2 Y3 | 0.8427/0.1606 → 0.8732/0.1427 [888] | 0.8415/0.1640 → 0.8907/0.1359 [907] | yes |
| P1 Y3 | P2 Y2 | 0.8423/0.1613 → 0.8652/0.1478 [888] | 0.8441/0.1630 → 0.8810/0.1404 [907] | yes |
| P1 Y3 | P2 Y1 | 0.8353/0.1655 → 0.8558/0.1545 [888] | 0.8460/0.1635 → 0.8754/0.1452 [907] | yes |
| P1 Y3 | P3 | 0.7674/0.1980 → 0.7948/0.1894 [888] | 0.8383/0.1662 → 0.8587/0.1555 [907] | yes |
| P1 Y2 | P1 Y1 | 0.8886/0.1199 → 0.9780/0.0350 [888] | 0.8824/0.1246 → 0.9969/0.0151 [907] | yes |
| P1 Y2 | P2 Y4+ | 0.8586/0.1464 → 0.9259/0.0932 [888] | 0.8559/0.1569 → 0.9246/0.1031 [907] | yes |
| P1 Y2 | P2 Y3 | 0.8427/0.1606 → 0.9066/0.1164 [888] | 0.8415/0.1640 → 0.9098/0.1192 [907] | yes |
| P1 Y2 | P2 Y2 | 0.8423/0.1613 → 0.8955/0.1272 [888] | 0.8441/0.1630 → 0.9015/0.1255 [907] | yes |
| P1 Y2 | P2 Y1 | 0.8353/0.1655 → 0.8880/0.1342 [888] | 0.8460/0.1635 → 0.8942/0.1329 [907] | yes |
| P1 Y2 | P3 | 0.7674/0.1980 → 0.8334/0.1701 [888] | 0.8383/0.1662 → 0.8759/0.1449 [907] | yes |
| P1 Y1 | P2 Y4+ | 0.8580/0.1469 → 0.9878/0.0274 [885] | 0.8559/0.1569 → 0.9902/0.0251 [907] | yes |
| P1 Y1 | P2 Y3 | 0.8419/0.1611 → 0.9571/0.0641 [885] | 0.8415/0.1640 → 0.9711/0.0482 [907] | yes |
| P1 Y1 | P2 Y2 | 0.8413/0.1618 → 0.9487/0.0787 [885] | 0.8441/0.1630 → 0.9421/0.0772 [907] | yes |
| P1 Y1 | P2 Y1 | 0.8343/0.1660 → 0.9383/0.0923 [885] | 0.8460/0.1635 → 0.9342/0.0967 [907] | yes |
| P1 Y1 | P3 | 0.7658/0.1986 → 0.8597/0.1511 [885] | 0.8383/0.1662 → 0.9193/0.1091 [907] | yes |
| P2 Y4+ | P2 Y3 | 0.8419/0.1611 → 0.9987/0.0056 [885] | 0.8415/0.1640 → 0.9905/0.0090 [907] | yes |
| P2 Y4+ | P2 Y2 | 0.8413/0.1618 → 0.9816/0.0378 [885] | 0.8441/0.1630 → 0.9608/0.0503 [907] | yes |
| P2 Y4+ | P2 Y1 | 0.8343/0.1660 → 0.9677/0.0588 [885] | 0.8460/0.1635 → 0.9479/0.0797 [907] | yes |
| P2 Y4+ | P3 | 0.7658/0.1986 → 0.8872/0.1289 [885] | 0.8383/0.1662 → 0.9325/0.0947 [907] | yes |
| P2 Y3 | P2 Y2 | 0.8413/0.1618 → 0.9966/0.0096 [885] | 0.8441/0.1630 → 0.9954/0.0114 [907] | yes |
| P2 Y3 | P2 Y1 | 0.8343/0.1660 → 0.9771/0.0422 [885] | 0.8460/0.1635 → 0.9749/0.0511 [907] | yes |
| P2 Y3 | P3 | 0.7658/0.1986 → 0.8600/0.1297 [885] | 0.8383/0.1662 → 0.9421/0.0800 [907] | yes |
| P2 Y2 | P2 Y1 | 0.8343/0.1660 → 0.9961/0.0124 [885] | 0.8460/0.1635 → 0.9938/0.0122 [907] | yes |
| P2 Y2 | P3 | 0.7658/0.1986 → 0.9102/0.1051 [885] | 0.8383/0.1662 → 0.9705/0.0498 [907] | yes |
| P2 Y1 | P3 | 0.7658/0.1986 → 0.9655/0.0525 [885] | 0.8383/0.1662 → 0.9864/0.0269 [907] | yes |

**2026-12-12 — Real-data smoke test.** The Spring 2027 build wrote a 218,404-byte
frozen forecast containing exactly the 34 approved models. Of 857 section curves,
856 matched the archived ticket 10 probabilities exactly. NUSM 303 1L P3 rounded
to 0.12 instead of the archive's 0.13. The original v8 code reproduced this
section's rebuilt raw probability (0.09132579) on the copied inputs.

The live CLI took **0.248 s** and peaked at **67.3 MiB RSS** on the laptop in a
dev-only environment. The clock was placed at P1 Y3 +30 minutes. The copied
Spring 2027 database's newest observation was 30 Nov at 12:48, before registration.
The update scored seven later slots across 857 sections and produced a
122,863-byte live blob. The archive and served blob hashes passed, the incremental
checksum flagged the semester, and the manifest changed with the same snapshot
and frozen reference. Node loaded and applied the actual published blob.

The backtest and build completed all output and artifact checks.
The external `time -l` wrapper returned a sandbox error after each finished
(`sysctl kern.clockrate: Operation not permitted`). Live duration and RSS were
measured inside the runtime process.

**2026-12-12 — Telegram and Mini App follow-up.**

- Criterion 14 and the live table: the pair decisions above still apply. Six Python
  fixture checks covered the live verdict vectors, archive and publication. All 52
  Node forecast tests passed. Bot and Mini App tests saw the verdict change from
  likely full to likely open and shared `Updated 16 Jan 16:30` text. Missing,
  corrupt and unreadable live files used the frozen forecast.
- Scheduler: nine live scheduler tests passed, including start time, freshness,
  restart and the site build after a live update.
- Input timing: the recorded +30 min results improved both AUC and Brier over
  the opening in both terms. The timing sweep was not rerun for this reader change.
- Manifest: the fixture republished the live blob and changed the manifest with the
  snapshot and frozen forecast unchanged.
- Real-data runtime: the earlier 0.248 s and 67.3 MiB RSS measurements stand.
- Checks: the focused suite had 208 passes and two skips. `make check-fast` passed
  Ruff and ty and had 849 Python passes and three skips. Both commands had one
  failure when the sandbox denied the webhook test's loopback bind. The earlier
  full `make check` result is recorded above.
- 2026-12-12 (lead): runs on the production host. On the OVH VPS (2 Haswell vCPU) in a
  runtime-only environment (no forecast group), under `systemd-run --user --scope -p
  MemoryMax=600M -p CPUWeight=20`, `run_live` for Spring 2027 at 22 Dec 09:31 (the most
  pairs) took 0.57 s wall, 0.46 s CPU, 46 MB peak RSS, and wrote a live file byte-identical
  to the laptop's. On the laptop against a full-term database (Fall 2026, 3.5 MB): 0.23 s,
  54 MB. Gemini 4 Neon review: PASS; its notes fixed (frozen fallback when the live file
  is unusable, in Python and JS; a failed build keeps its retry delay; the bot and Mini
  App read the live file).
