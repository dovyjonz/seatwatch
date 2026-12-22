# Consistency audit: Sys* artboards

Source: `SysHome`, `SysCourse`, `SysCourses`, `SysPhoneHome`, `SysPhoneCourse`, `SysEvents` (`.dc.html`).
Abbreviations: H, C, Cs, PH, PC, E.

**Headline:** the shared `<helmet><style>` block is byte-identical in all six files (`.sw .lab .h2 .t .tag .chg .strip .btn .seg .kfs .kf .slots .slot .grps .tl .lim .was .thb`). The class layer is standardized. The drift is in inline `style="…"`: per-page section gaps, re-sized one-offs of class components, and SVG text sizes. E adds one extra block (`.chips .srow .sp .ev td`) and redeclares `.chg.dn/.chg.mu` identically, which is redundant.

## 1. Spacing

### Observed values (padding, margin, gap; classes + inline, all files)

| px | Approx. uses | Where (examples) |
|---|---|---|
| 1 | 4 | `.chg` `padding:1px 4px`; PH row `gap:1px` (x2) |
| 2 | ~20 | `.strip gap:2px`, `row-gap:2px`, `.tag` pad-bottom 2, `.h2 margin:0 0 2px`, C `margin-top:2px` x3, `padding:2px 0` C/PC, `border-spacing:2px` heatmap |
| 3 | ~18 | `.kf gap:3px`, `.side .grps gap:3px`, `.tag padding:3px 5px 2px`, H `margin-top:3px`, H kf/dept `gap:3px`, PH/PC `padding-top:3px`, E `.chips gap:3px 4px`, Cs `row-gap:3px` |
| 4 | ~30 | `.h2 padding-bottom:4px`, `.grps gap:4px 10px`, `.grp gap:4px`, `.chg` 4px h-pad, `.t th` bottom 4, header band `4px 16px 6px 0`, nav `gap:4px 20px`, E `margin:4px 0 0` x4, `18px 0 4px` |
| 5 | 6 | `.tag` 5px h-pad, `.slot padding:5px 8px 6px`, Cs `5px 6px`, `5px 10px`; PH `gap:5px` x2 |
| 6 | ~25 | `.t th/td` 6px v-pad, search `6px 10px`, H/C graph `margin-top:6px`, C `gap:6px` x5, PC `gap:6px` x3, H sort group `gap:6px` |
| 7 | 4 | PH depts `7px 0 8px`; PC `7px 0` x2; E `.ev td 7px 14px 7px 0` |
| 8 | ~15 | search label `gap:8px`, H/C `gap:8px` x3, `.slot` h-pad 8, PH/PC header `12px 0 8px`, C `padding-top:8px`, `padding-right:8px` x2, PC `margin-top:8px`, Cs `column-gap:8px` |
| 9 | 1 | H dept tile `padding: 9px 0 10px` |
| 10 | ~25 | `.t` cell right-pad 10, `.btn padding:0 10px`, `.kf` top 10, `.grps` col gap 10, header row `14px 0 10px`, C/PC `gap:10px`, PH row `10px 0 11px`, E `.srow column-gap:10px` |
| 11 | 1 | PH watch row `padding:10px 0 11px` |
| 12 | ~10 | `.h2 gap:12px`, `.kf` bottom 12, H kpi `12px 0 14px`, phone header `12px 0 8px`, Cs `gap:12px` x3, PH `column-gap:12px` |
| 14 | ~12 | `.kf margin-right:14px` & pad 14, header row top 14, phone side pad `0 14px`, PH tiles `column-gap:14px`, `gap:4px 14px`, C/E `gap:14px`, E section gap 14, `.ev td` right 14, C `gap:6px 14px` |
| 16 | 4 | header band `4px 16px 6px 0`, C `gap:16px` x2, Cs `gap:16px` |
| 18 | 3 | H dept grid `column-gap:18px`; PC section gap 18; E group row `padding:18px 0 4px` x5 |
| 20 | 5 | nav `gap:4px 20px`; PH section gap 20; C `gap:20px 40px`; Cs `gap:10px 20px` |
| 22 | 1 | Cs section gap 22 |
| 24 | 2 | C section gap 24; C/E `gap:24px` |
| 26 | 3 | H section gap 26; H/C `gap:26px 36px` |
| 28 | 5 | desktop side pad `0 28px` (H/C/Cs); header `gap:10px 28px`; E top pad 28 |
| 32 | 1 | Cs `gap:32px` |
| 36 | 3 | H grid `column-gap:36px`; H/C `26px 36px` |
| 40 | 4 | phone bottom pad 40; E side pad 40; C `gap:20px 40px` |
| 60 | 4 | desktop bottom pad 60 |
| -1.5 | 1 | `.seg .btn+.btn margin-left:-1.5px` (border overlap, keep) |

