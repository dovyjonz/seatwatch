# 05: SVG step graph, sparklines and scrub readout

Status: ready-for-agent
Blocked by: none (use fixture series; ticket 01's tokens are only CSS variables, so reference them by name)
Size: subtle
Touches: `frontend/src/model/graphScale.mjs` (new), `frontend/src/components/stepGraph.ts` (new), `frontend/src/components/sparkline.ts` (new), `frontend/test/graphScale.test.mjs` (new), `frontend/src/ui/graph.css` (new, own file to avoid the components.css hot file)
Milestone: A

## Work

Implement spec §6 exactly. Marks are in design.md §2.16; spec §6 gives the geometry in px and fractions, and the spec wins. The component
takes plain inputs and knows nothing about manifests:

```
renderStepGraph(el, {slots, now, termState, series: {taken, capacity, prev?},
  bands: {unavailable?: [[t0,t1]…]}, events: [{t, colour, label}], ariaName, prevName,
  limitingLeft})
```

- `graphScale.mjs`: the time → x mapping with stretched minutes, the P3 rule, the
  `before` gutter, the y scale (nice max), rescaling the previous term to the current
  capacity (aligned by round and group when slot counts differ, spec §6), marker merging (< 8 px) with lane placement, and the
  readout text.
- SVG drawn with DOM APIs (no innerHTML of data). The viewBox matches the rendered width
  via ResizeObserver. Text sizes in px. All colours from CSS variables, so dark mode
  works.
- Scrub readout: pointer and touch-drag, plus keyboard on the focused graph
  (`tabindex="0"`; ←/→ by slot, Home/End, Esc). There is no zoom, pan or pin.
- The visually hidden data table for screen readers.
- `sparkline.ts`: 96×20 and 120×24 variants with hairlines per spec §6.
- Before deleting `chart.ts`, read the readout and context logic there (~500–560) and
  reuse the milestone-context wording style (`P1 Y3 → P1 Y2`) in the readout.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve: accessibility, accessible-generated-content, complex-shapes, interactions-in-complex-layouts, motion, performance. Search for any other UI pattern you build. Record what you used in Comments (spec Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (spec Acceptance 18).
- Spec Acceptance 9 passes.
- A dev page (`frontend/dev/graph.html`)
  renders the SysHome and SysCourse fixture series. Side-by-side screenshots against
  those artboards, at 1280 light and dark, go in Comments.
- `make check` is green.

## Comments
