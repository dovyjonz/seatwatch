# 17: Overview: Slots so far, Section changes, departments

Status: resolved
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

- Modern Web Guidance Step 3 checked all five supplied guides. `responsive-table`
  informed the caption-named scrolling regions, scoped headers and sticky recap
  headers. The phone artboard omits both activity tables, so they use the page
  breakpoint without a stacked-table variant.
- `card` informed the native department links and articles, with no nested controls.
  The code and percent precede the sparkline as drawn. The regular tile grid needs
  no subgrid. `toolbar` informed the named `.seg`, mutually exclusive pressed
  buttons, native `focusgroup` and feature-detected arrow-key and Home/End fallback.
  All controls fit without an overflow menu or tooltips.
- `content-first-noise-reduction` informed the batch limit, shared status line
  and compact phone tiles. The activity sections use the reserved Overview mounts.
  No sticky page chrome or disclosure controls were needed. `accessibility` was
  checked against the heading order, retained table and list semantics, link and
  button names, shared focus rings, decorative graphics and status announcement.
  Spec Acceptance 12 uses Playwright assertions in place of axe-core. The related
  `js`, `css-layout` and `color` guides were unavailable offline. The code uses the
  existing locale helpers, grid tokens and color tokens.
- Compared markup and styles with SysHome at 1280 and SysPhoneHome at 390 and
  design.md §§2.14, 3.1 and 4. Spacing uses the spec tokens, batch wording uses
  `eventText.mjs`, and the sort buttons form a joined group. Activity takes the
  available width until Watching is rendered. The department gain and its sort
  appear during live registration when there is a build-time open slot.
- Live browser checks and side-by-side captures were blocked by sandbox loopback
  and Chromium launch permissions.
- The lead's browser snapshot exposed unnamed links around the department articles.
  Rechecked the `card` and `accessibility` guides. Each whole-tile link now uses
  `aria-labelledby` to reference its visible department heading. The smoke tests
  assert the link name on desktop and phone and verify its destination.

- 2026-12-08: resolved in trsqnxqo. Review notes left open: the department heading still says "since 08:00" in the ended state (spec does not define it).