Implied scale: a 2/4/6/8/10/12/14 micro-scale plus a loose 18–40 macro range with no repeat. Outliers: 1, 3, 5, 7, 9, 11 (odd optical nudges); 18/20/22/24/26 page gaps; 28 vs 32 vs 36 vs 40 gutters.

### Proposed scale (least visual change; most values move ≤2px)

`--s-0: 2` `--s-1: 4` `--s-2: 6` `--s-3: 8` `--s-4: 12` `--s-5: 16` `--s-6: 24` `--s-7: 32` `--s-8: 48` (plus `--s-px: 1` for hairline offsets, `--s-10: 10` kept only as table-cell gutter, see below).

| Observed | Token | Note |
|---|---|---|
| 1 | s-px | keep for `.chg` v-pad only |
| 2, 3 | s-0 (2) | `.kf gap`, `.side .grps` 3→2; `.tag` keep `3px 5px 2px` as optical box (exempt) |
| 4, 5 | s-1 (4) | PH `gap:5px`→4, `.slot` 5→4 |
| 6, 7 | s-2 (6) | `.ev td` and PH tiles 7→6 |
| 8, 9 | s-3 (8) | H tile `9px 0 10px` → `8px 0 8px` |
| 10, 11 | s-10 (10) / s-3 | keep 10 for `.t` cell gutter and `.btn` h-pad (shared, widely used); PH `10px 0 11px` → 10/10 |
| 12, 14 | s-4 (12) | `.kf` 14→12, phone gutter 14→16 (see layout), `.ev td` right 14→12 |
| 16, 18, 20 | s-5 (16) | H dept col-gap 18→16; nav gap 20→16 |
| 22, 24, 26, 28 | s-6 (24) | desktop section gap 22/24/26 → 24; side pad 28 → 24 or 32 (pick 32 for 1280) |
| 32, 36, 40 | s-7 (32) | column gutters 36/40 → 32 |
| 60 | s-8 (48) | page bottom |

## 2. Type

Families: Plex Sans (body), Plex Sans Condensed (`.cn .lab .code .tag .btn .chg .tl .lim`, graph SVG), EB Garamond (`.h2 h2`, `.serif`).

