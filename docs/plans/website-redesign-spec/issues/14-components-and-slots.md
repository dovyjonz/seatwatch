# 14: Shared components, slot model, slot strip, web watch store

Status: resolved
Blocked by: 01 (tokens, shell, format.mjs)
Size: subtle
Touches: `frontend/src/ui/components.css` (new), `frontend/src/components/{slotStrip,seatStrip,tags,chips,kpi,table,watchToggle}.ts` (new), `frontend/src/model/{slots,status,sectionTypes}.mjs` (new), `frontend/src/model/watchStore.mjs` (new), `frontend/test/{slots,status,watchStore}.test.mjs` (new), `frontend/dev/gallery.html` (new, not built into `public/`); hot: components.css
Milestone: A

## Work

Build the rest of spec §4.5 and the §3 slot definitions, so the page tickets only
assemble.

1. **`model/slots.mjs`** (§3): term state, open slot (browser clock vs the build's
   `openSlotIndex`), slot gain header, day window (including a quiet P3 day), Your slot
   from the saved year (`localStorage` key `seatwatch.year`) and the settings groups,
   and the phone 4-slot window. Write it against fixture objects in the v2 summary
   shape (§5.1), so it does not wait for ticket 02. Test against Spring 2027 and
   Summer 2026 shaped slots (`Y3+`, `Y1+`, round 4 `_Cap+`).
2. **`model/status.mjs`** and **`model/sectionTypes.mjs`** (§3): status tags, the
   limiting type. Mirror `availability.py`'s rules and take type names from the
   summary's `sectionTypeNames`.
3. **Slot strip** (§4.5) on `slots.mjs`, one column per slot on desktop and the 4-slot
   window on phone, with the `before`/`live`/`ended` texts.
4. **Components CSS and DOM helpers**: `.h2`; `.t` tables, with sortable header buttons
   that use invoker commands (`commandfor`, `command="--sort"`) and a click fallback,
   set `aria-sort` and announce the sort in `#status`; tags; chips (render only; text
   comes from ticket 15); seat strip; bars; KPI with `--stack` and `--2`;
   `.btn`/`.seg` with `aria-pressed` and every state in §4.5; inputs; skeleton blocks;
   the error block; the stale line. Values from design.md §2, snapped to §4.2.
5. **`model/watchStore.mjs`** (§7.4): `list`, `add`, `remove`, `has`, `subscribe`, with
   the web backend only. It uses localStorage `courseBookmarks` (the same key as
   today), filtered to codes present in the current semester's summary. A
   `watchToggle.ts` `.btn` uses it (`Watch` / `Watching`, `aria-pressed`). Ticket 10
   adds the Mini App backend behind the same interface.
6. **Gallery**: `frontend/dev/gallery.html` shows every §4.5 component in light and
   dark. Ticket 12 deletes it if nothing uses it.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve: card,
sortable-table, responsive-table, toolbar (for `.seg`), forms, accessibility, motion,
content-first-noise-reduction, html. Search for any other UI pattern you build. Record
what you used in Comments (spec Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (Acceptance 18).
- Acceptance 10 passes (`node --test frontend/test/slots.test.mjs`), plus
  `status.test.mjs` and `watchStore.test.mjs` (filtering to current codes, subscribe on
  change).
- Acceptance 2 still passes with `components.css`.
- The gallery shows every component at 1280 and 390, light and dark, with no horizontal
  scroll. Attach screenshots to Comments.
- `make check` is green.

## Comments

- 2026-12-07, Modern Web Guidance (Acceptance 18). Guides read from the
  pre-retrieved offline file: card, sortable-table, responsive-table, toolbar,
  forms, accessibility, motion, content-first-noise-reduction, html.
  Step 3 cross-check against each:
  - sortable-table: a `<button type="button">` in each sortable
    `th scope="col"`, `commandfor` + `command="--sort"` with one `command`
    listener on the table and a click fallback only when
    `commandForElement` is missing; `aria-sort` only on the sorted `th`;
    `aria-description="Sortable"`; the ↑/↓ comes from `th[aria-sort]` in
    CSS on an `aria-hidden` span; `Intl.Collator` (numeric, base) and
    `data-value` for formatted numbers; rows are moved with `moveBefore`
    (append fallback), never re-rendered; one message per sort in `#status`.
    Focus stays on the header button.
  - responsive-table: the wrapper is `role="region"`, `tabindex="0"`,
    `aria-labelledby` the caption, `overflow-x: auto`, and the table has a
    `min-inline-size` (`--table-min`). The wrapper is `position: relative`
    so visually hidden header text cannot widen the page.
  - toolbar: `.btn`/`.seg` toggles use `aria-pressed` and style from the
    attribute, hover only under `(hover: hover)`, `forced-colors` system
    colours, a 24px minimum target (32/44 via `--control-min`).
  - forms: inputs have visible labels (`.field`), `font-size: 1rem` on
    phone/coarse pointers, native checkbox with `accent-color`.
  - accessibility/html: one `h1` and `<search>` in the gallery, a single
    `role="status"` region, seat strips and bars are `role="img"` with a
    text name, the slot list keeps `role="list"` (Safari drops list
    semantics when unstyled) and marks the open slot `aria-current="step"`.
  - motion: no transitions or animations are added.
  - content-first-noise-reduction: skeleton blocks reserve height; the
    error block and stale line are inline, never modal.
  - card: no card component in this ticket (KPIs are a `<dl>`), so nothing
    to apply.
  Not followed, deliberately:
  - sortable-table's optional element-scoped view transition for the
    reorder: Chrome-only, and the spec keeps motion to ≤120 ms state
    changes; the sort works without it.
  - toolbar's `focusgroup`/roving tabindex for `.seg`: the spec calls `.seg`
    a set of toggle buttons, not a toolbar; each button stays a tab stop.
    Page tickets can add `role="toolbar"` + `focusgroup` where a `.seg`
    controls one region.
  - forms' 48px tap targets: the spec sets 32 (desktop) / 44 (phone).
  - responsive-table's stacked card layout and sticky headers: the spec
    has phone pages use their own row grids (design.md §4).
- Model notes: summary times without an offset are Astana wall-clock
  (Python writes naive `isoformat()`), so `slots.mjs` exports `toInstant`
  and compares slots with the browser clock in UTC+5; tests pass under
  TZ=UTC, America/Los_Angeles and Asia/Tokyo. `yearInGroup` reads `Yn`
  as that year and `Yn+` as that year and later; any other label (`ALL`,
  `Cap+`) is everyone. `getYourSlot` returns null without a year (the KPI
  shows the picker). Done slots that opened after the build have no
  `slotRecap`, so their status line is blank. `renderStaleLine` and
  `renderLoadError` (which also writes `#status`) live in `slotStrip.ts`.
- Gallery: from `frontend/`, `npx --offline vite --base / --strictPort`,
  open `/dev/gallery.html` (`?theme=dark|light` forces a scheme). Checked
  in Chromium at 1280, 390 and 320, light and dark: no console errors,
  `scrollWidth === clientWidth` at every width, sorting sets `aria-sort`
  and announces, Watch toggles `aria-pressed`. Screenshots (1280 and 390,
  light and dark): `.scratch/website-redesign/run/shots/14/` in the wr-14
  worktree.

2026-12-07: resolved in change kvrxsnzr (finished by a Claude worker after the Codex limit; lead added the phone first-cell day label from review).
