# 21: Drop and Close in the heatmap and Slots so far

Status: ready-for-agent
Blocked by: 20
Size: subtle
Touches: `src/seatwatch/website/` (aggregates.py, course_index.py, static_manifest.py validation and schema constants), matching `tests/`; `frontend/src/**` heatmap, slot recap and their models; `frontend/test/**`
Milestone: Round 2

## Why

Owner decision, 2026-12-08: Drop and Close are first-class milestones, like P1 Y3. Ticket
20 puts them in the graph and the strip. This ticket adds them to the two tables that
are still slot-only, because the data shows a lot happens after the last slot:

| Fall 2026 (921 sections) | taken | freed | sections filled | reopened |
| --- | --- | --- | --- | --- |
| Slots (first slot to last slot + 1 day) | 38,373 | 2,081 | 890 | 363 |
| Last slot + 1 day to Drop | 4,179 | 2,279 | 619 | 677 |
| Drop to Close | 1,209 | 129 | 69 | 30 |
| After Close | 16 | 2 | 1 | 0 |

Summer 2026 has the same shape (Drop to Close: 261 taken, 40 freed, 20 filled, 17
reopened; after Close: 4 taken). More sections reopen after the slots than during them,
so "seats left at Drop" and "at Close" differ from the last slot column for hundreds of
sections. Only Fall 2026, Summer 2026 and Spring 2027 list Drop and Close in
`settings.toml`; older terms have no deadlines and keep today's columns.

## Work

1. **Heatmap: Drop and Close columns.** The course-index heatmap (spec §5.3,
   "Seats left when each slot opened") gets one column per Drop and Close milestone,
   after the last slot, holding seats left at that moment (the latest snapshot at or
   before it). A milestone in the future has no value yet (`null`, shown as the
   existing "not yet" cell), like a slot that hasn't opened. "With seats" rows and the
   answer panel include them. Column headers read `Drop` and `Close` in the same style
   as the slot headers. Ticket 18's "not offered yet" `null` still applies to sections
   added late.
2. **Slots so far: a Drop row.** Add a row for the Drop window (Drop to Close): First 5
   min, Rest and Filled computed the same way as for slots, with `null` First 5 min when
   no snapshot covers it. The last slot's row then ends at Drop, not at the end of data.
   No Close row (almost nothing happens after Close). Sorting (ticket 20) keeps
   working, with Drop ordered after the last slot by default.
3. **Schema.** Bump `COURSE_INDEX_SCHEMA_VERSION` to 2 and `SUMMARY_SCHEMA_VERSION` to
   3 (reserved for this ticket). Update `static_manifest.py` validation and the
   frontend readers; no compatibility paths for the old shape.
4. **Terms without deadlines** render exactly as today.

Done when: pytest covers 1, 2 and 4 (a term with Drop and Close, one with only past
slots and a future Close, one without deadlines); the heatmap and recap unit tests and
Playwright cover the Drop/Close columns and the Drop row; `make check`,
`make test-browser`; with local data, `make site-generate && make site-sizes` all OK.

## Comments

- 2026-12-09: merged into 23 (round 3 read model). Its Work items 1–4 are 23 items 1–2; the reserved versions move with it.
