# 18: Read-model fixes from the owner's review

Status: ready-for-agent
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
