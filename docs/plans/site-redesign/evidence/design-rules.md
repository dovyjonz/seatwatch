# SeatWatch design rules

The owner's taste, as rules. Each rule says where it applies, why, and the owner's words
with the date. Reasons the lead proposed were confirmed by the owner on 13 Dec ("your inferred reasons are okay"). A rule with a **Check** is measured by `audit/run.mjs`; the named
check runs on the mockup in phase A and on the generated site in phase B. Phase A built only
some of them; B1 builds the rest (`control-size`, `rhythm`, `one-line`, `gaps`, `align`, `boxes`,
`underline`, `disclosure`, `marks`, `rules`, `empty`, `chrome-height`; owner 14 Dec), so until then
those rules are checked by eye.

Sources: T3 threads "Round 3 Design Consolidation Spec" (6b3b9e75, 12 Dec) and "Dashboard
Design Consolidation" (877fe9e7, 12 Dec) with their 28 screenshots (ids below are the
attachment file prefixes); `../design-consolidation/handoff.md` (owner items 1–8, 12 Dec;
standing taste, 11 Dec); the owner's approval of `mockup.html` over `mockup-serif.html`
(12 Dec); the redesign handoff's standing rules (spec Decision 5).

Applies to: every page (Overview, Courses, Course, 404 and states), the slot strip and
header, the Mini App, and the Worker's `/preview/*` cards unless a rule says otherwise.

## Typography

1. **One family, two weights.** IBM Plex Sans only, weights 400 and 600. No serif, no
   condensed face, no third weight. Figures are tabular everywhere.
   Why: "the text inside the button does not look like it belongs to the website" and
   "everything is so mismatched in size"; the owner then chose the sans mockup over the serif one.
   Where: all text, including controls, charts and preview cards.
   <!-- 12 Dec 16:01 (ba28916d); 12 Dec approval of mockup.html; 16:34 "you can also change fonts" -->
   **Check:** `fonts` — every rendered text node's computed `font-family` starts with Plex
   and `font-weight` is 400 or 600; `font-variant-numeric` includes `tabular-nums` on numbers.

2. **Few sizes; emphasis is weight and position.** At most four text sizes site-wide
   (meta, body, section head, page title). The Course verdict is the only larger text.
   No big KPI figures, no stat bands.
   Why: "these big figures are just jarring"; "everything is so mismatched in size".
   Where: every page and state.
   <!-- 12 Dec 16:01 (c111cc34, e1882071); 11 Dec "only the Course verdict is large" -->
   **Check:** `type-scale` — distinct computed font sizes per page ⊆ the token scale; only
   `.verdict` exceeds the page-title size.

3. **No uppercase, no tracking.** Labels are sentence case at normal letter spacing.
   A3: no exceptions.
   Why: (confirmed by the owner 13 Dec): the uppercase tracked labels (COUNTS AS, MY SLOT, SECTIONS, BY TYPE)
   read as a different voice from the text around them; same complaint as rule 1.
   Where: labels, table headers, tags, buttons.
   <!-- crops 45453e0e, ae36b5c1, c74698ea, b79b9749 show the labels the owner flagged as "not proportional" -->
   **Check:** `type-case` — no computed `text-transform: uppercase`; `letter-spacing` ≤ 0
   except listed selectors.

4. **Controls are text-sized.** A control's visible text uses the body size and weight of
   the text around it, never smaller and never larger. Its visible box is no bigger than
   its text needs.
   Why: "the button is too big for text, counts as is not proportional"; "semester buttons
   are gigantic"; "All slots feels too small".
   Where: tabs, segmented filters, selects, Watch, disclosures, theme switch, links in rows.
   <!-- 12 Dec 16:01 (ba28916d, 551cf762-like crop e1882071, 03fedf01 "All slots") -->
   **Check:** `control-size` — each control's font size equals body size; visible box
   height ≤ line height + 8 px.
   Exception (owner 14 Dec, N2): sortable table headers keep the 13 px table-header size,
   matching the non-sortable headers beside them; `control-size` skips header sort buttons.

## Spacing and layout

