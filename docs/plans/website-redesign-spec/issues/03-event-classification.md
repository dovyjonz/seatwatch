# 03: Classify events once in Python; recent events

Status: resolved
Blocked by: 02 (same hot files; needs `dayWindow` and the slot definitions)
Size: subtle
Touches: `src/seatwatch/website/events.py` (new), `src/seatwatch/website/static_manifest.py`, `src/seatwatch/website/data.py` (event extraction ~177–272, only if needed), `frontend/src/manifestData.mjs`, `tests/test_website_events.py` (new), `tests/test_static_manifest.py`, `frontend/test/manifestData.test.mjs`; hot: static_manifest.py, manifestData.mjs; reserved: `DEPARTMENT_SCHEMA_VERSION = 2`
Milestone: A

## Work

1. **`events.py`**: turn the raw events (`course_added/removed`,
   `section_added/removed`, `capacity_changed`, `instructor_changed`) plus the section
   enrollment and capacity runs into the classified kinds in spec §5.2, with the
   conditions and pairing rules given there. Drop spelling-only instructor changes
   using the public normalizer in `seatwatch.data.instructor_normalization` (read it,
   don't edit it; it has the owner's uncommitted work).
2. **Department blob**: add the new `changes` list beside the raw `events` list, which
   stays unchanged (§5.2 lists its readers). Bump `DEPARTMENT_SCHEMA_VERSION` to 2,
   update both validators and the reader in `manifestData.mjs`, and reject version 1.
   Keep the largest department blob (MATH, Spring 2026) within 175 KB with both lists,
   checked with `make site-sizes` if `data/` exists; paste its table in Comments.
3. **Summary**: `recentEvents` (day window, newest first, at most 150, single-seat
   reopens excluded) and `reopenSummary`.
4. **Tests**: one Python fixture per kind, including `moved` vs `replaced` vs
   `typeChanged`, `capReverted`, and spelling-only instructor changes dropped. Assert
   the raw `events` list is byte-identical to before.

The display wording (`eventText.mjs`) is ticket 15.

## Done when

- The events parts of Acceptance 7 pass (every change kind, raw `events` unchanged,
  `recentEvents` capped at 150, version 1 rejected).
- `make check` is green.

## Comments

Measured the baseline at `b657dad3` and regenerated the six local semesters.
Breakdown in raw bytes before → after. The field columns count JSON values, and
Other includes keys, separators, and the rest of the course detail.

| MATH semester | Blob | Section history | Average history | Timestamps | Raw events | Changes | Extra change timestamps | Other |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fall 2025 | 200,800 → 79,385 | 128,509 → 21,292 | 41,289 → 20,147 | 6,425 → 6,425 | 56 → 56 | — → 6,819 | — → 89 | 24,521 → 24,557 |
| Fall 2026 | 338,205 → 128,892 | 219,670 → 37,133 | 71,086 → 34,962 | 18,151 → 18,151 | 5,326 → 5,326 | — → 9,310 | — → 2 | 23,972 → 24,008 |
| Spring 2026 | 257,486 → 96,200 | 171,524 → 28,643 | 50,632 → 24,892 | 8,405 → 8,405 | 66 → 66 | — → 7,188 | — → 111 | 26,859 → 26,895 |

`make site-sizes` after generation

```text
Semester     Summary KB  Largest department KB  Course index KB
Fall 2025    99.8 OK     MATH 77.5 OK           —
Fall 2026    128.8 OK    MATH 125.9 OK          —
Spring 2026  111.2 OK    MATH 93.9 OK           —
Spring 2027  59.2 OK     MATH 21.8 OK           —
Summer 2025  20.2 OK     MATH 9.0 OK            —
Summer 2026  40.7 OK     CHEM 30.8 OK           —
```

All 212 baseline departments matched canonical raw-event bytes, decoded history
bytes, and the original timestamp table. The browser decoder also matched the
baseline dashboard history and raw event adapter output for 1,841 courses.

Department `changes[].t` indexes into the reader's `changeTimestamps`, which
extends the original department timestamps with change-only times.
`recentEvents[].t` indexes into `summary.timestamps`.
Same-type pairing uses ascending section numbers. Capacity reverts use
consecutive inverse changes on the same local day. The reopen totals cover the
whole day window and count distinct course/section pairs.
Retired courses contribute to the daily summary. Department detail keeps the
existing published department roster.

Checked the browser decoder against Modern Web Guidance's `js` guide. It builds
new objects without mutating the verified payload and reuses `TextDecoder` for
UTF-8. No browser API fallbacks are needed.

`make check` still reaches the version-1 assertion at
`tests/test_website_service.py:492`, outside this ticket's allowed files, and
the known loopback permission failure. The full check stages passed with those
two tests deselected.
Browser smoke stopped at the sandbox's localhost bind `PermissionError`.
- 2026-12-07 (lead): spec correction — §5.3/§5.4 assumed the largest department blob (MATH Spring 2026) already fit 175 KB; real data had Fall 2026 MATH at 330 KB before this ticket. Lead widened this ticket to a lossless compact department history encoding; largest blob now 125.9 KB (all semesters OK). Known edge cases (reviewer, non-blocking): event timestamps missing from the snapshot table yield no added/removed changes; changes of retired courses whose last department has no published blob are dropped. Resolved in change stnmynplnkor.
