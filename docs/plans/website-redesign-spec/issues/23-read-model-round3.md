# 23: Read model round 3: Drop and Close columns, no "reopened", no "first 5 min", per-slot sparklines

Status: ready-for-agent
Blocked by: none
Size: subtle
Touches: `src/seatwatch/website/` (aggregates.py, events.py, course_index.py, static_manifest.py), `frontend/src/manifestData.mjs`, readers in `frontend/src/model/` and `components/` that consume removed fields, `tests/`, `frontend/test/`. Hot: `static_manifest.py`, `manifestData.mjs`, `browser-smoke.spec.mjs`. Reserved: `SUMMARY_SCHEMA_VERSION = 3`, `COURSE_INDEX_SCHEMA_VERSION = 2`, `DEPARTMENT_SCHEMA_VERSION = 4`.
Milestone: R3-A

## Work

Evidence: `evidence/round3.md` "Code facts". Ticket 21 (merged here, see `merged/21-…`)
gives the data rationale for item 1.

1. **Drop and Close in the heatmap** (from 21): one column per Drop and Close milestone
   after the last slot, holding seats left at that moment (latest snapshot at or before it);
   future ones are `null` and show the existing "not yet" cell. Terms without deadlines
   are unchanged.
2. **Slots so far: a Drop row** (from 21): the Drop window (Drop to Close) gets a row with
   Taken and Filled computed as for slots; the last slot's row ends at Drop. No Close row.
3. **Remove "First 5 min"** (owner, 2026-12-09: "useless kinda"): drop `takenFirst5m` and
   the first-5-min/rest split from `_slot_recap` (`aggregates.py:129-165`). Slots so far
   becomes Slot, Taken, Filled (Taken = whole window). The Courses KPI caption
   "N in the first 5 min" (`pages/courses.ts:91`) is removed with no replacement.
4. **Remove "reopened"** (Decision 27): delete the `reopened` kind, `net_seat_changes`'
   reopened output and `reopenSummary` (`events.py:235-249, 257-356`), and every reader:
   Course KPI caption (`course.ts:97`), the Overview sentence under Section changes
   (`sectionChanges.ts:76-84`), the heatmap `reopened` mark, chip text, grouping and
   priority (`eventText.mjs`, `course_index.py:21`), graph markers. `net_seat_changes`
   is kept, but only for `filled`: it is the only producer of site `filled` events
   (`events.py:301`, appended at `static_manifest.py:1145`); rename it `net_fills` and
   remove its reopened output. `reopenedByCap` is merged into the existing `capRaised`
   kind (`events.py:197`, `manifestData.mjs:9`): a cap raise is a cap raise, whether or not
   the section was full. `filled`, cap
   changes, added/removed sections and professor changes stay. The Changes KPI counts only
   the kinds that remain. Telegram reports are not touched.
5. **Sparklines: one point per slot everywhere** (Decision 31, handover Q5): row and
   department sparklines use slot points (milestones included, so Drop and Close are points)
   for live terms too. Point i is enrolled at the end of milestone i (the next milestone's
   start, or term end), as ended terms do today (`aggregates.py:175`); in a live term the
   open slot's point is the latest snapshot. Before the first slot there are no points and
   the sparkline cell is empty (the Courses row keeps its height). Remove the
   day-window sparkline data. "Section changes today" keeps its day window; only sparklines
   change.
6. **Schema**: bump to the reserved versions; validators on both sides
   (`static_manifest.py`, `manifestData.mjs`) accept only the new shape.

## Done when

- pytest: a term with Drop and Close, one with past slots and a future Close, one without
  deadlines (21's cases); a section that never fills produces no reopen-like event; a cap
  raise on a full section yields `capRaised`; slot recap has no first-5-min field;
  sparkline points equal the number of opened milestones (0 before P1); a section filling
  in a slot window still produces `filled`.
- `rg -n "reopen|takenFirst5m|first 5 min" src/seatwatch/website frontend/src` prints
  nothing (case-sensitive, so the Mini App's "Reopen the app" doesn't match).
- `node --test frontend/test/*.test.mjs`, `make check`, `make test-browser` (update the
  smoke tests that asserted the removed text).
- With local data: `make site-generate && make site-sizes` all OK.

## Comments
