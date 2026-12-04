# 11: Preview cards, root image, favicon, theme-color

Status: ready-for-agent
Blocked by: 01 (tokens)
Size: pattern
Touches: `workers/site/src/card.ts`, `workers/site/test/`, `frontend/previews/root.svg`, `frontend/previews/root.png`, `src/seatwatch/website/templates/base.html.jinja` (the inline favicon at `:11` only; ticket 01 owns the rest of the template), `src/seatwatch/website/preview.py` (only if card data needs a status or strip field)
Milestone: C

## Work

Spec §8. Restyle the Worker's inline card CSS and the root image to the light tokens and
type (system fallbacks for fonts in the card; the Worker cannot load the self-hosted
fonts unless it embeds them, so don't). Regenerate `root.png` from `root.svg` with the
repo's existing method (check the Makefile or scripts; otherwise a one-off
`uv run --with cairosvg` script in `.scratch/`). The favicon stays an inline `data:` SVG in `base.html.jinja:11` (a root file would
fail `validate_public_output`): an ink square with a white `S`, with a
`prefers-color-scheme` dark variant inside the SVG. `card.ts:159` reads
`milestone.color`; replace that with the new tokens so ticket 12 can drop the field.
Update the card test snapshots.

Do not deploy. Ticket 13 does that.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve: dark-mode (favicon and theme-color), icons, performance. Search for any other UI pattern you build. Record what you used in Comments (spec Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (spec Acceptance 18).
- `rg -n 'milestone\.color' workers/site/src` finds nothing.
- `npm --prefix workers/site test` and `make worker-check` pass (spec Acceptance 15).
- Before/after PNGs of a course card and the root image are attached in Comments.

## Comments
