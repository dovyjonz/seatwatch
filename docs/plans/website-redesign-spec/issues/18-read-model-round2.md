# 18: Read-model fixes from the owner's review

Status: resolved
Blocked by: none
Size: subtle
Touches: `src/seatwatch/website/` (events/changes classification, aggregates, course_index, config), `src/seatwatch/data/` comparison helpers if needed (never `instructor_normalization.py`), matching `tests/`
Milestone: Round 2

## Work

Owner review, 2026-12-08. Python only; ticket 20 changes the frontend to match.

1. **Net reopen churn.** The `changes` list (§5.2) floods with one `Reopened +1` per
   snapshot. Collapse seat-churn changes (reopened/seats freed and refilled on the same
   section) into one net change per section per slot window: `{section, kind, net seats,
   slot, first and last timestamp}`. Fills to zero, cuts, seats added, new or removed
   sections and professor changes stay individual. If the net is 0, emit nothing.
   Keep the raw `events` list unchanged. Bump the schema version that covers `changes`
   (look up the current reserved constant; bump by one) and record the new value in the
   ticket Comments.
2. **Slots so far with no coverage.** On Fall 2026, the P1 rows show `0` in First 5 min
   but thousands in Rest, because no snapshot covers the first five minutes of those
   slots. Emit `null` (not 0) for First 5 min when no snapshot falls inside the
   window; the page shows a dash. Investigate with the local `data/` Fall 2026 database
   and state the cause in Comments.
3. **Department sparks for ended and archived terms**: one point per slot, as
   `course_index.py` does for courses (spec §6), instead of the day window.
4. **Drop and Close as slots.** `settings.toml` lists Drop and Close milestones. Publish
   them in the slot model like every other milestone (label, start; no year group), so
   the strip can show them as their own cells. They are not registration slots for
   heatmaps or Slots so far.
5. **Section added late.** When a section first appears after earlier slots, mark the
   slots before its first snapshot as "not offered yet" (`null`) in the course-index /
   heatmap read model, distinct from 0 seats.

Done when: focused pytest cases cover 1–5; `make check-fast`; with local data,
`make site-generate && make site-sizes` all OK.

## Comments

- `DEPARTMENT_SCHEMA_VERSION = 3`. In department `changes`, `reopened` now
  means seats freed through enrollment changes that were still available after
  refills in that slot. `value` is the net count, `slotIndex` indexes registration
  slots (null before the first), and `firstT` and `t` index the first and last
  change timestamps in `timestamps + extraChangeTimestamps`. A section open at
  the start and full at the end of a slot has one `filled` entry at its final
  fill. Raw `events` and the Overview's daily reopen
  counts retain their existing semantics.
- The Fall 2026 SQLite snapshot table had zero observations in each P1 first-five
  window. The first stored snapshots after the 09:00, 11:00 and 14:00 slots on
  August 5 were at 09:05:01, 11:05:03 and 14:05:03. After the 09:00 slot on
  August 12, the first was at 09:10:02. The previous calculation reused the
  pre-slot totals and produced zero. Snapshots alone do not establish whether
  polls ran during those windows.
- The strip uses the full `milestones` list, including `kind: "deadline"` for
  Drop and Close with null `round` and `group`. Course heatmaps use
  `courses[code].sections[section].slotSeats` in department detail, aligned to
  registration slot starts. Null means no section state at that start, and zero
  means the section was offered and full. The frontend validates the new
  payloads. Rendering changes are ticket 20.
- Cross-checked the validator against the Modern Web Guidance JavaScript guide.
  The schema checks use the existing array validation and introduce no browser APIs.
- 2026-12-08: resolved in zmtyvxzl. Reviewer note: when a slot starts before the first stored snapshot, slot_starts[slot] is -1 and a fill in that first observed slot is dropped (static_manifest.py:1105-1108); use snapshot 0 as the opening state if that matters for archived terms.
