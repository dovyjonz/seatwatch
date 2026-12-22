# SeatWatch website redesign: design reference

Design file version: `1796400687-fb0a` of https://claude.ai/artifact/5AL7og52UXPG2TKJcMDcyz (page "One visual language").
Canvas title: "SeatWatch: one visual language. Spring 2026 as of Wed 17 Dec 2025, 13:30".

Extracted from six artboards (all share one `<style>` block; every value below is copied from it or from inline styles):

| Artboard | Canvas title | Width |
|---|---|---|
| SysHome | Desktop · Overview (graph, slots, watch list, departments) | 1280 |
| SysCourse | Desktop · Course PHIL 210 (graph, sections, professors, past terms) | 1280 |
| SysCourses | Desktop · All courses (by department, typed sections) | 1280 |
| SysPhoneHome | Phone · Overview | 390 |
| SysPhoneCourse | Phone · Course | 390 |
| SysEvents | Events · every case and combination | 1280 |

Mock "now" is Spring 2026, Wed 17 Dec 2025, 13:30. All sample data (PHIL 210, WCS 200, 447 courses, ...) is illustrative; the mock is the spec for look, copy and rules, not for data shape.

Conventions in this doc: "ink" = #151515. Px values are CSS px. "Inferred" marks things not written explicitly in the mock.

---

## 1. Tokens

### 1.1 Colours (deduplicated)

| Token (proposed) | Hex | Role / where used |
|---|---|---|
| `--bg` | #ffffff | Page background (`body`), button/input background, tag text on rust, white gaps inside heatmap underline marks |
| `--ink` | #151515 | All body text, h1/h2, strong rules (2px/1.5px/1px headers), `Open` tag border, pressed button fill, taken line, seat-strip fill (not full), wordmark |
| `--muted` | #6e6e6e | `.lab` labels, `th`, `.mute`, `.ttl` course titles, `.was` text, `.tl`/`.lim` micro labels, axis value labels, secondary captions |
| `--faint` | #9a9a96 | "Done" slot text, removed/"Gone" rows, graph tick marks + tick labels (`+5m`, `before`), previous-term line (1.5px), neutral event marker (graph), legend line for previous term |
| `--rule` | #e6e6e3 | Row hairlines (`td` border-bottom), `.kf` column separators, graph horizontal gridlines, slot-strip left separators, sparkline slot hairlines, dept-nav row borders, inactive heatmap column underline |
| `--rule-strong` (graph) | #c9c9c4 | Graph slot-boundary verticals (0.75 stroke), "Gone" tag border + text colour pair (`#c9c9c4` border, `#9a9a96` text), right edge line |
| `--track` | #e2e2de | Empty part of seat cell/bar gradients (the unfilled track) |
| `--tint-future` | #f4f4f1 | Graph "future" band (from now line to right edge) |
| `--tint-now-row` | #fff8cc | Overview "Slots so far" row background for the slot still in progress |
| `--full` (rust) | #b43c1a | Full state: `.tag.full` bg+border, `.fl` text, capacity line, 100%-filled cells/bars/sparkline end dot, heatmap 0-left cell bg, cap-down deltas, "removed" text, event marker for fewer seats |
| `--full-tint` | #f6e0d9 | `.chg.dn` chip bg (text `--full`) |
| `--fast` (yellow) | #ffd60a | `.tag.fast` ("Few left") bg+border, `.slot.now` bg, `.chg` default chip bg (people/professor), selected dept nav row, selected heatmap column header, OPEN NOW band (at 20% opacity), new-professor heatmap edge |
| `--up` (blue) | #1f5c99 | `.up` text (gains "+n", seats added), focus ring, `.chg.up` text, seats-added underline mark, event marker for more seats, "Reopened" deltas |
| `--up-tint` | #dbe7f3 | `.chg.up` bg |
| `--neutral-tint` | #ececea | `.chg.mu` bg |
| `--neutral-ink` | #555555 | `.chg.mu` text |
| `--heat-base` | rgba(21,21,21, 0.06 + 0.30*f) | Heatmap cell bg, f = 1 - left/cap (fraction taken); legend: .08 "empty", .36 "filling" |
| `--area` | #151515 at opacity .08 | Graph area fill under taken line |
| `--hi-band` | #ffd60a at opacity .2 | Graph "OPEN NOW" band |

Not tokens but present: `outline: 2px solid #151515` on the selected heatmap column cells; `border-color:#c9c9c4;color:#9a9a96` inline on the `Gone` tag.

Semantic mapping (explicit in the Events board header): "Yellow people · blue more seats · rust fewer seats · grey neutral".

### 1.2 Status colour semantics
| State | Tag | Fill colour in strips/bars | Text colour use |
|---|---|---|---|
| Open | `.tag` white bg, 1.5px ink border, ink text | ink | - |
| Few left | `.tag.fast` yellow bg+border, ink text | ink | - |
| Full | `.tag.full` rust bg+border, white text | rust (when cell is 100%) | `.fl` |
| Gone (removed section) | `.tag` with border #c9c9c4, text #9a9a96 | - | row text #9a9a96 |

### 1.3 Fonts (Google Fonts, `display=swap`)
`IBM Plex Sans Condensed` 400/500/600; `IBM Plex Sans` 400/500/600; `EB Garamond` 400/500.
Fallbacks: Condensed -> `'IBM Plex Sans',Arial,sans-serif`; Sans -> Arial,sans-serif; Garamond -> Georgia,serif.

| Family | Weights actually used | Used for |
|---|---|---|
| IBM Plex Sans | 400 (body), 500 (numbers `.big`, clock, KPI values, deltas), 600 (`.slot b`) | Body text, all numerals (tabular), KPI values, clock, "Left" column, professors, inputs |
| IBM Plex Sans Condensed | 600 (labels, th, tags, buttons, codes, wordmark, chips, graph text), 500 (nav links), 400 (second line of heatmap column header) | All uppercase micro-labels, course codes, tags, chips, buttons, nav, whole graph SVG (`font-family` set on the svg) |
| EB Garamond | 500 (h2), 400 (h1 course title "Ethics", h1 "All courses") | Section headings `.h2 h2`, course title and "All courses" h1 only |

Global: `.sw{font-size:15px;line-height:1.35;font-variant-numeric:tabular-nums;color:#151515}`; `.sw *{box-sizing:border-box}`; links `color:inherit;text-decoration:none`, hover `underline` with `text-underline-offset:3px`. Body margin 0.

### 1.4 Type scale

| Role | Family | Weight | Size / line-height | Letter-spacing | Case | Colour |
|---|---|---|---|---|---|---|
| Body | Plex Sans | 400 | 15 / 1.35 | 0 | - | ink |
| Wordmark `SeatWatch` | Condensed | 600 | 17 (phone 15) / inherit | .12em | upper | ink |
| Main nav link | Condensed | 500 | 15 / inherit | 0 | normal | ink |
| `.lab` label | Condensed | 600 | 12 / 1.2 | .07em | upper | muted |
| `.h2 h2` section heading | EB Garamond | 500 | 23 / 1.15 | 0 | normal | ink |
| h1 course code (`PHIL 210`) | Condensed | 600 | 40 (phone 32) / 1 | 0 | as typed | ink |
| h1 course title (`Ethics`) | EB Garamond | 400 | 34 (phone 26) / 1 | 0 | - | ink |
| h1 "All courses" | EB Garamond | 400 | 34 / 1 | 0 | - | ink; adjacent as-of text 15px muted |
| Clock `13:30` | Plex Sans | 500 | 30 (phone 26) / 1 | 0 | - | ink; date beside it 13px muted |
| KPI value `.kf b` | Plex Sans | 500 | 34 (phone 28) / 1 | -.01em | - | ink |
| Overview left-column KPI value | Plex Sans | 500 | 34 / 1 | 0 | - | ink |
| Heatmap answer value | Plex Sans | 500 | 30 / 1 | 0 | - | ink |
| KPI caption `small` | Plex Sans | 400 | 13 | 0 | - | `.mute`/`.up`/`.fl` |
| `.big` numeral ("Left" column etc.) | Plex Sans | 500 | 20 | 0 | - | ink |
| `.code` course/section code | Condensed | 600 | 15 default; 16 (courses list, dept tile); 17 (phone watch row); 20 via `.big` on Overview watch (weight becomes 500 because `.big` is declared after `.code`) | 0 | as typed | ink; `white-space:nowrap` |
| `.ttl` course title under code | Plex Sans | 400 | 13 | 0 | - | muted; block, nowrap, ellipsis |
| `th` | Condensed | 600 | 12 / 1.2 | .07em | upper | muted; nowrap |
| `.tag` | Condensed | 600 | 11 / 1 | .07em | upper | ink / white |
| `.btn` | Condensed | 600 | 12 / 1 | .07em | upper | ink / white when pressed |
| `.tl` seat-type label (Lec, Sem...) | Condensed | 600 | 10 / 1 | .05em | upper | muted |
| `.lim` limiting-type / cap-delta line | Condensed | 600 | 10 / 1.2 | .05em | upper | muted (cap line coloured by sign) |
| `.chg` change chip | Condensed | 600 | 11 / 1.2 | .04em | as typed (not uppercased) | see 2.7 |
| `.was` | Plex Sans | 400 | 12 | 0 | - | muted, nowrap; `<s>` thickness 1px |
| Slot header time `.slot b` | Plex Sans | 600 | 15 | 0 | - | ink / faint when done |
| Slot header body | Plex Sans | 400 | 13 / 1.25 | 0 | - | `P1/P2` at opacity .6 |
| Slot sub-line | Condensed | 400 | 12 | 0 | - | same colour as slot |
| Search / filter input | Plex Sans (`font:inherit`) | 400 | 14 (phone 15) | 0 | - | ink |
| Table `td` | Plex Sans | 400 | 15 | | | ink |
| Heatmap table | Plex Sans | 400 | 13 (phone 12) | | | ink / white on 0-left |
| Heatmap column header button | Condensed | 600 line 1 / 400 line 2 | 12 / 1.15 (phone th 11 / 1.1) | 0 | as typed | ink |
| Graph slot name | Condensed (svg) | 600 + `P1` at 400 muted | 13 | 0 | - | ink |
| Graph slot date | Condensed (svg) | 400 | 11.5 | 0 | - | muted |
| Graph y labels, now-line value labels, event labels | Condensed (svg) | 400 / 600 for events and now label | 12 | 0 | - | muted / rust / ink |
| Graph gap label ("269 left") | Condensed (svg) | 600 | 15 | 0 | - | ink |
| Graph tick labels, "before" | Condensed (svg) | 400 | 11 | 0 | - | faint |
| Graph "OPEN NOW" | Condensed (svg) | 600 | 11 | .04em | upper (as typed) | ink |
| Graph footnote | Condensed (svg) | 400 | 11.5 | 0 | - | muted |