5. **No wasted space.** Nothing is tall for its own sake: no empty bands, no stat rows,
   no fixed heights around short content, no sparse tables. Space between sections is one
   token everywhere.
   Why: "too tall, disproportional, too much wasted space"; "soo much wasted space";
   "way too much blank space".
   Where: every section, page head, the Courses side column, the Course head.
   <!-- 12 Dec 16:01 (692f53ba, 8a32e3c3, 232d81de); 16:24 (5fdba316, 9baa293d); 11 Dec "no wasted vertical space" -->
   **Check:** `rhythm` — gap between consecutive sections equals the section token (±1 px).

6. **Even rhythm.** A section head owns the gap below it; the distance from a head's rule
   to the first line of its content is the same in every section on every page.
   Why: "Under Watching, the text is too close to the divider compared with other
   sections"; "vertical spacing on the text is all over the place"; "whats up with the spacing".
   Where: section heads, tables, empty-state sentences, disclosures.
   <!-- 12 Dec owner item 8; 16:01 (42e3a438); 16:24; 11 Dec "even vertical and horizontal spacing" -->
   **Check:** `rhythm` — rule-to-first-text distance identical (±1 px) for every section head.

7. **One-line heads and rows.** Section heads are one line at 768 and 1440. Table headers
   never wrap; desktop table rows are one line.
   Why: "table is just bad, columns are too tall due to wrapping"; "full by in spring wraps
   awkwardly and breaks symmetry with the table to the side".
   Where: section heads, every table.
   <!-- 12 Dec 16:01 (fc81f622, 461bf987 → b79b9749); 11 Dec "one-line headers" -->
   **Check:** `one-line` — `th` and section heads are one line box high at ≥768; `td` too at 1440.

8. **What belongs together sits together.** A control sits next to the thing it changes;
   a group of filters is one cluster, not spread across the width.
   Why: "with seats is far too removed"; "department all is just disproportionate".
   Where: Courses filters, Course head (term switch, Watch), Watching actions.
   <!-- 12 Dec 16:01 (e8415495 → ae36b5c1, 8a32e3c3 → c111cc34) -->
   Checklist item (not measurable).

9. **Neighbours keep one gap.** Items on one line (code and title, a tag and its text, a
   time and its countdown, a breadcrumb and its title) are separated by one gap token,
   never more and never touching.
   Why: "open is too close, also awkward spacing between the code and title"; "in 9d feels
   too distant"; "courses ant is too high up".
   Where: titles, rows, the strip, the verdict line.
   <!-- 12 Dec 16:01 (325b30aa, c7c19271, 86a6bc50) -->
   **Check:** `gaps` — inline siblings in marked groups are separated by the gap token (±1 px).

10. **Visible alignment.** Blocks side by side share top and bottom edges. A column's header
    and its cells share an edge (numbers right, text left). Same-size neighbours share a
    first baseline; nothing floats in the middle of a wrapped title.
    Why: "two columns of text are so unbalanced"; "breaks symmetry with the table to the
    side"; tags "flush right now and it looks strange"; "PHYS 370's code and title aren't
    horizontally aligned".
    Where: tables, two-column sections, titles.
    <!-- 12 Dec 16:01 (61607983, 461bf987, b8f5e5d0); owner item 4 -->
    **Check:** `align` — each `th` and its column's cells share the left or right edge (±1 px).

## Controls

11. **Nothing boxed except real text inputs.** Tabs, filters, selects and actions are text;
    only a text field has a box (a bottom rule).
    Why: "The Counts as select looks out of place"; "no heavy boxed buttons or selects".
    Where: all controls.
    <!-- 12 Dec owner item 7 (45453e0e); 11 Dec standing taste -->
    **Check:** `boxes` — no element other than a text input paints three or more borders or
    an outline at rest.

12. **Hit areas, not visible size.** Every interactive target is at least 32 × 32 px, and
    44 × 44 px on a coarse pointer, using padding or a pseudo-element so the visible control
    does not grow.
    Why: (confirmed by the owner 13 Dec): rule 4 keeps controls small; this keeps them usable on phones.
    Where: all controls, star, ×, strip cells, disclosures.
    <!-- redesign handoff standing rules (Decision 5) -->
    **Check:** `hit-target` (named `hit-area` before 14 Dec) — `elementFromPoint` across a 32 (44 coarse) px box centred on each target returns the target.

