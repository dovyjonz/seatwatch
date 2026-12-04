# 17: Overview: Slots so far, Section changes, departments

Status: ready-for-agent
Blocked by: 09 (the page), 03 (`recentEvents`, `reopenSummary`), 15 (wording)
Size: subtle
Touches: `frontend/src/pages/overview.ts`, `frontend/src/ui/pages/overview.css`, `frontend/src/components/{slotRecap,sectionChanges,deptTiles}.ts` (new), `frontend/src/model/deptSort.mjs` (new), `frontend/test/deptSort.test.mjs` (new), `frontend/test/browser-smoke.spec.mjs`; hot: browser-smoke
Milestone: B

## Work

Spec §7.3 middle row and departments, design.md §3.1 and §4.

- **Slots so far** from `slotRecap`: `—` for a null first-5-min value; the open slot's
  row highlighted, with Rest reading `{n} so far`. In `ended`, the full recap.
- **Section changes** from `recentEvents`, with the §3 "Day window" heading. Grouped by
  time; for a batch, the top 5 then `+N more`. Below it, the reopen line from
  `reopenSummary`. Hidden in `ended`.
- **Departments**: tiles with the sorts `A–Z`, `Fill` and `Since {slot start}`, from
  `departments` (sparkline from ticket 05). The sort is a `.seg`.
- `before` copy for both lists: `Nothing yet. Priority registration opens {date, time}.`
- Phone layout (department tiles after Watching).

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve:
responsive-table, card (department tiles), toolbar (sort `.seg`),
content-first-noise-reduction, accessibility. Search for any other UI pattern you
build. Record what you used in Comments (Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (Acceptance 18).
- `node --test frontend/test/deptSort.test.mjs` passes.
- The Overview Slots so far, Section changes and departments parts of Acceptance 1 pass,
  in `before`, `live` and `ended`.
- `make check` and `make test-browser` are green.

## Comments
