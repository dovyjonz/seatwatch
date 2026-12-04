# 14: Shared components, slot model, slot strip, web watch store

Status: ready-for-agent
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
