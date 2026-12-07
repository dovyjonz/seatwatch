# 11: Preview cards, root image, favicon, theme-color

Status: resolved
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

- Modern Web Guidance Step 3 passed the source cross-check against the offline
  `dark-mode`, `icons`, and `performance` guides. The favicon uses an embedded
  SVG with default light fills and a `prefers-color-scheme` dark variant. Both
  variants meet the guide's 3:1 contrast target. The shell already has both
  media-qualified `theme-color` metas. The Worker declares its fixed light
  scheme in HTML and on `:root`. Its rendering CSS is inline and the card uses
  system fonts without fetching assets or running client scripts.
- Spec §8 requires a light preview and an inline favicon, so page-level dark
  styling, `light-dark()`, the CSS icon engine, and font preloads were omitted
  from the preview. The fixed 1200 × 630 Open Graph assets use PNG. Responsive
  image markup and lazy loading apply to in-page images.
- Compared the root raster and the course card source with the tokens and the
  SysCourse artboard's status tags, seat strip, and graph colors. The preview
  uses the same styling at card scale, with system typography and the existing
  milestone graph. The root image uses an illustrative graph because it has no
  course data.
- Before/after PNGs (local, git-ignored run folder): root
  `.scratch/website-redesign/run/shots/11/root-before.png` and `root-after.png`
  (`root-after.png` = `frontend/previews/root.png`); MATH 161 course card
  `course-before.png` and `course-after.png` in the same folder (lead rendered
  the worker's fixture HTML at 1200 × 630 with Playwright Chromium).
- 2026-12-07: resolved in change yoslrsqwuyyl.
