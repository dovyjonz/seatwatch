# A5 reference audit — The motivated move

The inventory groups repeated uses of the same treatment and lists distinct signals separately. It covers the public web and Mini App views in `mockup.html`. The opt-in scenario picker belongs to the review harness. Evidence includes the [Overview before opening](frames/overview-before-web-1440-light-demo.png), [Overview after close](frames/overview-after-web-1440-light-demo.png), [Mini App during registration](frames/overview-during-mini-390-dark-demo.png), [Course](frames/phys-162-during-web-1440-light-demo.png), [Courses](frames/courses-during-web-390-light-worst.png), [Every slot](../run/shots-a2/PHYS%20162-during-web-1440-light-v222111-every-slot-selected.png), [Seats readout](../run/shots-a2/PHYS%20162-during-web-390-light-v222111-seats-p2-y3.png), [profile edit](../run/shots-a2/overview-before-web-390-light-v222111-profile-dialog.png) and [animation review](review-animations.md). See the [local reference notes](../run/references-tells-motivated-move.md).

## Eight smells

| # | Smell | Verdict | Evidence |
|---|---|---|---|
| 1 | Monospace eyebrows and tactical furniture | absent | `.crumb` is a navigation path. Timetable codes and course IDs identify records. [Course](frames/phys-162-during-web-1440-light-demo.png) |
| 2 | Context leakage in copy and headers | absent | Timetable publication, forecast freshness and reload messages are student-facing. [Asset error](../run/shots-a2/overview-during-web-390-light-v222111-asset-error.png) |
| 3 | Pulsing badges and fake telemetry | absent | `.tag` is static classification. Forecast and live seat statuses change when the data changes. [Course](frames/phys-162-during-web-1440-light-demo.png) |
| 4 | Generic purple or aurora | kept with reason | One gradient, `.heat-swatch`, explains heatmap values. Yellow is reserved for personal timing and the active slot. [Every slot](../run/shots-a2/PHYS%20162-during-web-1440-light-v222111-every-slot-selected.png) |
| 5 | Fingernail cards and card inception | absent | `.grid-table` and `.shead` organize rows. `.profile-body` bounds a single transient menu. [Overview](frames/overview-before-web-1440-light-demo.png), [profile edit](../run/shots-a2/overview-before-web-390-light-v222111-profile-dialog.png) |
| 6 | Emoji and icon over-decoration | absent | Chevron, stars, cross and sort arrow each communicate a control or state. Telegram shell glyphs retain their host roles. [Course](frames/phys-162-during-web-1440-light-demo.png), [Mini App](frames/overview-during-mini-390-dark-demo.png) |
| 7 | Performative marketing copy | absent | “Seats taken by slot,” “Filter courses” and “Open Overview” name the task or action. [Courses](frames/courses-during-web-390-light-worst.png), [404](../run/shots-a2/not-found-before-web-390-light-v222111-404.png) |
| 8 | Second-order tasteful AI trap | absent | Plex tabular figures and neutral surfaces serve the timetable and data tables. [Course](frames/ant-140-before-web-768-dark-worst.png) |

## Section 4 checklist

| Check | Pass condition | Red flag | Result and evidence |
|---|---|---|---|
| Motivation | Motion, gradients and borders communicate state or hierarchy | Decoration for its own sake | Pass. Menu motion locates the disclosure, the gradient is a data scale and rules separate rows or delineate menus. The stacked selection rule in Every slot is marked for removal under the owner's rule. [Motion](review-animations.md), [Every slot](../run/shots-a2/PHYS%20162-during-web-1440-light-v222111-every-slot-selected.png) |
| Eyebrows | Monospace tags and numbers are reserved for terminal output or identifiers | Numbered monospace headings | Pass. Codes identify courses and sections. The interface uses Plex Sans throughout. [Course](frames/phys-162-during-web-1440-light-demo.png) |
| Telemetry | Badges identify important, changing or exceptional states | Always-on or pulsing badges | Pass. Seat outcomes are literal text. Counts-as labels name requirement categories. [Course](frames/phys-162-during-web-1440-light-demo.png) |
| Leakage | Copy concerns the student's task | Framework, prompt or implementation copy | Pass. Errors name what failed and offer a next action. [Asset error](../run/shots-a2/overview-during-web-390-light-v222111-asset-error.png) |
| Copy voice | Literal task nouns and verbs | Promotional jargon | Pass. “All slots,” “Graph data,” “Watching” and “Open Overview.” [Overview](frames/overview-before-web-1440-light-demo.png), [404](../run/shots-a2/not-found-before-web-390-light-v222111-404.png) |
| Containers | Spacing and type organize content | Repeated rounded cards | Pass. Sections use headings and rules, data uses rows and transient menus have a perimeter. [Overview](frames/overview-after-web-1440-light-demo.png), [profile edit](../run/shots-a2/overview-before-web-390-light-v222111-profile-dialog.png) |
| Iconography | Restrained icons with dedicated meaning | Emoji decoration | Pass. Watch and slot override stars are differentiated by placement and the explicit override legend. [Overview](frames/overview-before-web-1440-light-demo.png) |