| Role (proposed) | Observed combos | Where | Action |
|---|---|---|---|
| display-xl | 500 40/1 | C KPI/hero (`font-size: 40px; line-height: 1`) | one-off; fold into display 34 or keep only for course hero |
| display | 500 34/1, ls -.01em | `.kf b`, H inline kpi | keep |
| display-phone | 500 28 (PH/PC `.kf b` override), 32 cn 600 (PC h1 code), 26 serif (PC title) | PH, PC | define as 28; 32/26 pair is the phone course title, keep as `title-phone` |
| clock | 500 30/1 (H/C/Cs header), 26/1 (phone header) | header band | keep both (responsive), one token each |
| h2 | 500 23/1.15 Garamond | `.h2 h2` all files | keep |
| brand | cn 600 17, ls .12em (desktop) / 15 (phone) | header | keep |
| number-lg | 500 20 (`.big`) | tables, rows | keep |
| code-lg | cn 600 17/1.1 | PH watch row | = `.big` size drift; use 17 or 20, not both |
| body | 15/1.35 | `.sw`, nav 500 15, `.slot b` 600 15 | keep |
| body-sm | 14 | search input (desktop), Cs filters/labels x5, PC x2 | merge with 13 or 15 |
| small | 13 / 1.25 | `.ttl`, `.kf small`, `.slot`, heatmap table 13 (C) | keep |
| caption | 12 | `.was`, slot sub-lines, gain text, PC heatmap 12, graph annotations | keep |
| label | cn 600 12/1.2 ls .07em UC #6e6e6e | `.lab`, `.t th`, `.btn` (12/1) | keep; `.btn` line-height 1 is fine |
| tag | cn 600 11/1 ls .07em UC | `.tag` | keep |
| chip | cn 600 11/1.2 ls .04em | `.chg` | ls .04 vs .07 on 11px condensed; unify to .05 |
| micro | cn 600 10/1 and 10/1.2 ls .05em UC | `.tl`, `.lim` | merge line-height to 1.2 |
| tile-foot | 11 | PH dept `font-size: 11px` vs H dept foot 12px | use caption 12 |
| svg-axis | 11, 11.5, 12, 13, 15 | H/C graph `<text font-size="11.5">` x10, `11` x4 | 11 vs 11.5 vs 12 near-dupes; and viewBox 1200 rendered ~980px wide scales them by ~0.82 → 11 ≈ 9px, 11.5 ≈ 9.4px |
| sparkline legend | 11 | E 22× `font-size="11"` | ok |

Near-duplicates to collapse: 11/11.5/12 (SVG), 13/14, 17 (code-lg)/20 (`.big`), 26/28 phone display, letter-spacing .04/.05/.07 on condensed UC labels (`.chg` .04, `.tl/.lim` .05, `.lab/.tag/.btn` .07). Proposed type roles: `display 34`, `display-s 28`, `clock 30/26`, `h2 23`, `num 20`, `body 15`, `small 13`, `caption 12`, `label 12 UC .07em`, `tag 11 UC .07em`, `micro 10 UC .07em`. SVG text should be sized in rendered px (set viewBox width = render width, or divide by scale).

## 3. Colour

| Literal | Uses (H/C/Cs/PH/PC/E) | Role | Distinct meaning? |
|---|---|---|---|
| #151515 | 42/53/26/19/24/62 | ink, strong rules, btn fill | yes: `ink` |
| #ffffff | all | paper | `paper` |
| #6e6e6e | 30/30/9/9/9/7 | secondary text (`.lab .mute .ttl .was`) | `ink-2` |
| #555555 | 1 each | `.chg.mu` text on #ececea | near-dup of #6e6e6e; only needed for contrast on tint. Replace with #6e6e6e? #6e6e6e on #ececea ≈ 4.4:1 (fails) → keep a darker value but name it `ink-2-on-tint` or just use #6e6e6e→#5f5f5f globally |
| #9a9a96 | 23/27/1/1/3/6 | done slots, axis ticks/labels, previous-day line, 1.5px top rule (C) | `ink-3`, decorative only |
| #c9c9c4 | 8/9/0/0/0/1 | graph slot dividers (0.75 stroke), C `border-color`, E | `rule-strong` grey |
| #e6e6e3 | 10/9/7/5/5/3 | table row rules, kf dividers, tile rules, gridlines | `rule` |
| #e2e2de | 2 in H/C/Cs/PH/PC (JS-generated) | strip empty cell / bar track | near-dup of #e6e6e3 → merge to `rule` (or `track`) |
| #ececea | 1 each | `.chg.mu` bg | `tint-neutral`; near-dup of #e6e6e3, merge unless it must differ from rules (it doesn't: one is fill, one is line) → merge |
| #f4f4f1 | H, C | graph future band fill | `tint-neutral` merge with #ececea (both neutral fills) |
| #fff8cc | H only | one highlight fill | one-off; use #ffd60a at opacity like graph (`opacity=".2"`) or drop |
| #ffd60a | all | people/now/fast highlight | `accent` |
| #1f5c99 | all, E 23 | more seats, focus ring | `up` |
| #dbe7f3 | 1 each | `.chg.up` bg | `up-tint` |
| #b43c1a | all | fewer seats, full, cap line | `down` |
| #f6e0d9 | 1–2 each | `.chg.dn` bg | `down-tint` |
| rgba(21,21,21,.08), .36, JS `.06+.3*f` | C, PC | graph area, heatmap ramp | ink alpha; keep as formula |

