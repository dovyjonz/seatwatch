# 05: SVG step graph, sparklines and scrub readout

Status: resolved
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

- Modern Web Guidance Step 3 cross-check used all six offline guides.
  `accessibility` and `accessible-generated-content` informed the SVG name,
  scoped data table, DOM text, focus outline, keyboard announcements and
  touch handling. `complex-shapes` informed the SVG marks. `motion` and
  `performance` informed the static frame, resize-driven redraw and
  frame-batched pointer updates. `interactions-in-complex-layouts` was checked
  for containment. CSS masking serves clipped artwork, so the marks use SVG
  paths and rectangles. The graph is small and above the fold, so it does
  not need deferred rendering or paint containment, which would clip focus
  outlines. It uses no transitions. The keyboard-only status region lives
  with the graph because the component can render before it has a page shell.
  Spec §12 excludes adding axe. The separate `js` guide for Intl formatting
  was unavailable offline.
- Compared geometry, marks and fixture series with SysHome and SysCourse.
  Spec §6 sets the 2px taken line, rendered-size type, last-column time scale
  and deadlines. The dev page uses a main landmark, nested headings and
  labelled reference SVGs. From the repo root, run
  `cd frontend && npx --offline vite --base / --strictPort` and open
  `http://localhost:5173/dev/graph.html`. The `?variant=fixture` and
  `?variant=artboard` views show each version at the same width. The lead
  will capture the 1280px light and dark screenshots.
- At Overview width, SVG text is measured in one pass after redraw. Wide
  slot dates use weekday and time, the before label clears the first tick,
  and the capacity label drops below the line if it overlaps OPEN NOW.
  Ended-term scrub readouts include the Astana date and time.
- Graph times are epoch milliseconds and `now` is `asOf`. Previous-term
  readout numbers are the observed seat counts. The plotted line uses the
  rescaled values. The legacy unavailable-interval helper remains in the old
  chart module until ticket 12 removes it.
- 2026-12-07: resolved in jj change lmmszvpklwww. Lead allowed frontend/dev/graph.html + fixtures beyond Touches. Known polish for 09/16 (check with real fonts): at Overview width the now line runs through the "N left" label and the "OPEN NOW" label. Screenshots: .scratch/website-redesign/run/shots/05/.
