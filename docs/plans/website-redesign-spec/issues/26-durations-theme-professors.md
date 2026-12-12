# 26: One duration format, a light/dark switch, clearer Professors "Full by"

Status: resolved
Blocked by: 23 (eventText changes)
Size: pattern
Touches: `frontend/src/model/eventText.mjs`, `frontend/src/model/format.mjs`, `frontend/src/model/heatmap.mjs`, `pages/course.ts` (Professors), `components/header.ts`, `src/seatwatch/website/templates/base.html.jinja` (inline pre-paint script), `src/seatwatch/website/config.py:101` (CSP `script-src`, if a hash is used), `frontend/src/ui/tokens.css`, `frontend/test/eventText.test.mjs`. Hot: `browser-smoke.spec.mjs`.
Milestone: R3-B

## Work

1. **Durations** (handover 13): one formatter in `format.mjs`, used by every chip,
   readout and caption: under 60 min `+25 min`; under 24 h `+3 h 20 min`; otherwise
   `+5 d 1 h`. No `min` count above 59 anywhere ("Assigned in P1 Y2 +7,279 min" becomes
   `+5 d 1 h`). Extend the eventText catalogue test with each band.
2. **Theme switch** (handover 14; reverses Decision 4): a three-way System / Light / Dark
   control in the header, saved in localStorage `seatwatch.theme` via `safeStorage.mjs`,
   applied before first paint by a tiny inline script in `base.html.jinja` (no flash; CSP:
   use a hash or move the script into the existing allowed source, and say which in
   Comments). Both theme-color metas follow the choice. The Mini App ignores it and keeps
   following Telegram's `colorScheme`. Style it as a `.seg`, like the term switch.
3. **Professors "Full by"** (owner, 2026-12-09: "full by new is confusing"): the column
   header reads `Full by in {prev}` and a professor who didn't teach the course in the
   previous term shows `—` with `title="Didn't teach it in {prev}"`, not `new`. The table
   caption explains `— didn't teach it in {prev}` once. `never` stays for "had seats to the
   end".

## Done when

- `node --test frontend/test/eventText.test.mjs` covers 59 min, 60 min, 23 h 59 min, 24 h
  and 7,279 min.
- Playwright: choosing Dark persists across reload with no light frame (check
  `document.documentElement.dataset.theme` before `DOMContentLoaded` via an init script);
  System follows `colorScheme` emulation; the Mini App ignores the stored choice; the
  Professors table shows no `new` cell on the fixture course.
- `make check`, `make test-browser`.

## Comments

2026-12-11:

- `node --test frontend/test/eventText.test.mjs` passed all 32 tests, including 59 min,
  60 min, 23 h 59 min, 24 h, and 7,279 min. All changes retains calendar labels from
  60 min on, and the graph retains its next-slot cue.
- The pre-paint script is authorized by its SHA-256 hash in both CSP policies. Modern Web
  Guidance (dark-mode, dark-mode-toggle, color, sortable-table) informed the implementation.
  The three choices stay in the header as specified. System is saved explicitly through
  safeStorage, and the existing root theme attribute drives the palette. On phones the
  search keeps its own row below the brand, term, navigation, and theme controls.
- Smoke fixtures generated, and Playwright listed all 52 cases. Coverage includes the
  pre-DOMContentLoaded theme, System emulation, Telegram launch and resume, the 390 px
  controls, and the prior-term professor dash. The lead will run `make test-browser`
  and capture real-data screenshots at 390, 768, and 1440 px in both schemes.
- `make check` hit a sandbox loopback bind `PermissionError` in
  `test_runtime_registers_webhook_and_enforces_the_secret_header`. With that one test
  excluded, `make check` passed (718 Python tests, 157 frontend tests).
- 2026-12-11 (lead): `make test-browser` passes (52 tests). Checked CSCI 115 with real data at 390,
  768 and 1440 px. Fixed there: the phone header keeps two rows (brand and term, then pages and
  theme), the search box stays on the first row at 768 px, the "Full by in {prev}" header wraps
  instead of cutting the column off, and the dash is explained only when the table has one.
