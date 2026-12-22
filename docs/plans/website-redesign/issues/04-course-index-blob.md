# 04: Per-semester course index blob

Status: resolved
Blocked by: 03 (same hot files; chips come from classified events)
Size: pattern
Touches: `src/seatwatch/website/course_index.py` (new), `src/seatwatch/website/static_manifest.py`, `src/seatwatch/services/website_service.py` (only if blob writing lives there), `frontend/src/manifestData.mjs`, `tests/test_website_course_index.py` (new), `tests/test_static_manifest.py`, `frontend/test/manifestData.test.mjs`; hot: static_manifest.py, manifestData.mjs, website_service.py; reserved: `MANIFEST_VERSION = 2`
Milestone: A

## Work

Build the blob in spec §5.3, content-addressed like the summary and department blobs
(follow how the summary blob is hashed, written and referenced). Reference it from the
manifest as `courseIndex`. Bump `MANIFEST_VERSION` to 2, validate on both sides and
reject version 1. Add `loadCourseIndex()` to `manifestData.mjs` next to the existing
summary and department loaders.

`spark` follows spec §3 and §6: 24 points over the day window in `live`, one point per slot (seats taken at each slot's end) in `ended`. `chips` holds at most 3 classified events since the open slot
started. `capDeltas` covers the day window.

## Done when

- `uv run pytest tests/test_website_course_index.py tests/test_static_manifest.py`
  passes: shape, the 3-chip cap, ended-term sparks, rejection of manifest v1.
- With local data: `make site-generate && make site-sizes` exits 0 (course index ≤ 110 KB); its table is in Comments.
- `make check` is green.

## Comments

Raw JSON measurements from `make site-generate && make site-sizes`. The baseline
had no course index. Summary and largest-department sizes are unchanged at the
reported precision.

```text
Semester     Summary KB  Largest department KB  Course index KB
Fall 2025    99.8 OK     MATH 77.5 OK           68.2 OK
Fall 2026    128.8 OK    MATH 125.9 OK          76.2 OK
Spring 2026  111.2 OK    MATH 93.9 OK           62.9 OK
Spring 2027  59.2 OK     MATH 21.8 OK           44.4 OK
Summer 2025  20.2 OK     MATH 9.0 OK            8.7 OK
Summer 2026  40.7 OK     CHEM 30.8 OK           9.9 OK
```
- 2026-12-07 (lead): course index max 76.2 KB (all semesters OK). Reviewer note: within one priority, chips keep newest-first order (spec unspecified). Resolved in change zqrovokqwtzu.
