# 26: One duration format, a light/dark switch, clearer Professors "Full by"

Status: ready-for-agent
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
