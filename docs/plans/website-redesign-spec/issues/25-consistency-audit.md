# 25: Alignment, contrast and consistency audit (runs last)

Status: needs-info. Superseded by [design consolidation](../../design-consolidation/spec.md). Awaiting inventory approval before page migration. Resolve here with slice 4. Do not run separately.
Blocked by: 24, 26, 27, 29, 30, 32 (it audits their UI too; if 30 or 32 are dropped, run without them)
Size: pattern
Touches: `frontend/src/ui/*.css`, `frontend/src/ui/tokens.css`, `frontend/test/tokens.test.mjs`, `frontend/test/browser-smoke.spec.mjs`, small markup fixes in templates and components.
Milestone: R3-D

## Work

Handover items 1–4, 6 and owner items 1 and "visually consistent" (2026-12-09).

1. **Title rows centred for real** (owner shot: "All courses" / "Fall 2026, end of
   registration", Courses, 1440 px, dark; and the Course page `OPEN` badge after a long
   serif title). Today's test (`browser-smoke.spec.mjs:1182-1226`, `expectCentred`)
   compares cap-trimmed boxes within 2 px and passes while the eye sees it off: a mostly
   lowercase serif title reads centred on its x-height. Centre captions and badges on the
   title's **x-height middle** (for EB Garamond: baseline + x-height/2) and measure it the
   same way: in the test, read the title's baseline and x-height from the font
   (`canvas.measureText` with the computed font, `actualBoundingBoxAscent` of "x") and the
   caption's ink box the same way; tolerance 1 px. Cover every title row and every badge
   next to a title, at 390 and 1440 px, light and dark, on Overview, Courses, Course
   (long title fixture) and the new panel heading from 29.
2. **One rule under the heatmap** (shot 1): remove the doubled rule; same check for every
   section head.
3. **Section captions** end at the rule's right end ("At close", shot 5), for every
   section head.
4. **On-highlight tokens** (handover item 2): `--on-highlight` ink and a track at ~25% of
   it, for text, fill bars and tracks on any yellow surface in both themes; a darker, less
   saturated yellow in dark mode. `tokens.test.mjs` checks ≥ 4.5:1 for text and ≥ 3:1 for
   the bar against the highlight, both themes. Muted text on paper ≥ 4.5:1 in dark mode
   (Q6).
5. **Strip separators** (Q2): one heavy rule before P3; P3, Drop and Close form one group
   with thin rules inside, like the P1 and P2 groups.
6. **Consistency of the new UI**: the profile control, dialog, "Can I register?" panel,
   `Your slot` column, verdict tags, change filter chips, theme `.seg` and
   tag filter use only the existing tokens, type scale, spacing scale and components;
   `npm --prefix frontend run lint` (including `lint:css-scale`) passes with no new
   exceptions. Fix whatever doesn't.

## Done when

- The extended geometry test passes at both widths and themes; `tokens.test.mjs` passes.
- `make check`, `make test-browser`, `make design-shots PAGE=overview|courses|course` in
  both themes, images in Comments for the owner's sign-off.

## Comments

- 2026-12-12 — The owner review found clipped verdicts and other inconsistencies in the unmerged audit. Follow the consolidation spec where its alignment, controls or state rules differ from this brief.