## Flourish inventory

| Flourish | Where | Motivation | Keep / cut |
|---|---|---|---|
| 120 ms chevron rotation | `.chevron` on pointer-activated summaries and expanded action buttons | State change — opening or closing a disclosure | keep |
| 160 ms enter / 120 ms exit opacity and transform, anchored top-right | `#profile > .profile-body` | Orientation — links the out-of-flow panel to Profile | keep |
| 160 ms enter / 120 ms exit opacity and transform, anchored top-right | `#theme > .profile-body` | Orientation — links the panel to Theme | keep |
| 160 ms enter / 120 ms exit opacity and transform, anchored top-right | `.watch-actions details > .profile-body` | Orientation — connects the instructions to Import in Telegram | keep |
| Immediate chevron and sort direction transforms | `details[open]`, `[aria-expanded=true]`, `[aria-sort=descending] .sort-arrow` | State change — remains legible under keyboard, reduced motion or forced colours | keep |
| Yellow cell fill | `.slot-body [data-you].highlight` and `.heat-every [data-you].highlight` | Orientation — locates the student's registration slot | keep |
| Yellow countdown backing | `.verdict .highlight[data-you]` | Next action — makes time to the student's registration slot scannable | keep |
| Translucent yellow chart band with a contrasting edge | `.chart-band[data-you]` | Orientation — maps the student’s slot to the time series. The edge meets 3:1 against the plot background in both themes | keep |
| Yellow chart line and matching key | `.chart-now[data-now]` and `.key-line.now[data-now]` | Orientation — maps the active slot to the chart | keep |
| Yellow sparkline tick | `.spark .tick[data-you]` | Orientation — shows the student's slot against historical enrollment | keep |
| Yellow recap label | `.recap-current[data-now]`, with a scoped yellow bar treatment for a personal recap mark | Orientation — identifies the active row in the slot recap | keep |
| Green, ochre and red ink | `.open`, `.risky`, `.full` in lists and the Course header and verdict | State change — quick scan of seat availability with explicit text | keep |
| Opaque theme and muted ink palette | `--paper`, `--ink`, `--muted`, past slots, unselected options, metadata and secondary course names | Orientation — separates task-critical and contextual text in each theme | keep |
| Telegram blue and focus colours | Mini App back/close, overflow glyph and host chrome tokens; forced-colour system inks | Next action — locates host navigation and maintains system legibility | keep |
| Neutral hover and active background | `.grid-table tbody tr:hover`, `.tab`, `.tbtn`, `.star`, `summary` | Orientation — tracks the current row or pressed target | keep |
| Focus rings | Focus-visible controls, selects, heat slot headers, chart SVG, and revealed skip link | Next action — shows where keyboard activation will land | keep |
| Underline on hover | Links, text actions, summaries, slot disclosure text and course code links | Next action — confirms what can be opened | keep |
| Underlined inline and menu actions | `.inline-action` in errors, empty states and Profile | Next action — distinguishes an action from its surrounding sentence or options | keep |
| Search baseline | `.search` in the shared header, Courses filters and programme search | Next action — marks an editable text field | keep |
| Single menu border | `.profile-body` on Profile, Theme and Import in Telegram | Orientation — shows which controls belong to the open menu over nearby content | keep |
| Horizontal chrome and timetable rules, vertical desktop slot dividers | `.top`, `.slotline`, `.slot-desktop` and `.slot-mobile` | Orientation — sets boundaries between navigation and timetable slots | keep |
| Section, department, list and log rules | `.shead`, `.deps li`, `.grid-table`, responsive Courses/Watching rows and `.change-list` | Orientation — separates adjacent data and headings without card containers | keep |
| Semibold selected heat column and slot readout | `.heat-every [data-active]` and `.heat-readout` | Orientation — the header, values and readout identify the selected slot with one row rule | keep — `a2shot` checks weight, sole row rule and readout after keyboard selection |
| Heat cells and gradient key | `.heat-cell`, `.heat-swatch` and adjacent legend | Orientation — grayscale conveys remaining seats or likelihood of filling | keep |
| Capacity-fill bars with tracks | `.taken-bar` in sections, `.section-bars` in course/watch lists and `.dep-track .dep-meter` in the department rail | Orientation — compares seat take-up within each row | keep |
| Department activity bars | `.recap-bar` alongside the printed percentage | Orientation — compares enrollment share across departments | keep |
| Sparkline, neutral slot ticks and endpoint dot | `.spark .line`, `.slot-tick`, `.end` | Orientation — shows prior-term seat progression and identifies the final observation | keep |
| Chart guides, deadline lines and axis labels | `.chart-guide`, `.chart-end`, `.chart-axis`, `.chart-rounds` | Orientation — aligns dates and gives marks a scale | keep |
| Solid current, dashed historical and thin capacity strokes | `.current-line`, `.prior-line`, `.capacity-line` and `.key-line` | Orientation — distinguishes the three graph series and their textual keys | keep |
| Muted unavailable band and bordered legend chip | `.chart-unavailable`, `.key-unavailable` | State change — identifies where a required section type was full | keep |
| Neutral selected chart column and bold readout name | `.chart-selection`, `.chart-readout strong` | State change — matches hover, touch or keyboard selection to its readout | keep |
| Small paper backing behind chart percentages | `.chart-point` in the pre-opening Overview | Orientation — keeps historical point labels legible over the step line and guides | keep |
| Neutral loading placeholder | `.loading-line` in the Courses loading state | State change — marks the incoming content area in the retained loading state (ledger 208) | keep |
| Neutral categorization tags | `.course-counts .tag` | Orientation — groups requirement labels that apply to the course | keep |
| Filter count and flat removable filter labels | `.more-filters > summary`, `.active-filters .filter-chip` | State change — surfaces active filters and gives an individual removal path | keep |
| Chevron and select arrow | `.chevron` on disclosures and selects | Next action — identifies controls that reveal content or choices | keep |
| Sort arrow | `.sort-arrow` in sortable table headers | State change — identifies current sort direction and shows available sorting on hover/focus | keep |
| Outline and filled Watch star | `.star` on course and section controls, including the Course header | State change — saved versus unsaved course or section | keep |
| Inline override star | Personal forecast column and its “★ marks a slot you set” legend | Orientation — distinguishes a manually chosen slot from the default | keep |
| Removal cross | Watch-list remove action and active filter labels | Next action — removes the corresponding watch or filter | keep |
| Telegram back, close and three-dot marks | `.tg-bar`, `.tg-icon`, `.tg-close`, `.tg-menu` | Orientation — reproduces the Telegram host navigation affordances | keep |
| Breadcrumb slash and missing-value dash | `.crumb`, missing slot/seat cells | Orientation — identifies hierarchy and absent observations | keep |
| Brand and page/section heading hierarchy | `.brand`, `h1`, `h2`, `.change-log h3` | Orientation — marks the app, page, section and slot group | keep |
| Course verdict, 28 px and semibold | `.verdict-word` | Next action — foregrounds the registration answer on the Course page | keep |
| Bold course and section identifiers, row labels, status values and key totals | `.course-code`, `.grid-table tbody th`, `.status`, contextual `b` / `strong` | Orientation — exposes the scan keys and values the row is about | keep |
| Semibold selected options with reserved widths | `.tab`, `.tab-label::after`, current nav, filter, mode, term and theme controls | State change — confirms the selection without pushing adjacent controls | keep |
| Bold current or upcoming timing | `.slotline b`, `.slot-body [aria-current]`, Course slot/time line | Orientation — identifies the time that governs the next registration action | keep |
| Bold professor match | `.prof-match mark` | Orientation — shows why a text-search result matched | keep |
| Forced-colour bar outlines and chart/mark recolouring | `@media (forced-colors: active)` | Orientation — preserves visual encodings when the operating system overrides colours | keep |

## Open items
