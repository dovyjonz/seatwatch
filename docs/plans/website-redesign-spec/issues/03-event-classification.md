# 03: Classify events once in Python; recent events

Status: ready-for-agent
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