13. **One primitive per job.** One style for navigation and mode tabs, one for few-option
    filters, one for long-list selects, one for actions, one for links. No page invents a
    variant.
    Why: "Theme buttons differ from every other button"; "there is not consistent
    hierarchy, buttons. everything still feels mismatched".
    Where: all controls.
    <!-- 12 Dec owner item 1; 16:01 closing note -->
    **Check:** B1 lint — control classes only from the component stylesheet's list.

14. **Nothing is underlined at rest.** The selected option of a tab set, nav, filter list or
    switch is shown by ink colour and weight 600 (unselected: muted, 400), with its width
    reserved so the switch does not shift layout. Links and actions underline on hover only.
    Exception, unified 14 Dec (owner: "Edit profile is underlined, while other buttons like this
    are not. Create and apply a unified style"; first raised in the D1 review): every text
    control is one of three kinds, styled by kind, never by place.
    - Command: acts now and has no chevron (Edit profile, Set profile, Save profile, Clear,
      Cancel, Reload, Open Overview, Clear filters, Clear search, Copy watch list, View
      professors, View sections, Show all sections, Reset, a link inside a sentence). Underlined
      at rest (`.action`, offset 4 px). `textButton()` always renders this style.
    - Expander or disclosure: shows more in place (Why, Graph data, "5 more recitations",
      "Show 12 more", Profile, Theme, Import in Telegram). A chevron, no underline.
    - Selection or navigation: tabs, nav, switches, stars, course/professor/department links in
      tables, breadcrumbs. Weight, glyph or position; underline on hover only.
    Telegram chrome (Mini App Back in the Telegram bar) follows Telegram, not this rule.
    Why: an underline alone tells a command from plain text; the owner found "Edit" unclickable
    without it, and the same command ("Clear filters") was underlined in one place and not in
    another.
    Revised 13 Dec (checkpoint 2), replacing "underline means selected tab".
    Why: "You can use other ways to highlight the chosen option, not necessarily underlining";
    the selected ECON "is not clear (overlap with the horizontal fill bar)"; the underlined slot
    line "is a bit strange". An underline collides with rules and bars, which are everywhere here.
    Where: nav, term switch, Sections by slot tabs, level filter, department list, theme switch,
    the slot line, every link.
    <!-- 12 Dec owner item 1 (40b833c3); 13 Dec checkpoint 2 items 1, 2, 10 -->
    **Check:** `underline` — no computed text-decoration underline or bottom border under text at
    rest, except commands styled by `.action` (checked by `action-style`); selected controls have
    weight 600.

15. **Disclosures carry a chevron** that turns with the state.
    Why: (confirmed by the owner 13 Dec): the reader must see that more is one click away (progressive disclosure).
    Where: "All slots", "6 more recitations", "How the forecast works", profile.
    <!-- redesign handoff standing rules -->
    **Check:** `disclosure` — every `[aria-expanded]` or `summary` contains the chevron mark.

## Marks and colour

16. **One mark per meaning.** Yellow means "you or now" and nothing else. Verdict colours
    (open, risky, full) appear only on forecast and status text, never as fills or borders.
    Why: thick outlines in the strip had "meaning unclear"; "what is the purpose of this
    black bar??".
    Where: strip, tables, heatmap, graphs, the verdict.
    <!-- 12 Dec owner item 2; 16:01 (7fc61e13) -->
    **Check:** `marks` — the highlight colour paints only on elements marked `data-you` or
    `data-now`; verdict colours only as `color` on verdict text.

17. **No status dots, outlined badges or double rules.** Rules are single and continuous
    across a table row.
    Why: "this double line pains me greatly"; "why in this table the divider is breaking but
    in others it is not?"; "even the word open is not centered inside of the rectangle".
    Where: tables, section heads, strip, status.
    <!-- 12 Dec 15:31; 16:01 (fe856cb8); 16:09 -->
    **Check:** `rules` — no two horizontal rules within 6 px of each other; a row's bottom
    rule has no gaps wider than 1 px.

18. **Every mark explains itself.** A mark the reader cannot decode without asking (an
    outline, a bar, a tint) gets a legend in words beside it, or goes.
    Why: "what is the purpose of this black bar??"; "Thick outlines ... meaning unclear".
    Where: strip, heatmap, sparklines, section bars, graphs.
    <!-- 12 Dec 16:01 (7fc61e13); owner item 2 -->
    Checklist item (motivated-move audit).

## No clipping

19. **Nothing clips, ever.** Times, codes, verdicts and numbers never truncate. Long names
    wrap at word boundaries; only a professor or program list may truncate, with the full
    text in a tooltip.
    Why: "this is borderline clipping"; "this is outright clipping"; "clipping profile";
    "omg clipping".
    Where: everything, at 390, 768 and 1440, with worst-case data.
    <!-- 12 Dec 16:01 (679e9a23, 022c0193, 84dea67f, 6a7ae000) -->
    **Check:** `clip` and `overflow` (spec A5).

## Copy

20. **Few middle dots.** Use a comma, a line break or a column instead. At most one `·`
    per line of text.
    Why: "i don't like the overuse of center dots".
    Where: all copy, headers, rows, the profile.
    <!-- 12 Dec 12:03 -->
    **Check:** `copy` — no text node contains two or more `·`.

21. **Compact countdowns, beside their time.** "in 9d 4h", "in 21h", "in 35m": no space
    between number and unit, two units at most, one formatter everywhere. The countdown
    sits right after the time it counts down to.
    Why: "can you actually change to in 9d 4h without spaces? it reads a bit better"; "in 9 d
    feels too distant".
    Where: strip, verdict, Watching, Mini App.
    <!-- 12 Dec 16:01 (246aa4cc, c7c19271) -->
    **Check:** `copy` — no text matches `/\d+ (d|h|m)\b/` or `/\d+ min\b/`.

22. **No placeholder words.** No abbreviations invented by the site ("perm", "not
    listed"); a state says what it means in plain words or shows the dash with an
    explanation. Registrar codes (P1 Y3, 1L, PLb) stay.
    Why: "'perm' and 'not listed' look like placeholder text".
    Where: tables, rows, verdicts.
    <!-- 12 Dec owner item 5 -->
    Checklist item.

23. **No slop tells.** No tagline under every title, no eyebrows, no decorative markers, no
    copy that leaks implementation detail, no marketing words.
    Why: the owner's two references (godobject "10 tells of slop", "motivated move").
    Where: all copy and decoration.
    <!-- redesign handoff, 12 Dec -->
    Checklist: `audit/tells.md`, `audit/motivated-move.md`.

## Phase and state

24. **Phase leads the page.** Before opening, the timetable and Watching lead; during
    registration, seat movement leads; after close, the historical comparison leads.
    <!-- redesign handoff, 12 Dec (Decision 5) -->
    Why: (confirmed by the owner 13 Dec): the reader's question changes with the phase.

25. **Empty becomes a sentence.** A component with nothing to show is replaced by one
    sentence; never an empty frame, an empty graph or a row of zeros.
    Why: (confirmed by the owner 13 Dec) from the flagged empty heatmap and zero stats (crops 08f5ec92,
    bcf34550, c111cc34).
    <!-- redesign handoff standing rules; design-consolidation item 6 -->
    **Check:** `empty` — no table with zero body rows, no chart without data marks, no
    stat equal to 0 shown before opening.

## Motion

26. **Motivated moves only.** Motion shows a change of state, keeps the reader oriented, or
    points at the next action. Only `transform` and `opacity`; no layout shift; CSS
    transitions, View Transitions and `@starting-style` before JS; never on repeated actions
    or text being read; nothing loops on static state; honour reduced motion and forced
    colours.
    Why: the owner's "motivated move" reference.
    <!-- 12 Dec, Decision 6 -->
    **Check:** `motion` — under `prefers-reduced-motion: reduce`, no running animations and
    all durations 0s.

27. **Phone chrome stays small.** On a phone the shared chrome (header, slot strip) never
    takes more than a glance of the screen: the expanded slot strip is a compact one-row-per-round
    table (≤ 120 px at 390), never auto-opens, and the collapsed line is one line.
    Why (confirmed by the owner 13 Dec, "i guess so"): the content the reader came for must stay
    in the first screen; the 11-cell grid pushed Watching below the fold.
    Where: slot strip, header, Mini App top.
    <!-- 13 Dec, owner: "i don't like this on the mobile website. too large" (crop of the expanded phone strip, attachment a0df9dbe) -->
    **Check:** `chrome-height` — at 390, header + expanded strip ≤ 260 px; collapsed ≤ 150 px.

28. **Rows in a grid share columns.** In any compact table or grid (strip, recap, lists),
    every row puts the same kind of value in the same column; a short last row still uses the
    same columns, never its own spacing. One weight per column.
    Why: the expanded phone strip's last row "here not aligned" (13 Dec).
    Where: slot strip, recap, every table.
    <!-- 13 Dec checkpoint 2 item 5 -->
    **Check:** `align` (rule 10) extended to grid rows.

29. **Graphs answer on touch.** Every graph has a readout: hover, held touch or arrow keys
    select a slot and show its time, seats taken, capacity and last term's value. Capacity is
    visible on demand (a Seats view with the capacity line), not only as a share.
    Why: "make the graph interactable, like previously. also capacity data is important sometimes".
    Where: Course and Overview graphs, Mini App.
    <!-- 13 Dec checkpoint 2 item 12; ledger rows 192, 197, 198 -->
    Checklist item; readout keyboard path covered by `focus-clip`.

30. **Tables fill their section.** Every data table (Sections by slot, Graph data, recap,
    Watching, Courses, Professors) spans the full width of its section rule. The slack goes to
    one text column (professor, course title, slot label); numbers stay right-aligned at the
    column edges. A table with one or two rows is no exception. Phones keep the rule-28 grid.
    Why: "this table in sections by slot is awkwardly thin, especially as others are wide.
    same with graph data".
    Where: every table, all screens and phases.
    <!-- 13 Dec 15:4x owner, screenshot of PHYS-style 1-row Sections by slot; supersedes the
    round-2 instruction "columns size to content" for table width -->
    **Check:** `table-width` (new) — each `table` in a `.section` is within 1 px of its section
    head's rule width at 768 and 1440.
    Exception (owner 14 Dec, A5 audit: "allow"): at tablet width (600–899 px container) the Every
    slot table (`.heat-every`) may be wider than its section and scrolls sideways inside its own
    wrapper; the page itself never scrolls sideways. The check measures the wrapper, not the table,
    for `.heat-every` at 768.

31. **Tables in one section line up.** Tables that share a section (the Lectures, Recitations and
    Labs groups in Sections by slot; a table and its "N more" continuation) use one column
    template: same columns in the same order, same column widths, so headers and cells line up
    vertically across the tables. Single-line rows and headers share a height. Wrapped rows grow with consistent padding.
    Why: "i would also like the tables to be as consistent within the section as possible (cells
    same height, column headers aligned, etc.)".
    Where: every section with more than one table, all screens and phases.
    <!-- 13 Dec owner, after rule 30 -->
    **Check:** `table-align` (new) — in each `.section`, headers with the same text share a left
    and right edge (±1 px) across tables, and body rows share one height (±1 px), at 768 and 1440.

32. **Every table has a sensible default order, never plain alphanumeric.** The default sort
    answers the table's question. Sections: grouped by type (Lecture, Recitation, Lab, Other), then
    natural number within the type (1L, 2L, 3L; 1R, 2R…; 1PLb, 2PLb…, never 1L, 1PLb, 1R, 2L).
    Courses: department, then natural course number. Time logs: newest first. Slots: registration
    order. Professors: seats left, then name. People as lists: name. Departments: registrar code (owner decision, 15 Dec 2026). Sorting by a
    column (P6) is natural/numeric, with "—" and missing values last in both directions.
    Why: owner screenshot of Every slot interleaving 1L, 1PLb, 1R: "make sure that every table uses
    sensible sort, not just alphanumerical".
    Where: every table, all screens and phases.
    <!-- 13 Dec owner, during round C1 -->
    **Check:** a2shot assertions on the default row order of Sections by slot (both tabs), Courses
    and Watching.

33. **A section keeps one structure across phases, tabs and states.** Within a section (e.g.
    Sections by slot), before/during/after and every tab use the same grouping, the same group
    names, the same columns and the same header affordances (sort arrow shown the same way). The
    state ("P3: Slot not open yet", "at close") changes a caption line or cell values, never the
    structure. Section types use the real type names (Lectures, Tutorials, Recitations, Labs,
    Seminars…); "Other" only for a type the registrar code does not name, never for a known type.
    Why: owner screenshots of Sections by slot (grouped "Lectures, 1 / Other, 3" during; ungrouped
    when the slot is not open; "Tutorials, 3" at close): "a bit confusing that in this section
    everything changes between tables (groupings, Other, etc.)".
    Where: every section, all screens and phases.
    <!-- 13 Dec owner, during round C1 -->
    **Check:** a2shot: for PHYS 162 and ECON 101, the group labels and column headers of Sections by
    slot are identical across before, during (slot open and not yet open) and after.
    Exception (owner 14 Dec, A5 audit, lead rec accepted): the last column is phase-specific by
    owner decision at C1, "In {current slot}" (was "Slot gain"; renamed by the owner 14 Dec to match
    the Courses lists) during registration and "Full by" before/after, in the same
    column position. The Every slot tab appends one column per registration slot after the shared
    columns on desktop. Owner decision, 15 Dec 2026: phones and the Mini App put the
    professors on one full-width line after each section’s data. Every slot and the prior-term
    tab show the sticky Section code followed by slots, with the names line pinned to the
    visible area. Open at your slot or the current slot. Show earlier-slot estimates wherever the model has one.

34. **Table rows stay one line tall when the width allows.** A text column (Professor, Course,
    Course and section) that wraps while another column in the same table has spare width is a
    bug: give the slack to the column that wraps (Status and numbers get a fixed width that fits
    their longest value) so every row keeps the minimum row height. Wrapping is the fallback only
    when the table has no spare width (phone), and then a name wraps once, never a short header
    into three lines.
    Why: owner 13 Dec on Every slot at 1440 (Professor names wrapped to two lines next to a mostly
    empty Status column): "make the professors column a bit wider? there is plenty of horizontal
    space" and "this is applicable to all tables, try to make rows with minimal vertical height (if
    it is appropriate)".
    Where: every table, all screens and phases.
    <!-- 13 Dec owner, consistency pass -->
    Revised 13 Dec (owner after C2: "perhaps i was a bit too strict with rule 34, now it looks
    crowded, as if there is not enough space"): minimum height is not the goal. Course lists
    (Courses, Watching) keep 6px block padding in every cell, so a wrapped title never touches the
    row rules; one-line text is still preferred where width allows.
    Owner decision, 15 Dec 2026: phone course titles and watched section lists may wrap so
    readers can see the full text on touch screens.
    **Check:** proposed: audit `row-height`: at widths >= 900px, no data row taller than the table's
    minimum row height while another cell in that row's table has >= 4rem free inline space.

35. **Change logs show net change per section per slot.** Seat-count changes are totalled per
    section per slot; a section whose drops and re-adds cancel out within a slot is not listed.
    Structural changes (section added or removed, professor, time, capacity) are listed one by one.
    Each slot group shows at most 5 rows, then "N more in <slot>". One meta line in the log says
    that changes are totalled per slot.
    Why: owner 13 Dec: "I am a bit worried about section enrollment spam in changes, as there is a
    sort of brownian motion possible on some courses with people dropping and registering."
    Where: Course Changes log, Overview Section changes today; phase B builds the netting in the
    read model, not in the page.
    <!-- 13 Dec owner, C2 review -->

36. **One search box.** The header search filters the Courses list as you type. The first
    active chip names the query, the filter count includes it, and the results caption names
    the query and match count. The header search remains visible on phone, including in the
    Mini App. The Counts as picker remains in the filters.
    On 14 Dec 2026, the owner showed two fields holding different queries and said
    “filters from two searches overlap, which can cause a little confusion”. The owner chose
    one field and added “make sure it is understood by people to use that one”.
    The `one-search` case in `run/a2shot.mjs` checks filtering and clearing at 1440 and 390 px.

37. **Long text gets the full row on phones.** Instructor lists, priority cohorts,
    course titles and change descriptions get their own line when numbers would
    squeeze the text. Keep numbers aligned together and use one rule per logical row.
    Section instructor lists use the same full-width line on desktop when the
    Professor column cannot hold them in two lines. Owner decision, 15 Dec 2026.

38. **Table and list rows share one rhythm.** Rows have real block padding and a
    minimum height of 36 px on desktop and 44 px on phones. Wrapped text uses its
    own font’s line height. Two lines belonging to the same item sit 2–4 px apart.
    Each item gets even space above and below its text and one rule. Touch targets
    extend outside the visible controls without adding row height. The compact
    slot strip retains its own spacing. Owner decision, 15 Dec 2026.

## Spec-mandated checks (not owner taste)

From spec A5: `overflow`, `clip`, `overlap`, `focus-clip`, `contrast` (4.5:1 text, 3:1 marks).

## Tokens (A3)

WCAG relative luminance ratios computed from the OKLCH tokens with `node run/a3contrast.mjs`.
The light Telegram hint is darkened from #999 to about #6e6e6e so it also passes on hover.
The light Telegram link is darkened for text contrast. The dark Telegram hint retains #aaa.

| Frame | Pair | Light | Dark | Minimum |
| --- | --- | ---: | ---: | ---: |
| Web | ink on paper | 18.29:1 | 15.09:1 | 4.5:1 |
| Web | ink on hover | 16.53:1 | 13.63:1 | 4.5:1 |
| Web | muted on paper | 5.97:1 | 6.53:1 | 4.5:1 |
| Web | muted on hover | 5.39:1 | 5.90:1 | 4.5:1 |
| Web | open on paper | 6.04:1 | 8.42:1 | 4.5:1 |
| Web | open on hover | 5.46:1 | 7.61:1 | 4.5:1 |
| Web | risky on paper | 6.50:1 | 8.60:1 | 4.5:1 |
| Web | risky on hover | 5.88:1 | 7.77:1 | 4.5:1 |
| Web | full on paper | 6.57:1 | 6.62:1 | 4.5:1 |
| Web | full on hover | 5.94:1 | 5.98:1 | 4.5:1 |
| Web | on-hl on hl | 12.77:1 | 7.64:1 | 4.5:1 |
| Web | Yellow sparkline tick on paper | 3.65:1 | 7.56:1 | 3.0:1 |
| Web | Yellow sparkline tick on hover | 3.30:1 | 6.83:1 | 3.0:1 |
| Web | Heat ramp top on paper | 14.81:1 | 11.99:1 | 3.0:1 |
| Web | Heat numbers at 55% | 7.54:1 | 6.18:1 | 4.5:1 |
| Web | Heat numbers just above 55% | 8.74:1 | 7.81:1 | 4.5:1 |
| Web | Current chart line on paper | 18.29:1 | 15.09:1 | 3.0:1 |
| Web | Historical chart line on paper | 5.97:1 | 6.53:1 | 3.0:1 |
| Mini | ink on paper | 21.00:1 | 16.09:1 | 4.5:1 |
| Mini | ink on hover | 18.98:1 | 16.36:1 | 4.5:1 |
| Mini | muted on paper | 5.13:1 | 6.93:1 | 4.5:1 |
| Mini | muted on hover | 4.63:1 | 7.04:1 | 4.5:1 |
| Mini | open on paper | 6.04:1 | 7.49:1 | 4.5:1 |
| Mini | open on hover | 5.46:1 | 7.61:1 | 4.5:1 |
| Mini | risky on paper | 6.50:1 | 7.64:1 | 4.5:1 |
| Mini | risky on hover | 5.88:1 | 7.77:1 | 4.5:1 |
| Mini | full on paper | 6.57:1 | 5.89:1 | 4.5:1 |
| Mini | full on hover | 5.94:1 | 5.98:1 | 4.5:1 |
| Mini | on-hl on hl | 12.77:1 | 7.64:1 | 4.5:1 |
| Mini | Yellow sparkline tick on paper | 3.65:1 | 6.72:1 | 3.0:1 |
| Mini | Yellow sparkline tick on hover | 3.30:1 | 6.83:1 | 3.0:1 |
| Mini | Heat ramp top on paper | 20.59:1 | 12.89:1 | 3.0:1 |
| Mini | Heat numbers at 55% | 6.75:1 | 5.91:1 | 4.5:1 |
| Mini | Heat numbers just above 55% | 15.07:1 | 8.52:1 | 4.5:1 |
| Mini | Current chart line on paper | 21.00:1 | 16.09:1 | 3.0:1 |
| Mini | Historical chart line on paper | 5.13:1 | 6.93:1 | 3.0:1 |
| Mini | Telegram link on paper | 5.84:1 | 7.37:1 | 4.5:1 |
