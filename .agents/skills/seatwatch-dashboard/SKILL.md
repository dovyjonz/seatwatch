---
name: seatwatch-dashboard
description: Build, debug, or verify SeatWatch's generated pages, immutable read model, previews, and Workers Static Assets publication.
---

# SeatWatch dashboard

Read the website publication and tooling sections of `docs/operations.md` for
publication commands. See `docs/architecture.md` for the page routes and data
contracts.

- Start with the Python HTML shells in `src/seatwatch/website/templates/` and the
  entries in `frontend/vite.config.mjs`. Overview, Courses, and Course have
  separate entries in `frontend/src/pages/`. The 404 uses the shared header entry.
  Each shell gets its entry, imported CSS, and module and font preloads from the
  Vite manifest.
- Put DOM code in `frontend/src/components/` or `frontend/src/pages/`, pure
  browser logic in `frontend/src/model/`, and layered CSS in `frontend/src/ui/`.
  Enrollment graphs use SVG. Fonts are self-hosted. Theme follows the system
  or Telegram's color scheme in the Mini App.
- Serve static v3 data through a no-cache pointer and immutable manifests and
  blobs. Read the summary for semester totals, the course index for Courses and
  Watching, and department detail for course histories. Classify changes in
  Python.
- Mini App integration lives in `frontend/src/components/miniapp.ts`. It loads
  Telegram's SDK on launch or session resume and uses the page's `miniapp-api`
  meta tag. Keep CSP and `_headers` sourced from
  `website.config.content_security_policy`.
- Connecting a browser to Telegram lives in `components/telegramConnect.ts`. Never wait for
  the bot before rendering, and send it nothing from a browser that isn't connected.

## Verification and publication

1. Run the closest unit tests, then `make check`. For page or asset changes, run
   `make test-browser` against generated fixtures. With local data, run
   `make site-generate && make site-sizes` and inspect `frontend/public`.
2. For Worker changes, run `make worker-check`. `workers/site` serves
   `frontend/public` as Static Assets only.
   The bot serves `/preview/*` from private `data/previews/` states.
   See `website/card.py` and `website/card_chart.py`. Bump the preview schema
   whenever the design changes.
3. Deploy only with explicit authorization. Use the publication path in
   `docs/operations.md`. Verify the deployed page references the expected hashed
   assets and that its exact preview URL returns a PNG.