### 1.5 Rules and borders
| Value | Where |
|---|---|
| 2px solid ink | Top of header slot-strip row; top of `.kfs` KPI row; top of dept nav list; top of heatmap answer panel; top of Events footer; (header search box is 1.5px) |
| 1.5px solid ink | `.h2` bottom border; `.tag` border; `.btn` border; text inputs; Events category row bottom border |
| 1px solid ink | `th` bottom border; bottom of slot strip (`.slots` border-bottom); `.slot.r2` left border (P2 boundary); Courses dept-block header row bottom; graph P2/P3 slot-boundary verticals (stroke 1) |
| 1px solid #e6e6e3 | `td` bottom, `.kf` right border, tile/row dividers, slot left separators |
| 2px solid ink (underline) | Current-page nav underline (`text-decoration-thickness:2px;text-underline-offset:6px`); selected heatmap column header bottom border (inactive: 2px #e6e6e3) |
| Seat strip gaps | 2px between cells (`gap:2px`, wrap row-gap 2px) |

### 1.6 Spacing values that recur
- Page: `max-width:1280px; margin:0 auto; padding:0 28px 60px`; vertical gap between top-level blocks 26 (Overview), 24 (Course), 22 (Courses). Events board is fixed `width:1280px; padding:28px 40px 60px; gap:14`. Phone: `width:390px; padding:0 14px 40px; gap:20`.
- Header top row `padding:14px 0 10px; gap:10px 28px` (phone `12px 0 8px`).
- Table cell padding `6px 10px 6px 0` (th `6px 10px 4px 0`); last-child right padding 0.
- `.h2` `padding-bottom:4px; margin:0 0 2px; gap:12px`.
- Two-column rows use `gap:26px 36px` (rows) / `column-gap:36px` (Overview top grid) / `gap:32px` (Courses).
- KPI `.kf` `padding:10px 14px 12px 0; margin-right:14px; gap:3px`.
- Chip padding `1px 4px`; tag padding `3px 5px 2px`; button padding `0 10px`, min-height 30 (phone 44).
- Text gaps: 3px (stacked caption), 6px, 8px, 10px, 14px, 20px, 36px.

### 1.7 Radii, shadows, motion
- Border radius: none anywhere. Square corners everywhere (tags, buttons, inputs, cells, chips).
- Box shadows: only `inset` marks inside heatmap cells (see 2.12). No drop shadows.
- No transitions/animations. No hover styles except link underline and `.thb:hover{color:#151515}`.
- Native `type="search"` inputs and `accent-color:#151515` checkbox (16x16).

### 1.8 Focus style
`.sw :focus-visible{outline:2px solid #1f5c99;outline-offset:2px}` for everything inside `.sw`. Heatmap header buttons use `border:0`, so the ring is the only affordance.

### 1.9 Contrast check (WCAG AA small text needs 4.5:1; computed from sRGB luminance)
| Pair | Ratio | Verdict | Where |
|---|---|---|---|
| ink #151515 / white | 18.3 | ok | body |
| muted #6e6e6e / white | 5.1 | ok | labels, th, captions |
| muted #6e6e6e / #f4f4f1 | 4.6 | ok, barely | graph future band text (value labels near right) |
| muted #6e6e6e / #ececea | 4.3 | FAIL (marginal) | `.chg.mu` uses #555 not muted, so n/a; only if `.was` sits on it |
| muted #6e6e6e / #e6e6e3 | 4.1 | FAIL | not used on this bg in mock |
| muted #6e6e6e / #ffd60a | 3.6 | FAIL | would apply if `.lab`/muted text sits in the "now" slot; mock keeps slot text ink, so OK as drawn |
| **faint #9a9a96 / white** | **2.8** | **FAIL** | "done" slot text (09:00 / Y4+ / "0 full"), removed rows, "Gone" tag text, graph tick labels (11px), "before" label |
| faint #9a9a96 / #f4f4f1 | 2.6 | FAIL | graph tick labels over future band |
| faint at 60% opacity on white (`P1` label in a done slot) | ~1.9 | FAIL | done-slot `P1`/`P2` |
| `#c9c9c4` / white (Gone tag border) | 1.7 | FAIL for non-text (needs 3:1 if the border is the only cue) | Gone tag |
| rust #b43c1a / white | 5.8 | ok | `.fl` text, white on rust tag |
| rust #b43c1a / #f6e0d9 | 4.6 | ok, barely | `.chg.dn` |
| rust #b43c1a / #ffd60a | 4.1 | FAIL | not used |
| blue #1f5c99 / white | 6.9 | ok | `.up`, focus ring |
| blue #1f5c99 / #dbe7f3 | 5.5 | ok | `.chg.up` |
| #555 / #ececea | 6.3 | ok | `.chg.mu` |
| ink / yellow #ffd60a | 12.9 | ok | tags, now slot |
| ink / heat cells (max rgba .36 ≈ #ababab) | ~7.6 | ok | heatmap numbers |
| white / rust | 5.8 | ok | Full tag, 0-left cell |
| Rust as the only cue for "full" in sparkline dot / strip cell | n/a | colour-only cue; ink vs rust ~3.0:1 between them (non-text) | seat cells |
| Yellow #ffd60a vs white as only marker (new professor inset edge, "now" slot bg) | 1.4 | FAIL as sole cue (non-text 3:1) | heatmap marks; mitigated by tooltip/chip text on course page, not on phone (no tooltips) |

Flagged only; not fixed.

---

## 2. Shared components

### 2.1 Header (desktop, identical on 3 desktop boards; only the `aria-current` link and body differ)
Structure (`<header>` flex column):
1. Top row: `display:flex; flex-wrap:wrap; align-items:center; gap:10px 28px; padding:14px 0 10px`.
   - Wordmark `<a href="#" class="cn">SeatWatch</a>`: 600 17px, `letter-spacing:.12em`, uppercase.
   - `<nav aria-label="Main" class="cn">` `display:flex; flex-wrap:wrap; gap:4px 20px; font-size:15px; font-weight:500`. Links in order: `Overview`, `Courses`, `Professors`, `Watching`. Current page link has `aria-current="page"` and `text-decoration:underline; text-decoration-thickness:2px; text-underline-offset:6px`. Overview board: Overview current; Course and Courses boards: Courses current (a course page lives under Courses).
   - Search: `<label style="margin-left:auto; display:flex; align-items:center; gap:8px; flex:0 1 300px">` with visually hidden `.lab` text `Search` (`position:absolute; left:-9999px`) and `<input type="search" placeholder="Course, title or professor">`: `font:inherit; font-size:14px; width:100%; padding:6px 10px; border:1.5px solid #151515; min-height:34px`. No search results UI drawn.
2. Registration slot strip row (see 2.2): `display:flex; align-items:stretch; border-top:2px solid #151515`.

### 2.2 Registration slot strip
Left cell (`display:flex; flex-direction:column; justify-content:center; padding:4px 16px 6px 0; border-bottom:1px solid #151515`):
- `.lab` term name `Spring 2026`
- Row `display:flex; align-items:baseline; gap:8px`: clock `13:30` (500 30px/1) + `Wed 17 Dec` (13px muted).

Slots container `.slots`: `display:grid; grid-template-columns:repeat(8,minmax(0,1fr)); border-bottom:1px solid #151515`, `flex:1 1 auto; min-width:0`. Eight slots, always this order:

| # | Time | Group | Period | State in mock |
|---|---|---|---|---|
| 1 | 09:00 | Y4+ | P1 | done, sub-line `0 full` |
| 2 | 11:00 | Y3 | P1 | done, `60 full` |
| 3 | 13:00 | Y2 | P1 | now, `open, 146 full` |
| 4 | 15:00 | Y1 | P1 | next, `in 1 h 30` |
| 5 | Thu 09:00 | Y4+ | P2 | later (`.r2`), sub-line blank (`&nbsp;`) |
| 6 | 11:00 | Y3 | P2 | later |
| 7 | 13:00 | Y2 | P2 | later |
| 8 | 15:00 | Y1 | P2 | later |

Slot markup: `.slot` = `display:flex; flex-direction:column; padding:5px 8px 6px; border-left:1px solid #e6e6e3; font-size:13px; line-height:1.25`; lines: `<b>` time (600 15px), `<span>Y3 <span style="opacity:.6">P1</span></span>`, `<span class="cn" style="font-size:12px">` sub-line.
Variants:
- `.done`: `color:#9a9a96`.
- `.now`: `background:#ffd60a; border-left-color:#ffd60a` (text stays ink).
- `.next` and `.later`: no extra style (ink text). `.next` has `in 1 h 30` sub-line.
- `.r2`: `border-left:1px solid #151515` — the P-boundary rule (first slot of P2, the day-2 start). Only P1->P2 boundary is drawn in the strip; P3 has no slot in the strip.
- The day name appears only on the first slot of a new day (`Thu 09:00`); later slots show time only.
- Sub-line rules (inferred from copy): done = `{n} full` (sections that became full in that slot), now = `open, {n} full` (live count), next = relative countdown `in 1 h 30`, later = blank.

### 2.3 Section heading `.h2`
```
.h2{display:flex;justify-content:space-between;align-items:baseline;gap:12px;border-bottom:1.5px solid #151515;padding-bottom:4px;margin:0 0 2px}
.h2 h2{margin:0;font:500 23px/1.15 'EB Garamond',Georgia,serif;color:#151515}
```
Right slot holds a `.lab` caption or a control group (buttons gap 6px, `role="group"` with `aria-label`). Each `<section>` uses `aria-labelledby` pointing at the h2 id.

### 2.4 Label `.lab`
Condensed 600 12px/1.2, letter-spacing .07em, uppercase, #6e6e6e. Used for captions, breadcrumb, KPI names, "Sec/Professor" header cells in heatmap, panel titles. Visually hidden variant: `position:absolute; left:-9999px` (Search, Filter courses, Watch column header).

### 2.5 Table `.t`
```
.t{width:100%;border-collapse:collapse}
.t th{font:600 12px/1.2 Condensed;letter-spacing:.07em;text-transform:uppercase;color:#6e6e6e;text-align:left;padding:6px 10px 4px 0;border-bottom:1px solid #151515;white-space:nowrap}
.t td{padding:6px 10px 6px 0;border-bottom:1px solid #e6e6e3;vertical-align:middle}
.t .r{text-align:right}
.t th:last-child,.t td:last-child{padding-right:0}
```
- Wrapped in `<div style="overflow-x:auto">` with a `min-width` (Watching 640px, Sections 640px, Courses 900px) so narrow viewports scroll horizontally.
- Sortable headers: `<th aria-sort="ascending|descending|none"><button class="thb">Label ↑</button></th>`. `.thb{font:inherit;letter-spacing:inherit;text-transform:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}`, hover colour ink. Active sort shows ` ↑` (code, ascending) or ` ↓` (left, gain, descending) appended with a leading space.
- `.t .strip` inside tables: `flex-wrap:wrap; max-width:156px; height:auto; row-gap:2px`, cells 16px tall.

### 2.6 Tags
`.tag`: `display:inline-block; font:600 11px/1 Condensed; letter-spacing:.07em; text-transform:uppercase; padding:3px 5px 2px; border:1.5px solid #151515; white-space:nowrap`.
| Label | Class | Style | Rule |
|---|---|---|---|
| `Open` | `.tag` | white bg, ink border | left > max(5, cap*0.1) |
| `Few left` | `.tag.fast` | `#ffd60a` bg+border, ink text | 0 < left <= max(5, cap*0.1) |
| `Full` | `.tag.full` | `#b43c1a` bg+border, white text | left <= 0 |
| `Gone` | `.tag` + inline `border-color:#c9c9c4;color:#9a9a96` | grey | section removed |
`status(left,cap)` is computed from the row's own left/cap (section row: section cap; course row: course cap; course header tag: course totals, e.g. PHIL 210 270 of 570 = Open). Tag column is right-aligned in tables.

### 2.7 Change chips `.chg` and "was" text
```
.chg{display:inline-block;font:600 11px/1.2 Condensed;letter-spacing:.04em;background:#ffd60a;padding:1px 4px;white-space:nowrap}
.chg.dn{background:#f6e0d9;color:#b43c1a}
.chg.mu{background:#ececea;color:#555555}
.chg.up{background:#dbe7f3;color:#1f5c99}
.was{color:#6e6e6e;font-size:12px;white-space:nowrap}  .was s{text-decoration-thickness:1px}
```
| Variant | Class | Meaning |
|---|---|---|
| default (yellow bg, ink text) | `.chg` | people: professor events |
| blue | `.chg.up` | more seats (reopen, cap up, section added) |
| rust | `.chg.dn` | fewer seats (cap down, section removed) |
| grey | `.chg.mu` | neutral (moved, type changed, reverted, "+N more") |
"was" suffix: `<span class="was"> was <s>Old Name</s></span>` placed after the chip, separated by a space. Course page current term adds `· +N since` inside `.was` (see 3.2).
Chip groups: `<span class="chips">` = `display:inline-flex; flex-wrap:wrap; gap:3px 4px` (Events board); in the Course board chips are inline with trailing spaces inside a `margin-top:2px; white-space:normal` block under the professor name.

### 2.8 Seat strips (per-section cells)
```
.strip{display:inline-flex;gap:2px;align-items:stretch;height:18px;vertical-align:middle}
.strip i{display:block;width:7px}
```
One `<i>` per section (cell = enrolled/cap). Fill = vertical gradient bottom to top:
`background: linear-gradient(to top, {col} {p}%, #e2e2de {p}%)` where `p = round(min(e/c,1)*100)` and `col = p>=100 ? #b43c1a : #151515`. `title` tip = `e/c`.
Group wrapper `.grps` (`display:inline-flex; flex-wrap:wrap; gap:4px 10px; align-items:center; vertical-align:middle`) holds `.grp` items (`display:inline-flex; align-items:center; gap:4px`) each = `.tl` type label + `.strip`.
Type labels: `L`->`Lec`, `S`->`Sem`, `B`->`Lab`, `R`->`Rec`, `T`->`Tut`, `Int`->`Int`, `P`->`Prac`, `IS`->`Ind`, `ClinPract`->`Clin`, `Wsh`->`Wsh`, `CP`->`CP`; unknown keys shown as-is.
Size variants:
| Context | Strip height | Cell width | Notes |
|---|---|---|---|
| Table (`.t .strip`) | 16 | 7 | wraps at max-width 156px |
| Course KPI "Sections" | 28 | 9 (phone 7) | `.grps` gap 6px 14px, `align-items:flex-end`, min-height 34 |
| Professors table | 18 default | 7 | no wrap override beyond `.t .strip` (16 tall) |
| Phone watch row | 12 | 6 | `.tl` fixed `width:24px`; `.grps` gap 4px 14px |
| `.side .strip` rule | 12 | 7 | max-width 104, wraps; `.side` class is defined but not applied to any strips in the mock (dead CSS) |
Strip semantics: one cell per section of that type; a course with several types (e.g. ECON 101 `Lec` + `Tut`) shows one `.grp` per type.

Horizontal bar `bar(e,c)`: `linear-gradient(to right, {ink|rust} {p}%, #e2e2de {p}%)`, same p rule. Sizes: section "Taken" 70x8 (+ `13px muted` `33/50` to the right, gap 8), Slots-so-far 90x8, dept nav 3px tall full width, phone section row 5px tall, phone dept tile 5px.

### 2.9 Sparklines
Row sparkline (Watching, Sections, Courses): `<svg width="96" height="20" overflow:visible>`; three vertical hairlines stroke #e6e6e3 at x = 17.5, 52.4, 87.3 (= slot opens 09:00, 11:00, 13:00 on a 08:00–13:30 axis: 60/330, 180/330, 300/330 of 96); `polyline` fill none, stroke ink, 1.25; end `circle r=2.25` filled ink, or rust if last value >= 100.
Data: array of % filled (0–100, clamped), x spaced evenly: `x = i*W/(n-1)`, `y = H-1 - min(v,100)/100*(H-2)`. Mock rows use 28 points (12 min apart: 330/27) so the three hairlines line up. Header copy over the column: `08:00–13:30` (the en dash `–`; end = current time).
Department tile sparkline: 120x24 viewBox, `preserveAspectRatio:none`, width 100%, height 24, stroke ink 1.25 with `vector-effect:non-scaling-stroke`; 24 points; no hairlines.
Past-term sparkline in Course board: header `Taken by slot`; 9 points = % taken at each of 8 slot opens + final end-of-term %.
Courses board past term: 10 points (`cv` has 10 values), same header `Taken by slot`.

### 2.10 Buttons and segmented controls
```
.btn{font:600 12px/1 Condensed;letter-spacing:.07em;text-transform:uppercase;border:1.5px solid #151515;background:#fff;color:#151515;padding:0 10px;min-height:30px;cursor:pointer;white-space:nowrap}
.btn[aria-pressed="true"]{background:#151515;color:#fff}
.seg{display:inline-flex} .seg .btn+.btn{margin-left:-1.5px}
```
- `.seg` = joined toggle group (borders overlap by 1.5px): Term switch (`Spring 2026` / `Fall 2025`) and Level filter (`Any 100 200 300 400`).
- Plain groups (gap 6px): sort controls `A–Z / Fill / Since 13:00`, `Seats left / Section / Professor`.
- Watch toggle: `aria-pressed` true shows label `Watching` (pressed = ink fill), false shows `Watch`. Courses list: `min-width:84px`.
- Heatmap column header buttons (`role` implicit, `aria-pressed`): full width of the th, `min-height:34px`, bg #ffd60a when selected else transparent, `border:0; border-bottom:2px solid {#151515 selected | #e6e6e3}`.
- Phone: buttons `min-height:44px`.
- Primary action `Show N more`: plain `.btn`, `align-self:flex-start`.
- Checkbox `With seats`: 16x16, `accent-color:#151515`, label 14px `gap:6px`.

### 2.11 KPI blocks
`.kfs{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));border-top:2px solid #151515}`; `.kf{display:flex;flex-direction:column;gap:3px;padding:10px 14px 12px 0;border-right:1px solid #e6e6e3;margin-right:14px}`; last child no border / no margin. Content: `.lab` name, `<b>` value (500 34px/1, -.01em), `<small>` 13px caption coloured `.mute` / `.up` / `.fl`. Phone: `grid-template-columns:1fr 1fr`, each `.kf` `margin-right:0;border-right:0`, value 28px.
Overview uses a vertical variant in a 210px column: items `display:flex; flex-direction:column; gap:3px; padding:12px 0 14px; border-bottom:1px solid #e6e6e3`, value 34px.
The first KPI on the Course board is a strip block (see 2.8, "Sections").

### 2.12 Heatmap cells (Course board and phone)
Table `border-collapse:separate; border-spacing:2px; font-size:13px; min-width:700px; width:100%` (phone: 12px, `table-layout:fixed`, first col 34px).
Cell: `height:24px; text-align:center`.
Fill rule `hcell(v,c)`: undefined value (slot not yet open or section absent) -> transparent, no text. `v===0` -> `background:#b43c1a; color:#fff`. Otherwise `background: rgba(21,21,21, 0.06 + 0.30*(1 - v/c))` (rounded to 2dp), text ink. Selected column: `outline:2px solid #151515` on every cell in that column.
Marks inside a cell (box-shadow, can combine, comma separated; deduped):
| Event in that slot | Mark (box-shadow) | Legend swatch |
|---|---|---|
| New professor | `inset 4px 0 0 #ffd60a` (phone: 3px) left yellow edge | "new professor" |
| Seats added: reopen, section added, cap up | `inset 0 -3px 0 #1f5c99, inset 0 -4px 0 #ffffff` blue underline, white 1px gap line | "seats added" |
| Seats cut: cap down | `inset 0 -3px 0 #b43c1a, inset 0 -4px 0 #ffffff` rust underline | "seats cut" |
Tooltip (`title`) on the td: joined events `"new professor, was Ted Parent; reopened +1 Wed 11:09; +2 seats ..."`; unmarked cell tooltip `"{v} of {c} left"`. Format pieces: `new professor, was {old}`; `reopened {±n} {time}`; `added {±n} seats {time}`; `{±n} seats {time}` (cap). Phone: no tooltips.
Legend row (desktop, in the right panel): three swatches 14x14: `rgba(21,21,21,.08)` "empty", `rgba(21,21,21,.36)` "filling", `#b43c1a` "full"; then three mark swatches (14x14 on `.08` base): new professor / seats added / seats cut; copy `Hover a marked cell for the event.` (13px small muted). Phone legend: 12x12 mark swatches only, inline.

### 2.13 Professor list / table
Professors table on Course board; names are links. See 3.2.

### 2.14 Department tile (Overview) and phone tile
Desktop tile `<a>`: `display:flex; flex-direction:column; gap:3px; padding:9px 0 10px; border-bottom:1px solid #e6e6e3`. Row 1: `.code` 16px (dept code) left, 500 16px `NN%` right (`display:flex; justify-content:space-between; align-items:baseline`). Row 2: sparkline 120x24 (see 2.9). Row 3 (12px, space-between): `{f}/{n} full` (rust `.fl` if f>0 else `.mute`) left, `+{gain}` (blue) right, blank if gain 0.
Grid: `display:grid; grid-template-columns:repeat(auto-fill,minmax(140px,1fr)); column-gap:18px`.
Phone tile: 3 columns (`repeat(3,minmax(0,1fr))`, column-gap 14px), `padding:7px 0 8px; gap:4px`; row 1 code + `NN%` (500); a 5px-tall horizontal bar (bar()); row 3 `{f}/{n} full` 11px (rust if f>0 else muted). No sparkline, no gain.

### 2.15 Dept nav (Courses board)
`<nav aria-label="Departments">` `flex:0 0 168px; display:flex; flex-direction:column; border-top:2px solid #151515`. Each item is a `<button aria-pressed>`: grid `1fr auto`, `row-gap:3px; column-gap:8px; align-items:baseline; text-align:left; font:inherit; font-size:14px; padding:5px 6px; border:0; border-bottom:1px solid #e6e6e3; background:transparent|#ffd60a (selected)`. Contents: `.code` dept, `13px muted` `NN%`, and a 3px full-width bar spanning both columns. First entry `All` (totals) then departments A–Z.

### 2.16 The big step graph (Overview and Course)
SVG: `viewBox="0 0 1200 262"`, `width:100%`, `display:block; margin-top:6px; font-family:'IBM Plex Sans Condensed',Arial`; `role="img"` with `aria-label`. Label template: `"{name}: {taken} of {cap} seats taken {at|by {nowText}}"` + `"; {prevName} shown for comparison"` when a previous series exists (e.g. "All courses: 17,206 of 37,044 seats taken by 13:30; Fall 2025 shown for comparison"; term-ended view: "...taken by the end").

Plot geometry (SVG units): x from 58 to 1176 (left axis at 58, y labels right-aligned at x=54), plot top 44, baseline y=214, slot headers at y 26 (name) and 39 (date), tick labels at y 231, footnote at y 248. 9 equal slot columns start at x=74 with width (1176−74)/9 = 122.44: left edges 74.0, 196.4, 318.9, 441.3, 563.8, 686.2, 808.7, 931.1, 1053.6.
Region 58–74 is the "before" area (label `before` at x=58,y=231, 11px #9a9a96) for events before P1 opens (data x<0, e.g. −0.032, −0.12).
Columns (headers): `Y4+ P1`, `Y3 P1`, `Y2 P1`, `Y1 P1`, `Y4+ P2`, `Y3 P2`, `Y2 P2`, `Y1 P2`, `ALL P3`; each header = name 600 13px ink + period 400 muted; second line is the slot date label. Current term date labels: `Wed 17 Dec 09:00`, `11:00`, `13:00`, `15:00`, `Thu 18 Dec 09:00`, `11:00`, `13:00`, `15:00`, `Fri 19 Dec 09:00`. Fall 2025 labels: `Wed 6 Aug 09:00`, `11:00`, `13:00`, `Wed 13 Aug 09:00`, `Thu 14 Aug 09:00`, `11:00`, `13:00`, `15:00`, `Fri 15 Aug 09:00` (note: Fall P1 Y1 sits on a different day from Y4–Y2, so day labels follow the real dates).
Column boundary lines: `y1=14..y2=214`; first slot of each period (P2 at x=563.8, P3 at x=1053.6) = stroke #151515 width 1 (the P-boundary rule); other slots = stroke #c9c9c4 width .75; right edge 1176 = #c9c9c4 .75. Baseline `y=214` stroke ink 1.
Stretched first minutes: inside every slot, time is non-linear; tick marks on the baseline (y 214->219, stroke #9a9a96) at +5 min and +30 min. Evidence: ticks at +25.0px and +61.2px from slot start (0.204 and 0.5 of slot width) for columns 1–8; labels `+5m` and `+30m` (11px #9a9a96, anchor middle, y=231) printed only under the first column. Inferred mapping per slot: 0–5 min -> 0–0.2 of width, 5–30 min -> 0.2–0.5, 30 min–2 h -> 0.5–1.0 (piecewise linear). P3 column (`ALL P3`) ticks are at +7.2px and +17.6px (0.059 / 0.144), i.e. a different scale (see Open Questions).
Y axis: 0 at y=214, ymax at y=44. Gridlines at the two tick values (stroke #e6e6e3) with right-aligned 12px muted labels at x=54 (`0` at y=218). Overview ymax 42000, ticks `20,000` / `40,000`; Course current ymax 650, ticks `300` / `600`; Course past term ymax 700, ticks `300` / `600`. Number format `toLocaleString("en-US")`.
Series (all step functions: `H` then `V`, i.e. value holds until next sample):
| Series | Style | Notes |
|---|---|---|
| Taken (current) | stroke ink 2.5, `stroke-linejoin:round`, no fill | extends to the now line (`H nowX`) |
| Area | fill ink, opacity .08 | under Taken, closed down to baseline |
| Capacity | stroke #b43c1a, 2 | step; extends to now line |
| Previous term | stroke #9a9a96 1.5 (`dasharray "1 0"`, i.e. effectively solid; the footnote says "dashed: section changes" which refers to event markers, not this line) | scaled by `cap_now/cap_prev_at_that_sample` so it is a share of current capacity; label = previous term name at the line end, anchor end, 12px #6e6e6e, 7px above the last value |
| Future band | rect from nowX to 1176, y44 h170, fill #f4f4f1 | width 0 if now = 9 (end of term view) |
| OPEN NOW band | rect at open slot column, width 122.4, y44 h170, fill #ffd60a opacity .2 | label `OPEN NOW` at x = column left + 5, y=57, 11px/600, ls .04em; omitted in end-of-term view |
| Now line | x = nowX, y 44–214, stroke ink .75 | nowX for 13:30 = slot index 2.5 (Y2 P1 column midpoint) |
| Gap annotation | at nowX: vertical bar stroke ink width 3 between capacity y and taken y | text `{cap-taken} left` (e.g. `269 left`) 15px/600 ink at mid-gap (+5), x = nowX+7 (anchor start) or nowX−7 (anchor end when nowX>1000) |
| Cap label | `Capacity {cap}` 12px rust, 6px above capacity line, at nowX±7 | when taken == cap: `{cap} seats, all taken` and the gap label is empty |
| Taken label | `Taken {n}` 12px ink 16px below the taken line; if that would pass y=196 (GYB−18) it goes 6px above the line | empty when taken == cap |
| Now label | `13:30` (or `End` in end-of-term view) 12px/600 ink at y=208, x = nowX±7 | |
| Event markers | up to 2: vertical dashed line (`stroke-dasharray:3 2`, width 1) from label y−12 to 214, colour per event, + label 12px/600 same colour | label anchor start at x+5, or end at x−5 when x>900; default label y = 82 and 100 (44+38+i*18), overridable per event (`ty`) |
Footnote (y=248, 11.5px muted, right-aligned to 1176): `Equal width per slot · first minutes stretched · dashed: section changes`.
Overview events in mock: `3 removed, 1 added 08:44, −80` (rust, at x = −0.032, i.e. before P1) only. Course events: `11S removed 08:44, −50` (rust, before P1) and `15S new professor 10:42` (ink, x=0.922 in slot 0).. Fall: `4 sections removed before P1, −160` (rust, x −0.06, ty 70) and `3L new professor in P1 Y2` (ink, x 2.3, ty 140).
Marker colour rule: rust = seats lost, ink = people (professor), blue and #9a9a96 exist on the Events board (see section 5) but the graph function only ever receives rust/ink in the main boards.
Legend (Course graph only, right of the h2, `.lab`, gap 16): `Taken` (18x3 ink bar), `Capacity` (18px wide, 2px rust top border), previous-term name e.g. `Fall 2025` (18px wide 1.5px #9a9a96 border) — hidden in the past-term view. Overview graph has no legend; its h2 caption is `All courses`.

### 2.17 Other shared pieces
- Search field (header, phone, Courses filter) described in 2.1/3.3/4.
- Slot-strip breadcrumb `.lab`: `Courses / PHIL` (links) above the Course title; phone `Courses / PHIL` plain text.
- Dead CSS in every board: `.side .strip`, `.side .grps`, `.serif` (used), `.thb` (used only on Courses).

---

## 3. Per artboard

### 3.1 Overview (SysHome, 1280 wide; height 1760)
Block order (outer flex column, gap 26):
1. Header + slot strip (2.1/2.2). Nav: Overview current.
2. Top grid: `display:grid; grid-template-columns:210px minmax(0,1fr); column-gap:36px; align-items:start`.
   - Left `<section aria-labelledby="k-h">`: `.h2` `So far` (no caption). Two KPI items (vertical variant):
     - `SEATS LEFT` / `19,838` (= cap − enr = 37,044 − 17,206) / caption blue `46% taken, +6,413 in Y2 slot` (round(100*enr/cap)% taken, `+{enr−enr13}` seats taken since the open slot started).
     - `SECTIONS FULL` / `223 of 907` / caption rust `+77 in Y2 slot` (full − full13).
   - Right `<section aria-labelledby="g-h">`: `.h2` `Seats taken by slot` + caption `All courses`; the big step graph (2.16) with ymax 42,000, prev term `Fall 2025`, now 13:30 in slot Y2 P1, OPEN NOW on Y2 P1.
3. Middle row `display:flex; flex-wrap:wrap; gap:26px 36px; align-items:flex-start`:
   - `Watching` section (`flex:999 1 620px; min-width:0`): `.h2` `Watching` + caption `Alerts go to Telegram`. Table min-width 640, columns: `Course | Sections | 08:00–13:30 | Left (r) | Y2 slot (r) | Status (r)`.
     - Course cell (`max-width:220px`): course code link `.code.big` (Condensed 500 20px), `.ttl` title (13px muted ellipsis), optional note chip below (`margin-top:3px`): class `.chg` (yellow, text like `15S: new professor 10:42`) or `.chg.up` when note kind is "up" (`2L reopened 1 seat 13:27`).
     - Sections cell: `.grps` of typed strips (2.8) and below it a 12px muted line `{open} of {total sections} open` (`.ttl` 12px), e.g. `7 of 12 open`.
     - Sparkline cell: 96x20 sparkline (2.9).
     - Left cell: `.big` seats left number, `.lim` limiting type (`Rec`, `Lab`... uppercase via CSS; empty unless a non-lecture type is the limiting one), `.lim` cap-change line `cap −50` / `cap −24 +24` / `cap +10` coloured rust (net<0), blue (net>0), muted (net 0 or none). Format: `cap ` + each delta with sign (`+`, or `−` U+2212) joined by space.
     - `Y2 slot` cell (blue `.up`, right): `+{gain}` seats taken since 13:00 (`+167`), `0` when none (Overview prints `0`; Courses board prints blank).
     - Status cell: tag (2.6).
     - Sample rows (order = user's watch order): PHIL 210 Ethics (Open, 269, +1, cap −50, note new professor), WCS 200 Introduction to Public Speaking (Full, 0, +167, `cap −24 +24`, note reopened), BIOL 101 Introductory Biology (Open, 204, +139), ECON 101 Introduction to Microeconomics (Open, 154, +16; Lec+Tut strips), MATH 273 Linear Algebra with Applications (Open, 163, +17; Lec+Rec), CSCI 152 Performance and Data Structures (Open, 295, +4; Lec+Lab).
     - "Left" = seats left in the tightest section type (min over types: ECON 101 shows 154 = Lec; Tut left 179). Inferred.
   - Side column (`flex:1 1 360px; min-width:0; flex column; gap:26`):
     - `Slots so far` + caption `Seats taken`. Table columns `Slot | First 5 min | Rest (r) | Filled (r)`. Row: slot cell `<b>Y4+</b> 09:00` (`Y4+` 600, time muted, nowrap); first-5-min cell = 90x8 bar (`bar(first, first+rest)`) + number; Rest = `+536` muted; Filled = number of sections that filled in that slot, rust. Rows: `Y4+ 09:00 | 4,316 | +536 | 58`, `Y3 11:00 | 5,400 | +529 | 88`, `Y2 13:00 | 6,055 | 358 so far | 77` (slot in progress: Rest reads `{n} so far` without `+`, row background #fff8cc).
     - `Section changes today` + caption `Seats`. Borderless-header table (tbody only): columns time (`.mute`, width 48), `{code link} {section muted}`, kind (muted), delta (right, 500 weight, colour blue or rust). Rows sorted ascending by time string: `08:44 PHIL 210 11S Removed −50` (rust), `08:44 WCS 200 2L Removed −24`, `08:44 WCS 200 9L Added +24` (blue), `08:44 BIOL 468 1L Removed −30`, `10:42 PHIL 210 15S New professor +0 since` (blue), `13:04 ROBT 206 4L Reopened +3 free`, `13:22 KAZ 313 5S Reopened +2 free`. Below: p (13px muted, margin 6px 0 0) `61 seats reopened in 37 full sections today, most one at a time` (computed: `{seats} seats reopened in {secs} full sections today, most one at a time`). Only reopens of >=2 seats appear as rows (REOPEN.big); smaller reopens are only in the summary. Mock does not show the "top 5 then +N more" rule here but the Events board states it (section 5).
4. `Departments, % of seats taken since 08:00` section: `.h2` with a sort group `role="group" aria-label="Sort departments"` buttons `A–Z` (default), `Fill`, `Since 13:00`. Sorts: A–Z = alphabetical; Fill = e/c descending; Since 13:00 = gain descending (a.g). 44 departments in mock (ACCT, ANT, BBA, BIOL, BUS, CEE, CHEM, CHME, CHN, CSCI, DUT, ECON, ELCE, ENG, FIN, GEOL, GER, HST, KAZ, KFL, KOR, LING, MAE, ...). Tiles per 2.14.

Interactive states on this board: department sort (3 options, `aria-pressed`); all links `href="#"`. Nothing else is stateful. No expand/collapse. No filter.
Data note: `Sections full` sub-line uses the same "in Y2 slot" wording; the slot name `Y2` is hard-coded in column header and captions and must follow the currently open slot (see Open Questions).

### 3.2 Course PHIL 210 (SysCourse, 1280 wide; height 1900)
Block order (flex column, gap 24):
1. Header + strip, nav: Courses current.
2. Title block (flex column gap 10): breadcrumb `.lab` `Courses / PHIL` (both links); row (`display:flex; align-items:baseline; gap:16px`): `<h1>` (flex baseline, gap 14, wrap) = `PHIL 210` (Condensed 600 40/1) + `Ethics` (Garamond 34/1); status tag (computed from course totals); term switch `.seg` (`role="group" aria-label="Term"`, `margin-left:auto`) `Spring 2026 | Fall 2025`; Watch toggle button `Watching` (pressed, default) / `Watch`.
3. KPI row `.kfs`:
   - Current term: `SECTIONS` strip block (Sem strip, 12 cells at height 28, width 9 each, + caption muted `7 of 12 open`); `SEATS LEFT` `269` / `of 570` (muted); `TAKEN` `53%` / `+1 in Y2 slot` (blue) [taken% = round(100*(cap−left)/cap)]; `YOUR SLOT` `Y1 15:00` / `in 1 h 30` (muted).
   - Fall 2025 view: `SEATS LEFT` `{left}` / `of {cap} at end`; `FULL BY` `{slot name or never}` / `every section` (first slot after which every live section had 0 left, e.g. `P1 Y3`...); `CHANGES` `{n}` / `{x} removed, {y} reopened, {z} new professor`. Sections block caption: `{n} of {m} open at end`; strip = Lec cells for end-of-term fill.
4. Graph section: `.h2` `Seats taken by slot` + legend (2.16). Current term: ymax 650, ticks 300/600, previous series Fall 2025 (cap scaled 510 -> 570), events: `11S removed 08:44, −50` and `15S new professor 10:42`, now x=2.5. Past term: ymax 700, series `ph25`, no previous, `End` now label at x=9, `by the end` in aria-label, Fall date labels, events `4 sections removed before P1, −160` and `3L new professor in P1 Y2`.
5. Two-column row `display:flex; flex-wrap:wrap; gap:26px 36px; align-items:flex-start`:
   - Sections section (`flex:999 1 640px`). `.h2` title `Sections now` (current) / `Sections at end of term` (past) + sort group `aria-label="Sort sections"`: `Seats left` (default, descending by left), `Section` (original order), `Professor` (A–Z). Table min-width 640. Columns: `Sec | Professor | Taken | {08:00–13:30 | Taken by slot} | Left (r) | {Y2 slot | Full by} (r) | Status (r)`.
     - Sec: `.code` e.g. `1S`.
     - Professor: link. Current term, if the section had a professor change today: a yellow chip `New 10:42` + `was <s>Siegfried Van Duffel</s> · +0 since` (`.was`; since = seats taken since the change). Past term: event chips (2.7 / section 5 rules) in a block under the name.
     - Taken: 70x8 bar + `33/50` (13px muted).
     - Sparkline (current) or taken-by-slot sparkline (past).
     - Left: `.big` (left = cap − enrolled).
     - Current term gain column: `+n` blue; blank when 0; note: a −1 renders as `+-1` (bug in mock, should be `−1`). Past term: `Full by` text = first slot name (`P1 Y3` etc.) rust if slot index 0–2 (P1 Y4+/Y3/Y2), muted otherwise; `had seats` muted when never 0.
     - Status tag.
     - Removed rows follow the live rows (row colour #9a9a96): sec struck through, professor name (`—` when none), `colspan=2` `Removed {when}` rust (`Removed Tue 00:02` / `Removed 08:44`), `−{cap}` rust big, empty cell, `Gone` tag.
     - Sample current rows: 1S Siegfried Van Duffel 33/50 left 17; 3S Donovan Cox 40/40 Full; 4S Donovan Cox 40/40 Full; 6S Chandler Hatch 21/50 left 29 `+2`; 7S Matthew Heeney 50/50 Full; 8S Donovan Cox 40/40 Full; 9S Mihnea Capraru 25/50 left 25 `+-1`; 12S Matthew Heeney 50/50 Full; 14S Ted Parent 1/50 left 49; 15S Mihnea Capraru 0/50 left 50 (chip New 10:42, was Siegfried Van Duffel · +0 since); 16S James Hutchinson 1/50; 17S Donovan Cox 0/50. Removed: 2S, 5S, 10S, 13S (`Tue 00:02`), 11S Ted Parent (`08:44`).
   - Professors section (`flex:1 1 360px`): `.h2` `Professors` + caption `Fall 2025: full by`. Table `Name | Sections | Left (r) | Full by (r)`. Name link; Sections strip of that professor's current sections; Left = sum of seats left; Full by = first Fall 2025 slot at which all that professor's Fall sections had 0 left (`P1 Y2` rust if slot index 0–2, muted otherwise), or `had seats`, or `new` (no Fall section) — `.cn` class; sorted by left descending. Same list in both term views (always current-term professors; caption always says Fall 2025).
6. Heatmap section `.h2` `Seats left when each slot opened` + caption `Pick your slot`. Layout `display:flex; flex-wrap:wrap; gap:20px 40px; align-items:flex-start; padding-top:10px`:
   - Left (`flex:999 1 720px`, table min-width 700): header row: `Sec` (width 46) and `Professor` (width 150) as `.lab`, then 8 column buttons (`P1`/`Y4+` etc. two lines: `P1` 600 + `Y4+` 400). Two `<tbody>`s: `Fall 2025` and `Spring 2026, so far` as `.lab` rows (ink coloured, padding 14px 0 4px). Each live section row: `.code` section, professor name (nowrap) + prof-change chip(s) (only `prof` events; `was` text), then 8 heat cells. Then a rust 12px line: `Removed before P1: 2L, 4L, 6L, 15L (−160 seats)`; multiple groups joined by `; `. Then a row `With seats` (`.lab`, padding-top 4) with per-column counts `{sections with seats > 0}/{live sections}` in Condensed 600 centered (blank for slots not yet open).
   - Right panel (`flex:1 1 220px`, `border-top:2px solid #151515; padding-top:8px; gap:14px`): `.lab` `At P1 Y1` (selected column: `{period} {group}`), then for each term: `.lab` ink term name, `<b>` 500 30/1 value `{n} of {total}`, `<small>` muted `sections open, {seats} seats` or, if that slot has not opened yet, value `—` and `slot not open yet`. Then legends (2.12) and `Hover a marked cell for the event.`
   - Default selected column: index 3 (`P1 Y1`, "Your slot"). Spring 2026 so far has only 3 opened slots, so the default pick shows `—` / `slot not open yet` for Spring.
   - Fall sample rows (live): 1L Ted Parent, 3L Bakinaz Abdalla, 5L Donovan Cox, 7L Donovan Cox, 8L Chandler Hatch, 9L Matthew Heeney, 10L Donovan Cox, 11L James Hutchinson, 12L Bakinaz Abdalla, 13L Mihnea Capraru, 14L Donovan Cox; removed 2L, 4L, 6L, 15L. Spring sample: 12 live (1S..17S) and removed 2S,5S,10S,11S,13S (`Removed before P1: 2S, 5S, 10S, 11S, 13S (−240 seats)` after grouping by the part after the last `, `; the two removal times in the data, `Tue 00:02, before P1` and `Wed 08:44, before P1`, both group under `before P1`).
Past-term view (Fall 2025 button) changes: KPI row, graph, section table (heading/columns/chips) as above; professors and heatmap stay.
Interaction states: term toggle, section sort (3), column pick (8), watch toggle.

### 3.3 All courses (SysCourses, 1280 wide; height 2300)
Block order (flex column, gap 22):
1. Header + strip, nav: Courses current.
2. Title row (`flex; align-items:baseline; gap:16px; wrap`): h1 `All courses` (Garamond 34/1) + as-of text 15px muted: current `Spring 2026, Wed 17 Dec 13:30`, past `Fall 2025, end of registration`; term seg (`Spring 2026 | Fall 2025`, `margin-left:auto`).
3. KPI row `.kfs`:
   - Current: `COURSES` `447` / `{n} with seats` (muted); `SECTIONS FULL` `223/907` / `+77 in Y2 slot` (rust); `SEATS LEFT` `19,838` / `of 37,044` (muted); `TAKEN IN Y2 SLOT` `+6,413` / `6,055 in the first 5 min` (blue; the second figure is hard-coded text in the mock).
   - Fall 2025: `COURSES` `{n}` / `{n} with seats at end`; `SECTIONS FULL` `574/917` / `at end` (rust); `SEATS LEFT` `3,371` / `of 38,516` (muted) (K25 enr 35,145, cap 38,516); `FULL BEFORE Y1 P1` `{count of courses with fb 0–3}` / `courses closed to Y1 in P1` (rust).
4. Body `display:flex; gap:32px; align-items:flex-start`:
   - Dept nav 168px (2.15). Initial selection `CSCI`. Selecting a department resets "shown" to 60. `All` has key "".
   - Main (`flex:1 1 auto; min-width:0; flex column; gap:12px`):
     - Controls row (`flex; wrap; gap:10px 20px; align-items:center`): filter input (`flex:1 1 260px`) placeholder `Filter by code, title or professor` (hidden label `Filter courses`; `font-size:14px; padding:5px 10px; min-height:32px; border 1.5px ink`); Level seg `Any / 100 / 200 / 300 / 400` (`aria-label="Level"`; code also supports level 500+ but no button); checkbox `With seats`.
     - `.h2` with count heading `{n} courses in {DEPT}` / `1 course` / no `in ...` when All, caption `Sections, by type`.
     - Table min-width 900: `Course | Sections | {08:00–13:30 | Taken by slot} | Professors | Left (r) | {Y2 slot | Full by} (r) | Status (r) | (hidden Watch)`. Sortable: Course (asc `↑`), Left (`↓` desc), `Y2 slot`/`Full by` (`↓`; current: gain descending; past: full-by slot ascending with never = last).
       - Course: `.code` link 16px + `.ttl` title (max-width 250, ellipsis).
       - Sections: typed strips (2.8) per section type.
       - Sparkline (2.9).
       - Professors: comma-joined names, 14px ink, ellipsis, max-width 200.
       - Left: `.big` + `.lim` limiting type + `.lim` cap delta line.
       - Gain: current `+n` blue (blank if 0); past: `Full by` text: slot name (`P1 Y3`), `during P3` when never before P3 but left=0, or `had seats`; rust if slot 0–2, else muted.
       - Status tag; Watch button (84px min-width) `Watch`/`Watching`; initial watching: CSCI 152, PHIL 210.
       - Department group header row (only when sorted by Course and `All` selected): `colspan=8`, `padding:14px 0 4px; border-bottom:1px solid #151515`: `{DEPT}` (`.code` 15px) + muted 13px `{pct}% taken, {f}/{n} sections full`.
     - `Show {min(60, remaining)} more` button (`.btn`) appears when more rows exist; page size 60 (resets to 60 on filter change).
Filter rules: match substring (case-insensitive) of `code + " " + title + " " + professors`; dept; level (`lv` = hundreds; 500 = >=500); `With seats` = left > 0. Sort `left` desc, `gain` desc (current) / `fb` asc with -1 last (past), `code` = source order (alphabetical).
Term switch resets sort to Course when sorted by gain (that column's meaning changes).
Data model fields visible in the mock sample: course code, title, per-type sections `[enrolled,cap]`, `left`, per-type left, limiting type `lt` (`R`, `B`), total cap, gain since slot open, `nf` (full sections), `open` (open sections), professors list, 28-point sparkline, `cd` (cap deltas, two courses), `lv`, `fb` (past only: first slot index at which the course was full, -1 = never), `cat` (`h`, `n`, `s`, `hs`, `""` — present in the data but never rendered; presumably a distribution category).
Course codes with cross-listing appear as `ANT 214/SOC 214`.

### 3.4 Shared "since 13:00" logic
"Y2 slot" columns (Overview watch table, KPI captions, dept `Since 13:00`, Courses gain column) = enrolment now minus enrolment at the start of the currently open slot (13:00). Overview K: `enr13` = enrolment at 13:00; gain = enr − enr13. The column header names the open slot's group (`Y2 slot`); the sort button is labelled with its clock time (`Since 13:00`). The mock does not define behaviour between slots, before P1 or after P3.

---

## 4. Phone differences (390 wide)

Page: `width:390px; padding:0 14px 40px; gap:20px`.
Header (both phone boards identical):
- Row 1 (`flex; space-between; align-items:center; padding:12px 0 8px`): wordmark (not a link, 15px) left, `.lab` `Spring 2026, Wed 17 Dec` right. No nav at all. No search in the header.
- Row 2 (`border-top:2px solid #151515; border-bottom:1px solid #151515`): clock only (`13:30` 26px/1, `padding:4px 10px 6px 0`) + `.slots` with 4 columns (`repeat(4,minmax(0,1fr))`, no bottom border): `11:00 Y3 P1 60 full` (done), `13:00 Y2 P1 open, 146 full` (now), `15:00 Y1 P1 in 1 h 30` (next), `Thu 09:00 Y4+ P2` (later, `.r2` P-boundary rule). I.e. a 4-slot window: last done, now, next, one after; mock does not state how the window moves. The date is moved to row 1 and the term label is no longer above the clock.
Overview (SysPhoneHome):
- Search input below header, full width: `placeholder="Course, title or professor"`, `aria-label="Search"`, `font-size:15px; padding:8px 10px; min-height:44px; border 1.5px ink`.
- KPI row 2 columns: `SEATS LEFT 19,838 / 46% taken, +6,413 in Y2 slot` (blue) and `SECTIONS FULL 223 of 907 / +77 in Y2 slot` (rust); value 28px; `padding-left:0`.
- No graph, no slots-so-far, no section-changes list, no sort controls.
- `Watching` section (`.h2` + caption `Seats left`): each row is a link grid `grid-template-columns:minmax(0,1fr) auto 52px; column-gap:12px; padding:10px 0 11px; border-bottom:1px solid #e6e6e3`: col 1 = `.code` 17px/1.1 + `.ttl` (line-height 1.2) + typed strips (cells 6x12, `.tl` 24px wide, gap 4px 14px) + note chip (same note strings as desktop); col 2 = `.big` left (20px/1.1), `.lim` type, `+gain` blue 12px; col 3 = status tag aligned right (`padding-top:3px`). Dropped vs desktop: sparkline, `n of m open`, cap-delta line, `Y2 slot` header, `0` gain display (shows `0` for none).
- `Departments, % taken` (`.h2` with no caption): 3-column tiles (2.14 phone variant); dropped: sparkline, gain, sort buttons.
Course (SysPhoneCourse):
- Breadcrumb `Courses / PHIL` plain `.lab`. h1 inline: `PHIL 210` 32px + `Ethics` 26px + status tag (baseline aligned, gap 10).
- Controls: `display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px` containing three 44px-high buttons: `Spring 2026`, `Fall 2025`, `Watching`/`Watch` (term buttons are not a joined `.seg` here).
- KPI row (2 columns): `SECTIONS` strip block (cell width 7, height 28) + `7 of 12 open`; `SEATS LEFT` `269` / `of 570`. Dropped: `Taken`, `Your slot` (current); `Full by`, `Changes` (past). Past: `Seats left` + `of {cap} at end`, secNote `{n} of {m} open at end`.
- No graph. No professors table. No sort buttons (fixed sort: seats left descending). No tooltips.
- Section list (`.h2` `Sections now` / `Sections at end`, caption `Left`): grid `38px minmax(0,1fr) 56px 38px; column-gap:10px; padding:7px 0; border-bottom:1px solid #e6e6e3`: `.code` sec; column 2 = professor (14px, ellipsis) + optional `New {at}` chip with `was <s>old</s>` (no `· +N since`) + (past) event chips + 5px taken bar; column 3 = status tag; column 4 = `.big` left, right-aligned. Dropped: sparkline, `Taken` n/c text, gain/Full-by column. Removed rows: grid `38px 1fr auto`, colour #9a9a96, sec struck, name, rust 13px `removed {when}, −{cap}` (lowercase `removed`, vs desktop `Removed ...` in a column with a `Gone` tag).
- Heatmap `.h2` `Seats left at each slot` (no caption): table fixed layout, first column 34px (section code only; no professor column, no chips), 8 columns, header th 11px/1.1 two lines (`P1`/`Y4+`), selected column (index 3) header bg #ffd60a, selected column outlined; legend: inline 12px swatches `new professor`, `seats added`, `seats cut` (new-professor edge 3px); no empty/filling/full legend; no column picker, no answer panel, no `With seats` label (counts row is present without label), removed-line in rust 12px. Tab/hover tooltips absent.
Touch: all buttons 44px min height, search 44px; table rows are stacked grids instead of horizontal-scroll tables (the desktop `overflow-x:auto` tables are replaced).
Not drawn on phone: All courses page, Professors, Watching pages, nav.

---

## 5. Events artboard (SysEvents, 1280 wide, `padding:28px 40px 60px`, gap 14)

Purpose: spec of how every change is shown in each place.
Header `.h2`: `Events: every case`, caption `Yellow people · blue more seats · rust fewer seats · grey neutral`.
Table `.t.ev` (`.ev td{vertical-align:middle;padding:7px 14px 7px 0}`), columns: `Case | Section row (course page) | Watch row | Graph | Overview changes`. First column `width:190px`. Category rows: `colspan=5`, `.lab`, ink, `padding:18px 0 4px; border-bottom:1.5px solid #151515`: `Seats`, `Capacity`, `Sections`, `Professor`, `Combinations`.
Section-row mock `.srow`: `display:grid; grid-template-columns:34px minmax(0,1fr) 36px 66px; column-gap:10px; align-items:center`; cells: `.code` section id, `.sp` (flex column gap 2: name line, then `.chips`), `.big` number right-aligned (seats left), tag. Names in the mock are abbreviated `A. Karimova`, `D. Lee`.
Graph cell mock: `svg 150x38`: step path `M0,30 H60 V20 H150` (ink 1.5); event line at x=70 (y 10–34, stroke 1.25) in the event colour; label at x=80, y=12 (or x=90 / 85 when several lines), 11px/600 Condensed, same colour. Repeated events draw lines at x=70,75,80.
Watch-row cell uses the same chips, shorter wording, prefixed with the section id (e.g. `4S reopened +3`).
Marker colours: blue #1f5c99 (more seats), rust #b43c1a (fewer seats), ink (people), grey #9a9a96 (neutral).

### 5.1 Catalogue (copy verbatim; `—` = nothing shown)
| Group | Case | Section row (chips; seats left; tag) | Watch row | Graph marker (colour, label) | Overview changes |
|---|---|---|---|---|---|
| Seats | Seats taken or dropped | no chip; `12`; Open | — | line moves | — |
| Seats | Section fills | no chip; `0`; Full | — | line meets capacity | counted in slot recap |
| Seats | Reopens, 1 seat | `Reopened +1 13:27` (blue); `1`; Few left | `4S reopened +1` (blue) | blue line, no label | daily count only |
| Seats | Reopens, 2+ seats | `Reopened +3 13:27` (blue); `3`; Few left | `4S reopened +3` | blue, `+3` | `13:27 PHIL 210 4S · Reopened +3` (+3 blue bold) |
| Seats | Reopens 3× today | `Reopened ×3, +4 today` (blue); `1`; Few left | `4S reopened ×3` | three blue lines at x=70/75/80, no label | `latest only, +4 total` (+4 blue) |
| Capacity | Raised | `Cap +10 14:05` (blue); `22`; Open | `4S cap +10` | blue, `+10` | `14:05 PHIL 210 4S · Raised +10` |
| Capacity | Raised while full | `Reopened by cap +10` (blue); `10`; Open | `4S reopened by cap +10` | blue, `+10` | `Raised (was full) +10` |
| Capacity | Cut | `Cap −10 14:05` (rust); `2`; Few left | `4S cap −10` (rust) | rust, `−10` | `Cut −10` (rust bold) |
| Capacity | Cut below enrolled | `Cap −10 · over by 3` (rust); `0`; Full | `4S cap −10, over by 3` | rust, `−10` | `Cut −10, over by 3` |
| Capacity | Raised, then cut back same day | `Cap +10 then −10` (grey); `12`; Open | — | grey line, no label | `Cap changed and reverted` |
| Sections | Added | `Added 08:44` (blue); `24`; Open | `9L added +24` (blue) | blue, `+24` | `Added +24` |
| Sections | Removed | section id struck through; `Removed 08:44` (rust); number `−24`; `Gone` tag | `2L removed −24` (rust) | rust, `−24` | `Removed −24` |
| Sections | Removed + added, same seats | `Moved from 2L 08:44` (grey); `24`; Open | `2L moved to 9L` (grey) | grey, `moved` | `Moved 2L → 9L` |
| Sections | Removed + added, different seats | `Replaces 2L · cap +6` (grey); `30`; Open | `2L → 9L, +6` (blue) | blue, `+6` | `Replaced 2L → 9L +6` (+6 blue) |
| Sections | Type changed | `Was 3L` (grey) on row `3Lb`; `12`; Open | `3L now lab` (grey) | — | `Type L → Lb` |
| Professor | Assigned (was TBA) | `Assigned 10:42` (yellow); name `D. Lee`; `12` | `4S professor assigned` | ink, `prof` | `Professor assigned` |
| Professor | Replaced | `New 10:42 · was A. Karimova · +31 since` (all inside one yellow chip, `was` struck); `12` | `4S new professor` | ink, `prof` | `New professor +31 since` (+31 since blue bold) |
| Professor | Removed (now TBA) | name shows `TBA`; chip `Now TBA · was A. Karimova` (`was` struck); `12` | `4S professor now TBA` | ink, `prof` | `Professor removed` |
| Professor | Co-teacher added or dropped | name `A. Karimova, D. Lee`; chip `+ D. Lee 10:42`; `12` | `4S + D. Lee` | ink, `prof` | `Co-teacher added` |
| Professor | Name spelling only | no chip | — | — | `not an event` |
| Combinations | Professor + capacity, same time | chips `New 10:42` (yellow) + `Cap +10` (blue); `22` | `4S new professor` + `cap +10` (two chips) | ink, `2 changes` | `two rows, same time` |
| Combinations | Three or more on one section | chips `New 10:42`, `Cap +10`, `+1 more` (grey); `22` | `4S new professor` + `+2 more` (grey) | three ink lines at 70/75/80, `3 changes` | `one row per change` |
| Combinations | Changes in several sections at once | `Cap +10 08:44` on `2L` (blue); `14` | `6 sections cap +60` (blue) | blue, `6 sections` | `MATH 161 · 6 sections · +60` (+60 blue) |
| Combinations | Many courses at once (batch) | — | — | blue, `94 changes` | `grouped by time; top 5, then “+89 more”` |
| Combinations | Changes minutes apart | `New 10:42` + `Reopened +2 10:47`; `14` | `4S new professor` + `reopened +2` | two ink lines at 70/75, `2 changes` | `separate rows` |
| Combinations | Cut, then section fills | `Cap −10 14:05` (rust); `0`; Full | `4S cap −10` | rust, `−10` | `Cut −10` |
| Combinations | Same events, previous term | `New in P1 Y2 · was A. Karimova` (yellow chip, `was` struck); seats-left blank; Full | — | grey line, same markers | slot instead of time |

Row structure notes:
- Section code, name, chips, number, tag as in 2.6/2.7. Chips are one line (nowrap); chips container wraps (`gap:3px 4px`).
- "Replaced" and "Removed (now TBA)" put "was Name" **inside** the chip, unlike the Course board which puts `was <s>Name</s> · +N since` outside the chip (see Open Questions).

### 5.2 Rules stated in the footer (4 columns, `grid-template-columns:repeat(4,minmax(0,1fr)); gap:24px; border-top:2px solid #151515; padding-top:10px`, each `.lab` + `<p style="margin:4px 0 0">`):
- `Order`: "Section gone, professor, capacity, seats. Newest first within a kind."
- `Limits`: "Two chips per row, then “+N more”. Full history when the row opens."
- `Lifetime`: "Chips stay until the next slot opens, then move to the history."
- `Graph`: "Markers closer than 8 px merge into one, labelled with the count."

### 5.3 Rules encoded in the Course board JS (previous-term / slot-based chips)
Event tuples: `[slot index, kind, value, time]`; slot index −1 = before P1; names `SLN = P1 Y4+, P1 Y3, P1 Y2, P1 Y1, P2 Y4+, P2 Y3, P2 Y2, P2 Y1, P3`. `slotIn(i)` = `before P1` for i<0 else `in {SLN[i]}`.
Chip generation (`chips(ev)`):
| Kind | Class | Text |
|---|---|---|
| removed | `chg dn` | `Removed {slotIn}, {±n}` (e.g. `Removed before P1, −40`), rank 0 |
| prof | `chg` | `New {slotIn}` + `was <s>{old}</s>` outside, rank 1 |
| added | `chg up` | `Added {slotIn}, {±n}`, rank 2 |
| cap | `chg up` if v>0 else `chg dn` | `{±n} seats {slotIn}`, rank 2 |
| reopen | `chg up` | all reopens aggregated: 1 reopen -> `Reopened {slotIn}, {±n}`; several -> `Reopened {k}×, {±total}`; rank 3 |
Ordering: ascending rank (gone > professor > capacity > seats). Keep at most 2 chips; if more, append a `chg mu` chip `+{rest} more`. Sort is stable by rank only (no within-kind recency in code, though the footer says newest first).
Fall 2025 examples produced: `1L` -> `Reopened 4×, +5`; `3L` -> `New in P1 Y2` (was Ted Parent) + `Reopened 3×, +4` (ranks 1 and 3); `8L` -> `Reopened 2×, +2`; `12L` -> `Reopened in P1 Y1, +1`; removed sections list as `Gone` rows.
KPI `CHANGES` count (past term) = all events across all sections incl. removed: `{n}` with caption `{x} removed, {y} reopened, {z} new professor`.

---

## 6. Open questions and inconsistencies

### States not drawn
1. Loading, error (data unavailable / stale data / scraper failure), and "last updated" freshness indicator.
2. Empty semester (before P1 is configured / no enrolment data yet), archived semester (only Spring 2026 live + Fall 2025 past are drawn; how are older terms reached? term switch only has two buttons).
3. No previous term to compare (graph prev line, `Fall 2025` legend, `Fall 2025: full by` caption, Professors `new`), and a course that did not exist last term.
4. Course with no history, newly added course, or course whose sections are all removed.
5. Search with no results / how header search behaves (dropdown? page?), empty Watching list, empty Filter result on Courses ("0 courses" copy), course page 404.
6. Telegram Mini App rendering (the Watching `Alerts go to Telegram` caption hints at it; no embedded/Mini App variant, no theme handling, no back button, no deep-link targets such as `/courses/PHIL-210`).
7. Dark mode / theme: all colours are hard-coded for white background; not drawn.
8. Pages in the nav that are not drawn: `Professors` and `Watching` (and a professor page, department page, per-section page); no phone `Courses` list; no phone nav at all.
9. How a user manages Watch on Overview (the `Watching` table has no remove control; Courses has Watch toggle; Telegram linkage / sign-in not drawn).
10. Row expander: Events footer says "Full history when the row opens" but no expanded row or history UI is drawn; "move to the history" has no destination.
11. No hover/active/disabled states for buttons beyond pressed; no sticky headers; no keyboard behaviour for the heatmap column picker besides `aria-pressed`.
12. Time-dependent behaviours undefined: no slot open (before P1, between slots, after P3 / end of registration), when the strip shows P3, how the 4-slot phone window slides, what "Y2 slot" columns show when the open slot changes, what `Your slot` is (user setting? where set?), countdown precision (`in 1 h 30`), what the strip shows once a P2 day has passed.

### Inconsistencies between artboards / within the mock
13. `Reopens`: Events board chip `Reopened ×3, +4 today` vs JS `Reopened 3×, +4` (symbol order differs; "today" only on one).
14. Current-term chips (`Reopened +1 13:27`, `Cap +10 14:05`, `Added 08:44`) exist only on the Events board; the Course board current-term table renders only the professor chip (`New 10:42` + outside `was ... · +0 since`) and the JS has no current-term chips at all. The past-term chips use slot wording (`in P1 Y2`) per the last Events row. Need a decision on time vs slot format and on where current-term chips appear.
15. Professor-change chip: Events board puts `· was <s>…</s> · +31 since` inside the yellow chip; Course board puts `New 10:42` in the chip and `was <s>…</s> · +0 since` as plain `.was` text outside it.
16. Chip limits: Events board section rows show two chips + `+1 more`, but the Watch row for the same three-change case shows one chip + `+2 more`; footer says two chips per row.
17. Watch-row wording: Overview watch notes use `15S: new professor 10:42` and `2L reopened 1 seat 13:27` (colon style, longer, with time), Events board watch rows use `4S new professor` / `4S reopened +1` (no time, no colon). Overview `Section changes today` writes `New professor` / `+0 since` where Events says `New professor +31 since`; Overview rows for reopen say `+3 free`, Events says `Reopened +3`.
18. `+-1`: Course sections table prints `+-1` for a negative gain (code concatenates `"+"`); and Overview prints `0` where Courses prints blank for no gain.
19. Removal time formats: `Tue 00:02`, `Wed 08:44, before P1` (past data) vs `08:44` (current). Overview changes list uses bare times for today.
20. Overview `Sections full` caption and `Y2 slot` header are hard-coded to Y2; Courses KPI `6,055 in the first 5 min` is a literal string.
21. `Professors` panel caption is hard-coded `Fall 2025: full by` even when Fall 2025 is the selected term; the panel does not react to the term toggle.
22. Graph footnote says `dashed: section changes` but the previous-term line has `stroke-dasharray:"1 0"` (solid) and the footnote text does not name the grey line; event markers are the dashed ones. Events footer promises markers merge within 8 px; `graph()` accepts only two markers.
23. Event marker label column placement: markers 1 and 2 default to y=82 and 100; they may collide with the now label/gap text; mock hand-tunes `ty` for Fall.
24. P3 column tick marks use a different offset (+7.2 and +17.6 px) from the P1/P2 columns (+25 / +61.2 px); the time scale of the `ALL P3` column is not specified (it is the open-ended phase).
25. Sparkline hairlines (09:00/11:00/13:00) are drawn only for row sparklines on the 08:00–13:30 axis; the dept sparkline has none; the past-term sparkline (`Taken by slot`) reuses the same hairlines at 08:00–13:30 positions, which are meaningless for slot-indexed data.
26. Nav `aria-current="page"` is on `Courses` for the Course page; `Overview` on Overview; heading `h1` is absent on Overview (the first heading is `h2` `So far`) and on phone Overview.
27. Search placeholder identical (`Course, title or professor`) but the Courses page also has its own `Filter by code, title or professor`; two search boxes on one page.
28. Phone drops the main nav, graph, professors, tooltips, and the heatmap picker; the Course phone page has no way to change "your slot" (column 3 hard-coded).
29. Level filter UI offers 100–400 but the code treats 500 as `>=500`.
30. `cat` field (`h`, `n`, `s`, `hs`) is in the data but never displayed; `lv` only used for the level filter.
31. Contrast items in 1.9 (notably `#9a9a96` text on white at 2.8:1 for done slots, removed rows, tick labels).
32. Events board mock typographic details differ from live pages: abbreviated names (`A. Karimova`), no bars or sparklines, grid column widths 34/1fr/36/66 are Events-only.