Minimal set (12): `ink, ink-2, ink-3, paper, rule, rule-strong, tint, accent, up, up-tint, down, down-tint`. Drop #555555 (darken `ink-2` slightly instead), #e2e2de, #ececea, #f4f4f1 (→`tint`), #fff8cc.

### Contrast (small text, WCAG 4.5:1)

| Pair | Ratio (approx.) | Where | Verdict |
|---|---|---|---|
| #6e6e6e on #fff | 5.1 | `.lab`, `.ttl`, `.mute` | pass |
| #9a9a96 on #fff | 2.8 | `.slot.done` text 13–15px; graph tick labels `font-size="11" fill="#9a9a96"` (≈9px rendered) | **fail** |
| `opacity:.6` "P1" inside `.slot` (#151515) | ≈3.9; inside `.slot.done` ≈1.9 | header slots, all files | **fail** |
| #6e6e6e on #f4f4f1 | 4.6 | graph labels over future band | borderline |
| #6e6e6e on #ececea (if merged) | 4.4 | — | reason to keep a darker chip text |
| #555555 on #ececea | 6.4 | `.chg.mu` | pass |
| #b43c1a on #f6e0d9 | ≈4.6 | `.chg.dn` 11px | borderline pass |
| #1f5c99 on #dbe7f3 | ≈5.6 | `.chg.up` | pass |
| #fff on #b43c1a | ≈5.6 | `.tag.full` | pass |
| #151515 on #ffd60a | ≈14 | `.tag.fast`, `.slot.now`, `.chg` | pass |

## 4. Rules and borders

| Weight | Colour | Use | Files |
|---|---|---|---|
| 2px | #151515 | top of KPI band `.kfs`, header slot band, Cs dept nav top | all |
| 2px | #b43c1a / `{{c.line}}` | C one top rule; C section-picker button `border-bottom: 2px solid {{ c.line }}` | C |
| 2px | #1f5c99 | focus outline | all |
| 1.5px | #151515 | `.h2` underline, `.tag`, `.btn`, search inputs; E group rows `border-bottom:1.5px` | all |
| 1.5px | #9a9a96 | C `border-top:1.5px solid #9a9a96` | C only (one-off) |
| 1px | #151515 | `.t th` bottom, `.slots` bottom, `.slot.r2` left (day break), header band bottom | all |
| 1px | #e6e6e3 | `.t td`, `.kf` right, `.slot` left, tile/row rules | all |
| 0.75 (SVG) | #c9c9c4 / #151515 | graph slot dividers / now-line | H, C |

Hierarchy is consistent: 2px band > 1.5px heading/control > 1px structure (ink) > 1px hairline (grey). Exceptions: C 1.5px #9a9a96 top rule (no other grey 1.5px) and C 2px #b43c1a; E uses 1.5px ink for in-table group headers, which reads as `.h2` and competes with the real `.h2` above (acceptable for a catalogue, but use `.t th` weight 1px in product pages). Note 1.5px on 1x displays rounds unpredictably; consider 1px/2px only.

## 5. Components

| Component | Files | Differences | Proposed standard |
|---|---|---|---|
| Page shell `.sw` | all | H/C/Cs `max-width:1280; padding:0 28px 60px`; E `width:1280; padding:28px 40px 60px`; phones `width:390; padding:0 14px 40px`; gap 26/24/22/14/20/18 | one shell: desktop pad 32, phone 16, section gap 24 desktop / 16 phone |
| Header | H/C/Cs vs PH/PC; E none | desktop: brand 17 + nav + search, row `14px 0 10px`; phone: brand 15 + date `.lab`, row `12px 0 8px`, **no nav** | phone needs a nav entry (menu or tabs); share padding token |
| Nav | H/C/Cs | identical inline (`gap:4px 20px`, 15/500, active underline 2px offset 6) | promote to class |
| Search | H/C/Cs desktop 14px, `6px 10px`, min-h 34; Cs filter 14px `5px 10px` min-h 32; PH 15px `8px 10px` min-h 44 | 3 sizes; desktop 34 vs `.btn` 30 | control height token: 32 desktop (btn and input), 44 phone |
| `.h2` | all | identical class; right slot holds `.lab` or `.seg` | keep |
| `.lab` | all | identical; E overrides colour to #151515 on group rows | keep |
| `.t` table | H/C/Cs/E | identical class; E `.ev td 7px 14px 7px 0` override; C heatmap is a separate `border-spacing:2px` table (13px; PC 12px, `table-layout:fixed`) | E override → use `.t`; heatmap is its own component `.heat` |
| `.tag` | all | identical | keep |
| `.chg` chips | all; E `.chips` wrapper | E-only `.chips` container (`gap:3px 4px`), elsewhere chips sit loose | move `.chips` to shared |
| Seat strip `.strip` | all | base 18px; `.t .strip i` 16; `.side .strip i` 12; PH inline `height:12px`; widths `max-width:104/156` | 3 sizes ok (table 16, side/phone 12); delete base 18 if unused |
| Group label `.tl` | all | PH inline `width:24px` | fine |
| Sparkline | H/C/Cs (96×20 watch), H dept (100%×24, stroke 1.25), E (150×38, stroke 1.25/1.5) | 3 sizes, 2 strokes | sizes ok per context; one stroke 1.5 |
| Buttons `.btn`/`.seg` | all | base min-h 30; C section picker is non-`.btn` (`cn` 12/1.15, min-h 34, border-bottom 2px); Cs `min-width:84px` watch btn; PC `min-height:44px` inline | min-h 32 desktop / 44 phone via token; section picker → `.seg` variant |
| KPI `.kfs/.kf` | H (two built separately), PH/PC | H "So far" sidebar rebuilt inline (`gap:3px; padding:12px 0 14px; border-bottom`) instead of `.kf`; phone `.kf` inline-overridden (`margin-right:0; padding-left:0; border-right:0`, `b` 28px) | add `.kf--stack` and `.kfs--phone` modifiers |
| Dept tiles | H, PH, Cs (nav list) | H: `minmax(140px)`, col-gap 18, `9px 0 10px`, code/pct 16px, sparkline, foot 12px; PH: 3 cols, col-gap 14, `7px 0 8px`, 15px, 5px bar, foot 11px | one tile: pad 8/8, foot 12, gap 16 desktop/12 phone; bar vs sparkline intentional |
| Slot strip `.slots` | H/C/Cs (8 col), PH/PC (4 col inline override, `border-bottom:0`) | clock block pad `4px 16px 6px 0` vs `4px 10px 6px 0` | ok; tokenise pad |
| Graph | H, C | same SVG 1200 viewBox; text 11/11.5/12/13/15 user units | render-size text (see Type) |
| Heatmap | C (13px), PC (12px) | separate inline tables | `.heat` class |
| Watch rows (phone list) | PH | grid `minmax(0,1fr) auto 52px`, gap 12, `10px 0 11px`; PC section rows `38px … 56px 38px` col-gap 10; E `.srow 34px … 36px 66px` | one `.row` grid with code col 36, gap 10/12 |

Touch targets (phone, need ≥44): PH search 44 ok; PC term/watch buttons 44 ok; **PH watch rows** ≈ 10+11+content (ok, >44); **PH dept tiles** `7px 0 8px` + ~15+5+11 ≈ 46 ok but borderline; **`.btn` base 30** used unmodified in PC? (`.seg` pickers outside the two overridden ones fail); slot cells are not links (fine). Desktop: 30 vs 32 vs 34 controls in one header row.

## 6. Layout

| Artboard | Width | Side pad | Section gap | Grid |
|---|---|---|---|---|
| H | max 1280 | 28 | 26 | `210px 1fr` col-gap 36; then flex wrap `gap:26px 36px` (620 / rest) |
| C | max 1280 | 28 | 24 | flex `gap:26px 36px` / `20px 40px` (640 / 360) |
| Cs | max 1280 | 28 | 22 | dept nav 168px + content, gap 32 |
| E | fixed 1280 | 40 (+28 top) | 14 | single table |
| PH | 390 | 14 | 20 | 2-col KPI, 3-col tiles gap 14 |
| PC | 390 | 14 | 18 | 3-col buttons gap 6, `1fr 1fr` KPIs |

- Sidebars: H 210px vs Cs 168px vs `.side .strip` 104px; no shared column; gutter 36 vs 32 vs 40.
- Left edges align: everything is flush-left (`.t` cells pad-right only, `.kf padding-left` 0), so `.h2`, tables and tiles share the content edge. Good, intentional.
- Baselines: `.h2` `align-items:baseline` everywhere; KPI rows and tables start 2px below the 1.5px rule (`.h2 margin:0 0 2px`) except graph (`margin-top:6px`) and E groups (18px top) — small, fine.
- Phone 14px gutter is below the common 16px.

## 7. Verdict

Ranked fixes for the build:

| # | What | Where | Fix |
|---|---|---|---|
| 1 | Section gap differs per page (26/24/22/14 desktop, 20/18 phone) | `.sw` inline `gap` in all six | `--section-gap: 24` desktop, 16 phone |
| 2 | Grey text below contrast | `.slot.done` (#9a9a96), `opacity:.6` P-labels, graph tick text #9a9a96 | text uses `ink-2` min; #9a9a96 only for non-text |
| 3 | SVG text shrinks with viewBox (11/11.5 → ~9px) and 11 vs 11.5 vs 12 drift | H/C graph | size in rendered px; 12 caption min |
| 4 | Control heights 30/32/34/44 | `.btn`, search inputs, C section picker, Cs filter | 32 desktop, 44 phone token; section picker as `.seg` variant |
| 5 | Inline rebuilds/overrides of `.kf` and dept tile | H "So far", PH/PC `.kf` overrides, H vs PH tiles | add modifiers; tile pad 8/8, foot 12 |
| 6 | Gutters 28/32/36/40 and sidebars 210/168 | H, C, Cs, E | 32 gutter, 32 side pad, one sidebar width (200) |
| 7 | Near-duplicate greys/tints | #555555, #e2e2de, #ececea, #f4f4f1, #fff8cc | 12-token palette (§3) |
| 8 | Odd paddings 3/5/7/9/11 and 14 | `.kf`, `.slot`, PH rows, H tiles, `.ev td` | snap to scale (§1) |
| 9 | Label letter-spacing .04/.05/.07 | `.chg`, `.tl/.lim`, `.lab` | .07 for UC labels; chips non-UC may stay .04 |
| 10 | 13 vs 14px, 17 vs 20 number sizes | Cs filters, PH code 17 | use 13 and 20 |
| 11 | Phone has no nav | PH, PC header | add nav |
| 12 | E duplicates `.chg.dn/.mu`, uses own `.ev td` | SysEvents 2nd `<style>` | drop duplicates |

Intentional, keep:
- Rule hierarchy 2 / 1.5 / 1 ink / 1 grey (consistent across files).
- Three strip heights (16 table, 12 side/phone) and three sparkline sizes (per context).
- Phone clock 26 vs desktop 30, phone display 28 vs 34, phone slot strip 4 cols vs 8.
- `.tag` `3px 5px 2px` optical padding and `.seg` `-1.5px` overlap.
- Dept tile bar (phone) vs sparkline (desktop).
- Colour semantics yellow/blue/rust/grey (E legend: people / more / fewer / neutral).
- E is a catalogue artboard: fixed width and 1.5px group rows are fine there, not product styling.
