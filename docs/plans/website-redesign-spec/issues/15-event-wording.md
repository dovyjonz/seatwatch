# 15: Event wording module

Status: ready-for-agent
Blocked by: none (write against the §5.2 change shape with fixture objects)
Size: subtle
Touches: `frontend/src/model/eventText.mjs` (new), `frontend/test/eventText.test.mjs` (new)
Milestone: A

## Work

Write `frontend/src/model/eventText.mjs` (spec §5.2 "Wording"): pure functions that
return, for one change or a group of changes:

- the chip list for a section row (text, colour class `up`/`dn`/`mu`/people, and
  `+N more` after 2);
- the watch-row text;
- the graph marker (colour and label, and the merged `{n} changes` label);
- the Overview row;
- the All changes list entry.

Strings come verbatim from the design.md §5.1 catalogue, with the Decision 13
resolutions and the §3 number and time formats (`format.mjs` from ticket 01 if it has
landed; otherwise write the few formatters here and let ticket 01's module replace
them). Use clock times for the current term, and slot wording (`P1 Y3 +4 min`) for
ended and previous terms. Order, limits and lifetime follow design.md §5.2. The
`profReplaced` `since` value is computed here from the course history passed in.

The test has one assertion per catalogue row and column.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve: js (for
`Intl.NumberFormat` and `Intl.DateTimeFormat` with the `Asia/Almaty` zone, rather than
hand-rolled formatting). Record what you used in Comments (spec Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (Acceptance 18).
- Acceptance 8 passes: `node --test frontend/test/eventText.test.mjs` covers every
  catalogue row for the section-row, watch-row, graph and Overview columns, negatives
  use U+2212, and no output contains `+-`.
- `make check` is green.

## Comments
