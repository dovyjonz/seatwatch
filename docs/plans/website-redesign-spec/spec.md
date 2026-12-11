# Website redesign: spec

Status: in progress. Rounds 1–2 resolved (01–12, 14–20); 21 merged into 23. Round 3 (§14):
ticket 28 resolved (`d0bdd4b0`, 2026-12-09); tickets 22, 23, 24
and 31 resolved (2026-12-11); 25–27, 29, 30, 32 and 33 ready-for-agent; 30 also
waits for estimator ticket 03 (01 and 02 resolved); 33 ends with the owner's review of the
handbook tables (tags + study plans). Ticket 13, the production cutover, is ready-for-human: it
needs the owner's explicit authorization for each production action.
Source: design `https://claude.ai/artifact/5AL7og52UXPG2TKJcMDcyz`, version
`1796400687-fb0a`, page "One visual language". It has six artboards: SysHome,
SysCourse, SysCourses, SysPhoneHome, SysPhoneCourse and SysEvents. All values are
transcribed in `evidence/design.md`. Owner request 2026-12-04: "new website design,
using the modern web guidelines". Later owner messages: check that components, spacing
and margins are standardized; "no need for profs page"; "make sure the desktop design
has healthy margins"; and a question about the old graph's sliding annotation
(Decision 9).
Checked: jj change `rpwuotqwqrtp` (git `9232d8f5`, parent `de29e69a`, main), with
unrelated uncommitted edits in `src/seatwatch/data/instructor_normalization.py` and
its test (leave them alone). Measurements are in `evidence/design.md`,
`evidence/data-gaps.md` and `evidence/consistency.md`. Guidance came from Modern Web
Guidance guides retrieved 2026-12-04: dialog, dark-mode, color, responsive-design,
card, performance, visually-stable-font-fallbacks, motion, accessibility, css-layout,
toolbar and respect-os-text-scale. Not checked: real snapshot cadence around each slot
start (ticket 02 measures it), current v3 blob sizes (ticket 02 measures them), and how
Telegram renders the Mini App in dark mode on iOS and Android.
Builds on: none.

## 1. Goal and what's missing

SeatWatch gets a new visual language and a new structure. Today it is a dark, monospace,
single page: a course grid, a modal and Chart.js. It becomes a light-and-dark, editorial
site of real pages with three faces: IBM Plex Sans, IBM Plex Sans Condensed and EB
Garamond. There are three pages:

- **Overview**: how registration is going right now.
- **Courses**: every course, filterable.
- **Course**: one course in depth.

Watching is a section on Overview, not a page. Every component uses one spacing, type and
colour scale (section 4). It must be live before Spring 2027 priority registration opens
on **Tue 22 Dec 2026 09:00** (section 10).

| Item | Design ref | Route / module | Today | Ticket |
| --- | --- | --- | --- | --- |
| Tokens, fonts, light/dark, page shell, header, slot strip, shared components | design.md §1–2; consistency.md | `frontend/src/ui/`, `templates/base.html.jinja` | dark-only `style.css` (2,499 lines), no web fonts | 01, 14 |
| Summary aggregates: totals, per-slot totals, departments, semester history, slot recap, milestone round/kind | data-gaps.md ranked 1–4, 6 | `website/aggregates.py`, `static_manifest.py` | per-course rows only | 02 |
| Event classification (reopened, moved, cap cut below enrolled…) and recent events | design.md §5 | `website/events.py`, dept blob, summary | raw add/remove/cap/instructor events | 03, 15 |
| Per-semester course index blob (current sections, sparkline, chips) | data-gaps.md ranked 7 | `website/course_index.py`, manifest | none | 04 |
| SVG step graph, sparklines, scrub readout | design.md §2.9, §2.16 | `frontend/src/components/stepGraph.ts` | Chart.js with zoom, annotations and a pinned readout | 05 |
| Course page (full page) | SysCourse, SysPhoneCourse | `/courses/<sem>/<course>/` | modal over the semester grid | 06, 16, 07 |
| Courses page | SysCourses | `/semesters/<sem>/courses/` (new) | grid on the semester page | 08 |
| Overview page | SysHome, SysPhoneHome | `/semesters/<sem>/` | grid and filters | 09, 17 |
| Watching section, Copy for bot, Mini App | SysHome Watching, design.md §3.1 | Overview | bookmarks, Mini App watches | 14, 10 |
| Preview cards, root image, favicon, theme-color | none (follows tokens) | `workers/site/src/card.ts`, `frontend/previews/` | dark/mono look | 11 |
| Removal of the old dashboard, smoke tests, docs | none | `frontend/src/*` old modules | none | 12 |
| Production cutover | none | VM, Worker | none | 13 |

### What happens to today's features

| Today | New site |
| --- | --- |
| Course grid (`grid.ts`), sort select, Full/Near/Open/Starred filters | Courses page table: sortable headers, a "With seats" filter, Level, department nav. The status filters and the sort select are removed. |
| Course modal (`modal.ts`), hash route `#CSCI-101` (`routing.ts`) | Course page at its existing URL. The modal and hash routes are removed. |
| Elective filter (`electiveFilters.mjs`) and its test | Removed (**Owner**). |
| Copy for bot (`telegramImport.mjs`, `#telegramBookmarkImport`) | Kept, in Overview's Watching section on the web (**Owner**). |
| Older semesters nav (`templates._build_nav_html`) | Kept, as a term menu in the header (**Owner**). |
| Compare-semesters toggle (`comparison.ts`) | The Course page's term switch and the grey previous-term graph line. |
| Course event history (`events.ts`) | Kept, as the "All changes" list on the Course page (**Owner**). |
| Chart.js, Phases/Steps/Time modes, zoom and pan, pinned readout | SVG step graph with a scrub readout (Decision 9). The three npm deps are removed. |
| Registration-unavailable bands (limiting section type full) | Kept, as a light `down-tint` band in the course graph. |
| Section type selector on the chart | A `.seg` in the graph heading when a course has more than one section type. |
| Toasts (`#toastContainer`) | One polite live region for "Copied" and errors. |

## 2. Rules (agents run in parallel)

- **Hot files**, merged one ticket at a time:
  - `src/seatwatch/website/static_manifest.py`
  - `src/seatwatch/website/templates.py`
  - `src/seatwatch/services/website_service.py`
  - `frontend/src/manifestData.mjs`
  - `frontend/vite.config.mjs`
  - `frontend/package.json` with `package-lock.json`
  - `frontend/test/browser-smoke.spec.mjs`
    - `frontend/src/ui/components.css`
  - `Makefile`

- **Reserved versions**:
  - `SUMMARY_SCHEMA_VERSION = 2`: ticket 02.
  - `DEPARTMENT_SCHEMA_VERSION = 2`: ticket 03.
  - `MANIFEST_VERSION = 2`: ticket 04 (adds the course-index reference).
  - Validators change on both sides in the same ticket: `_validate_summary_v3`
    (`static_manifest.py:568`) and `validateV3Summary` (`manifestData.mjs:200`), with
    their department and manifest siblings. No reader accepts the old version (AGENTS.md:
    "Remove obsolete paths instead of adding compatibility layers").
- **Do not touch** `frontend/src/style.css` or the old modules while new pages are built.
  Ticket 12 deletes them. New CSS lives in `frontend/src/ui/` under
  `@layer tokens, base, components, pages`.
- **Pure logic goes in `.mjs`** under `frontend/src/model/` so `node --test` can test it,
  as `manifestData.mjs` and `courseSearch.mjs` are today. DOM code goes in `.ts` under
  `frontend/src/components/` and `frontend/src/pages/`.
- **Modern Web Guidance** (owner, 2026-12-04: "make sure everything is done with
  modern web guidance skill"). Every ticket that writes HTML, CSS or client JS (01, 05–12, 14–17)
  loads the `modern-web-guidance` skill before writing code. It retrieves the guides its
  ticket lists under "Modern Web Guidance" with
  `NPM_CONFIG_CACHE=/private/tmp/npm-cache npx -y modern-web-guidance@latest retrieve
  "<id>,<id>"`, and searches for anything else it builds that has no guide listed. It
  follows the guides' patterns, and their fallbacks for features that are not Baseline
  widely available. Before finishing, it does the skill's Step 3 cross-check and writes
  in the ticket's Comments which guides it used and any guidance it deliberately did not
  follow, and why. Where a guide and this spec disagree on behaviour, the spec wins; on
  how to build it (markup, APIs, fallbacks), the guide wins. Guides already reflected
  here:
  - sortable headers use invoker commands (`commandfor`, `--sort`) with a click
    fallback when unsupported, and announce each sort in `#status` (sortable-table);
  - Copy for bot uses an invoker command with the Async Clipboard API and a click
    fallback (copy-button);
  - the term menu and All changes use `<details>` (accordion);
  - no `light-dark()`, and two theme-color metas (dark-mode);
  - `font-size-adjust` metric fallbacks (visually-stable-font-fallbacks);
  - rem type that follows the OS text size (respect-os-text-scale);
  - both pages opt in to cross-document view transitions, and pages work without them
    (cross-document-transitions).
- **Do not edit** `src/seatwatch/data/instructor_normalization.py` or its test. They have
  the owner's uncommitted work. Call the module's public functions only.
- **Production**: no ticket except 13 touches the VM, Cloudflare, the bot or the
  databases (AGENTS.md: "each production mutation needs explicit authorization").
  `make deploy-vm` is not run by agents. The one production command is ticket 13's
  `seatwatch deploy --force`, run by the owner.
- **Secrets**: never print tokens, Telegram IDs or env dumps.
- **Version control**: use jj, with no co-author trailers.
- **Tests**: use fixtures in `tests/conftest.py` and temporary databases. There is no
  `data/` in cloud sessions.

## 3. Shared definitions (all tickets use these words)

- **Slot** is a visible entry under `settings.toml` `[semesters.X.priorities]`.
  The site orders slots by time and omits milestones whose label starts with
  `_`. Terms differ.
  - Summer 2026 has P2 groups `Y3+` and `Y1+`. Its round `"4"` is hidden by the
    label `_Cap+`.
  - Fall 2025's P1 Y1 is a week after its other P1 slots.
  - Spring 2026, Fall 2025 and Summer 2025 have no deadlines.

  `round` = `P{key}` (`"1"` → `P1`, `"2"` → `P2`). `group` = the configured
  label (`Y4+`, `Y3+`, `ALL`). Deadlines (Drop, WL, Close) use `kind: "deadline"`.
  The graph has **one column per slot** (9 for Spring 2027, 7 for Summer 2026).
  The slot strip shows **every slot**, including P3, which stays open for a month.
- **Year in group**: `Y4+` contains Y4+. `Y3` contains Y3. `Y3+` contains Y3 and Y4+.
  `Y1+` and `ALL` contain every year.
- **As of**: Python's "now" is the latest snapshot's `observedAt` (`asOf` in the
  summary). It is never the wall clock, so builds are deterministic and blobs are
  content-addressed. Snapshots are stored only when data changes
  (`checkpointed_state.py:421`), so `asOf` is "the last change seen", not "the last
  poll".
- **Open slot**: the latest slot whose start is ≤ the reference time. There is none
  before the first slot. Data-derived labels ("Y2 slot" columns, gains, KPI captions)
  use the build's open slot (`summary.openSlotIndex`, computed at `asOf`). The slot
  strip and countdowns use the browser clock. When the browser's open slot is newer
  than the build's, the strip moves on and the pages show the stale line (§4.5).
- **Term end**: the last deadline + 24 h. If the term has no deadlines, the last slot's
  start + 7 days.
- **Term states** (browser clock):
  - `before`: no slot has opened yet.
  - `live`: some slot has opened and now is before term end.
  - `ended`: after term end, or the semester is not the latest one.
  Every page renders all three states.
- **Slot gain**: enrolled now − enrolled at the open slot's start. The column header
  reads `{group} slot` (e.g. `Y2 slot`; `P3 slot`) and the sort button reads
  `Since {HH:MM}`. In `before` the column is hidden. In `ended` it is replaced by
  **Full by**.
- **Full by**: the first slot at whose end (the next slot's start, or term end for the
  last slot) the thing was closed:
  - a course: its limiting type had 0 left in every live section of that type;
  - a professor: all of their live sections had 0 left.

  Shows `never` when that never happened (the design's "had seats"). Rust when the slot
  is one of the first three slots, muted otherwise.
- **Day window**: the Astana calendar day of `asOf`, from 1 h before that day's first
  slot (or 08:00 if the day has no slot) to `asOf`. It is used by "since 08:00",
  "Section changes today", row sparklines and cap-delta lines. Its label is its start
  time, e.g. `08:00`.
  - When the `asOf` day is not today in the browser, the heading names the day instead
    of saying "today": `Section changes, Wed 13 Jan`. This happens on quiet days in P3.
- **Seat sums**: semester and department totals sum every section of every type. That
  is the design's figure (`19,838 of 37,044`); students in Lec + Lab count twice, and
  the label says "seats", not "students". A course's `enrolled`, `capacity`, `left` and
  `atSlotStart` are those of its **limiting type** (Decision 16).
- **Status** (per section, type or course). For a course it applies to the limiting
  type.
  - `Full`: left ≤ 0.
  - `Few left`: left ≤ max(5, ceil(0.1 × cap)).
  - `Open`: otherwise.
  - `Gone`: removed.
- **Limiting type**: the section type with the fewest seats left, as
  `src/seatwatch/availability.py` already computes it. Reuse it; don't write a second
  implementation. A course's **Left** is the limiting type's left. It shows the type
  label (`Rec`, `Lab`…) only when it is not the lecture. Type names come from
  `availability.SECTION_TYPE_NAMES`, emitted into the summary as `sectionTypeNames`.
  The frontend reads them from there and has no map of its own.
- **Your year**: `Y1 | Y2 | Y3 | Y4+`, saved in localStorage key `seatwatch.year` via
  `safeStorage.mjs` (**Owner**). "Your slots" are the slots whose group contains your
  year. **Your slot** is:
  - the open slot if it is one of yours (`open now`);
  - else the next of yours (`in 1 h 30`);
  - else the last of yours (`opened Tue 15:00`).

  If no year is set, the Your slot KPI shows a `Pick your year` control.
- **Numbers**:
  - Thousands separators everywhere (`19,838`).
  - Negative numbers use U+2212 (`−24`). Positive deltas are prefixed `+`. Zero gain is
    blank in tables and `0` nowhere. This fixes the mock's `+-1` and its 0-vs-blank
    conflict.
  - Times are `HH:MM` in Asia/Almaty for today, `Tue 00:02` for another day of the
    current term, and slot wording (`in P1 Y2`, `before P1`) in ended or previous-term
    views.
  - Countdowns read `in 1 h 30` / `in 25 min`.

## 4. Design system (tickets 01 and 14)

Read `evidence/design.md` §1–2 for each component's exact markup and values. Where it
differs from the normalized scale below, **the scale wins**. That is how the owner's
"components are standardized, consistent spacing, margins" request is met. The audit is
in `evidence/consistency.md`.

### 4.1 Page shell and margins (owner: "healthy margins")

The mock's 28px side padding at a 1280 max-width is too tight. Use these instead:

| Token | Value | Notes |
| --- | --- | --- |
| `--page-max` | 1200px | content width cap |
| `--page-pad` | `clamp(16px, 4vw, 64px)` | 16 at 390, 31 at 768, 51 at 1280, 58 at 1440 |
| shell | `max-width: calc(var(--page-max) + 2 * var(--page-pad)); margin-inline: auto; padding-inline: var(--page-pad)` | at 1440 the content sits at x 120–1320 |
| `--section-gap` | 16 (<600), 24 (600–1023), 32 (≥1024) | gap between top-level blocks |
| `--gutter` | 24 (<1024), 32 (≥1024) | between columns in a row |
| `--sidebar` | 200px | Overview "So far" and the Courses department nav (one width) |
| page top / bottom | header row `16px 0 12px` (phone `12px 0 8px`); bottom padding 48 (phone 32) | |
| prose measure | `max-width: 72ch` | notes, empty states, footnotes |

No horizontal page scroll at any width from 320 up. Wide tables scroll inside their
own `overflow-x: auto` wrapper, and the wrapper gets `tabindex="0"` and an
`aria-label`.

### 4.2 Spacing scale

`--s-0: 2px`, `--s-1: 4px`, `--s-2: 6px`, `--s-3: 8px`, `--s-10: 10px` (table cell
gutter and `.btn` horizontal padding only), `--s-4: 12px`, `--s-5: 16px`,
`--s-6: 24px`, `--s-7: 32px`, `--s-8: 48px`. Every margin, padding and gap in
`frontend/src/ui/` uses a token. There are two exemptions:

- `.tag` keeps its optical padding `3px 5px 2px`.
- `.seg .btn + .btn` keeps `margin-left: -1.5px`.

Ticket 01's lint step greps for raw px in those properties (Acceptance 2).

Mapping from the mock: 3→2, 5→4, 7→6, 9→8, 11→10, 14→12, 18–20→16, 22–28→24,
36–40→32, 60→48. The KPI `.kf` gets padding `10px 12px 12px 0` and margin-right 12.
Department tiles get `8px 0 8px`. The slot cell gets `4px 8px 6px`.

### 4.3 Type

Fonts are self-hosted from npm `@fontsource/ibm-plex-sans` (400, 500, 600),
`@fontsource/ibm-plex-sans-condensed` (400, 500, 600) and `@fontsource/eb-garamond`
(400, 500). Subsets: latin, latin-ext and cyrillic (by unicode-range). They use
`font-display: swap`. Fallbacks are `Arial` for the two Plex families and `Georgia`
for Garamond, with `font-size-adjust: from-font` on the root. Preload only Plex Sans
400 latin and Plex Sans Condensed 600 latin. The CSP stays `'self'`. Use
`font-variant-numeric: tabular-nums` on the body.

| Role | Face | Size / line-height | Extra |
| --- | --- | --- | --- |
| display | Plex Sans 500 | 34/1, −.01em | KPI values, h1 title (Garamond 400 34/1) |
| display-s | Plex Sans 500 | 28/1 | phone KPI values; phone course title Garamond 26 |
| code-hero | Condensed 600 | 40/1 (phone 32) | course code in h1 |
| clock | Plex Sans 500 | 30/1 (phone 26) | slot strip clock |
| h2 | Garamond 500 | 23/1.15 | `.h2` |
| num | Plex Sans 500 | 20/1.1 | `.big` |
| body | Plex Sans 400 | 15/1.35 | |
| small | Plex Sans 400 | 13/1.25 | 14px uses are merged here |
| caption | Plex Sans 400 | 12/1.25 | minimum size for any text, including SVG |
| label | Condensed 600 UC | 12/1.2, .07em | `.lab`, `th`, `.btn` |
| tag | Condensed 600 UC | 11/1, .07em | `.tag` |
| chip | Condensed 600 | 11/1.2, .04em | `.chg` (not uppercase) |
| micro | Condensed 600 UC | 10/1.2, .07em | `.tl`, `.lim` |
| brand | Condensed 600 | 17 (phone 15), .12em | wordmark |

Sizes are in px but scale with the user's OS text size: the root `font-size` is `100%`,
and the roles are written in `rem` (15px = 0.9375rem). SVG text is sized in rendered px.
The graph's viewBox width equals its rendered width (ticket 05).

### 4.4 Colour (light and dark)

`:root { color-scheme: light dark }`. Tokens are custom properties. Dark values apply
under `@media (prefers-color-scheme: dark)` on `:root:not([data-theme="light"])`, and
under `:root[data-theme="dark"]`. Ticket 10 sets `data-theme` from Telegram in the Mini
App. There is no toggle. Do not use `light-dark()` (it would need a fallback).

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--paper` | #ffffff | #161615 | page, inputs, unpressed buttons |
| `--ink` | #151515 | #ebebe8 | text, strong rules, pressed fill, taken line |
| `--ink-2` | #5f5f5f | #a6a6a2 | secondary text (`.lab`, `th`, `.ttl`, `.was`, captions); also text on `--tint` |
| `--ink-3` | #858581 | #6e6e6b | **non-text only**: ticks, done-slot rules, removed-row strike, previous-term line (3.7:1 and 3.5:1 on paper) |
| `--rule` | #e6e6e3 | #2e2e2c | row rules, strip and bar track |
| `--rule-strong` | #c9c9c4 | #4a4a47 | graph slot dividers |
| `--tint` | #efefec | #232321 | future band, `.chg.mu` bg, empty strip cell |
| `--accent` | #ffd60a | #ffd60a | people chips, open slot, `Few left` tag; text on it is always #151515 |
| `--up` | #1f5c99 | #7fb0e3 | more seats, focus ring |
| `--up-tint` | #dbe7f3 | #1c3047 | `.chg.up` bg |
| `--down` | #b43c1a | #e8805f | fewer seats, Full, capacity line |
| `--down-tint` | #f6e0d9 | #43231a | `.chg.dn` bg, unavailable band |

Rules for using the tokens:

- The mock's `#9a9a96` text (done slots, removed rows, ticks) becomes `--ink-2`. Its
  `opacity:.6` labels become `--ink-2`.
- `#555555`, `#e2e2de`, `#ececea`, `#f4f4f1` and `#fff8cc` are dropped. The in-progress
  row highlight is `color-mix(in srgb, var(--accent) 20%, var(--paper))`.
- Heat cells use `color-mix(in srgb, var(--ink) calc(6% + 30% * f), transparent)`.
- The `.tag.full` text is `--paper` on `--down`.
- Contrast is checked by a node test (Acceptance 3) on exactly these pairs, in both
  schemes:
  - At ≥ 4.5:1: `ink`/`paper`, `ink-2`/`paper`, `ink`/`tint`, `ink-2`/`tint`,
    `up`/`paper`, `down`/`paper`, `up`/`up-tint`, `down`/`down-tint`, `paper`/`down`
    (`.tag.full`), and `#151515`/`accent`.
  - At ≥ 3:1: `ink-3`/`paper`.
  - `--rule` and `--rule-strong` are decorative dividers and exempt. They never carry
    meaning alone.
  - The values above pass: measured 2026-12-04, the lowest is `down`/`down-tint` light
    at 4.6:1.

Rules: a 2px ink band (KPI row top, slot strip, dept nav top). 1.5px ink for `.h2`,
`.tag`, `.btn` and inputs. 1px ink for `th` and the bottom of the slot strip. 1px
`--rule` for rows. Focus: `outline: 2px solid var(--up); outline-offset: 2px` on
`:focus-visible`.

Corners are 0 and there are no shadows. Motion is limited to state changes the person
caused (sort, term switch, row expand), at most 120 ms, and none under
`prefers-reduced-motion: reduce`. Cross-document view transitions are a progressive
enhancement: `@view-transition { navigation: auto; }`, used only for the header
staying put. Pages must not depend on them.

### 4.5 Components

All are built once and reused: the header and page shell in ticket 01; the rest, including the slot strip and the stale line, in ticket 14; graphics in ticket 05. Their markup
and states are in design.md §2.

| Component | Notes |
| --- | --- |
| Header | Wordmark (link to the current semester Overview); nav `Overview`, `Courses` (`aria-current="page"`; Course pages mark Courses); term menu (`<details>` listing all published semesters, current first, as links to `/semesters/<slug>/`); search form (`role="search"`, `GET /semesters/<slug>/courses/?q=`; an exact course-code match goes straight to the course page). Phone: wordmark + term on row 1, nav as a 2-item link row under it (44px targets), search on Overview and Courses only. On the Courses page the header search is hidden, because the page has its own filter. |
| Slot strip | design.md §2.2. One column per slot on desktop (§3). On phone, a 4-slot window: the last done slot, the open slot, the next and the one after, clamped to the ends of the list. In `before`, the first 4. In `ended`, the last 4. Lines: time, `{group} {round}`, then the status line: `{n} full` (done), `open, {n} full` (open, accent fill), `in 1 h 30` (next), blank (later). A P-boundary 1px ink left rule. In `ended` every slot is done and the clock shows `Ended`. In `before`, the clock shows the time of the latest snapshot. |
| `.h2` | h2 + optional caption or controls on the right, on one baseline. |
| `.t` table | Sortable `th` buttons with `aria-sort`, ↑/↓ suffix. Wrapper scrolls on narrow screens. On phone, pages use row grids instead (design.md §4). |
| Tags | `Open` (ink outline), `Few left` (accent fill), `Full` (down fill, paper text), `Gone` (`--ink-2` outline). |
| Chips `.chg` | yellow (people), `.up`, `.dn`, `.mu`; text from ticket 15's wording; at most 2 then `+N more`. |
| Seat strip | One cell per section, grouped by type with a `.tl` label. Fill = `linear-gradient` of ink (or down when full) at taken %. Heights: 16 in tables, 12 on phone and side, 28 in the Course KPI. |
| Bar | 8px (tables), 5px (phone), 3px (dept nav). |
| Sparkline | 96×20 row and 120×24 tile (ticket 05). |
| KPI `.kfs`/`.kf` | Plus `.kf--stack` (Overview sidebar) and `.kfs--2` (phone 2 columns). |
| `.btn`, `.seg` | `aria-pressed` toggles. Min height 32 (desktop) and 44 (`pointer: coarse` or <600). The Course heatmap's column picker is a `.seg` variant, not a one-off. States: hover (unpressed) `--tint` background; pressed is the ink fill with paper text, and hover keeps it; disabled is an `--ink-3` border with `--ink-2` text and `cursor: default`; focus is the ring. Links underline on hover with a 3px offset. |
| Inputs | search/filter: 1.5px ink border, min height 32/44, `font-size: 1rem` on phone (no iOS zoom). |
| Live region | `#status` with `aria-live="polite"` for "Copied", load errors and empty filter results. |
| Loading and error | Reserved-height skeleton blocks (`--tint`) in the server HTML, so nothing jumps when data arrives. On error: `Couldn't load {semester} data. Reload the page to try again.` with a Reload button. Stale line: shown in `live` when the browser's open slot is newer than the build's, or `asOf` is more than 3 h old. It sits under the strip and reads `Data as of {time}. Seats update here when the registrar file changes.` |

## 5. Read model (tickets 02, 03, 04, 15)

All values are computed in Python at build time. The browser only formats them. Field
names are camelCase, and timestamps index into the summary's shared `timestamps` table
where noted. The current v3 shapes are described in data-gaps.md.

### 5.1 Summary v2 (ticket 02)

These are additions. Existing fields stay.

- `asOf` (latest snapshot `observedAt`), `openSlotIndex` (index into the slot list at
  `asOf`, or null), `termEnd` (§3), and `sectionTypeNames` (from
  `availability.SECTION_TYPE_NAMES`).
- `milestones[]` gains `round` (`"P{n}"` or null), `group` (label string with the
  leading `_` stripped, or null), `kind` (`"slot" | "deadline"`), `fullSectionsAt`
  (number of full live sections at that time, or null after `asOf`) and `totalsAt`
  (`{enrolled, capacity}`, or null). `validateMilestones` (`manifestData.mjs:96-103`)
  currently requires every field to be text, so it changes too.
- `totals`: `{enrolled, capacity, sections, fullSections, courses, coursesWithSeats}`
  at the latest snapshot.
- `semesterHistory`: `{timestamps: [isoString…], runs: [[tIdx, enrolled, capacity]…]}`.
  Only points where a value changed are kept.
- `slotRecap[]`, one per opened slot: `{slotIndex, takenFirst5m | null, takenRest,
  filled}`.
  - `takenFirst5m` = enrolled at the last snapshot ≤ start + 5 min, minus enrolled at
    the last snapshot ≤ start. Snapshots are stored only on change, so a gap means
    nothing changed, not a missed poll.
  - It is null only when history doesn't cover the slot: there is no snapshot at or
    before the start, or the slot started after `asOf`. The UI shows `—` for null.
    Ticket 02 measures poll cadence to confirm the 5-minute split is meaningful.
  - `takenRest` runs from there to the next slot's start (or to now for the open slot).
  - `filled` = sections that went from left > 0 to 0 during the slot.
- `dayWindow`: `{start, end}` per section 3.
- `departments`: `{CODE: {enrolled, capacity, sections, fullSections, atDayStart,
  atSlotStart, spark: [24 ints]}}`. All are seat sums over every section (§3 "Seat
  sums"). `atDayStart` and `atSlotStart` are the enrolled sum at those times. `spark`
  is percent taken, sampled evenly over the day window.
- Each course row gains `enrolled`, `capacity`, `left`, `limitingType`, `atSlotStart`
  (all for the limiting type, §3) and `fullBy` (slot index, −1 = never; computed for
  every term, read by the UI only in ended or previous-term views).
- The semester hash (`checksums.compute_semester_hash`) gains the schema versions
  (summary, department, manifest, course index). Without that, a deploy would skip
  unchanged semesters, which would keep their v1 blobs that the new readers reject.
- `SUMMARY_SCHEMA_VERSION = 2`.

Ticket 02 also measures the real snapshot cadence around every slot start in the local
Spring 2026 and Fall 2025 databases (if `data/` exists). It records the result in the
ticket's Comments.

### 5.2 Events (ticket 03)

Classification runs once, in Python (`website/events.py`). It adds a new `changes`
list to each department blob (`DEPARTMENT_SCHEMA_VERSION = 2`), and the summary's
`recentEvents`. Each change is
`{t: tIdx, course, section, kind, value?, old?, new?, over?, related?}`.

The raw `events` list stays unchanged. These read it today and keep working:

- `historicalComparison.mjs:51,135,195,355`
- `preview.py:56-75,165-216`, which feeds `workers/site/src/card.ts:54`
- the adapter at `manifestData.mjs:461-470`
- the old modal's `events.ts`, until ticket 12

Ticket 12 removes raw `events` only if nothing reads it by then. Ticket 03 must keep the
largest department blob within budget with both lists. The
kinds and their conditions come from the design.md §5.1 catalogue:

| kind | Condition |
| --- | --- |
| `reopened` | Section had left ≤ 0 at the previous snapshot and > 0 now, with capacity unchanged. Value = left now. Same-day repeats on one section are merged in the UI as `×N, +total`. |
| `capRaised` / `capCut` | Capacity changed. A cut with new cap < enrolled carries `over` = enrolled − cap. A raise while left ≤ 0 is `reopenedByCap`. |
| `capReverted` | A raise and a cut on the same section, the same day, netting 0. Replaces both. |
| `added` / `removed` | Section appeared or disappeared, with no pair. |
| `moved` | A removed and an added section in the same course, in the same snapshot, with the same type and the same capacity. |
| `replaced` | As `moved`, but a different capacity: `value` = Δcap. |
| `typeChanged` | Same section number, type suffix changed (`3L` → `3Lb`). |
| `profAssigned` | Old instructor TBA or empty. |
| `profReplaced` | Default instructor change. `since` = seats taken since then (computed in the browser from history). |
| `profNowTBA` | New instructor is TBA or empty. |
| `coTeacher` | The instructor set gained or lost a name while keeping at least one. |

Pairing for `moved`, `replaced` and `typeChanged` is greedy: first by type, then by
section number. Spelling-only instructor changes (equal after
`instructor_normalization`'s public normalizer) are dropped.

`recentEvents` holds the day window's events, newest first, at most 150. It excludes
`reopened` with value 1, and gains `reopenSummary: {seats, sections}` for the whole day.

**Wording**: ticket 15 writes `frontend/src/model/eventText.mjs`, the single source
of chip, watch-row, graph-marker and Overview strings. It takes them verbatim from the
design.md §5.1 catalogue columns. Where the mock conflicts with itself, the Events
board's wording wins (Decision 13):

- The professor chip contains everything: `New 10:42 · was <s>A. Karimova</s> · +31
  since`.
- `Reopened ×3, +4 today`.
- Watch rows read `4S reopened +3` (no colon, no time).
- Overview changes use the `Overview changes` column.

Chip limits, order and lifetime follow design.md §5.2. Chips stay until the next slot
opens; older events appear only in the Course page's "All changes" list.

### 5.3 Course index blob (ticket 04)

There is one per semester, referenced from the manifest as `courseIndex: <sha>`
(`MANIFEST_VERSION = 2`). The Courses page and the Watching section load it instead of
fetching every department blob (that would be ~1.1–1.4 MB).

```
{schemaVersion: 1, semester, generatedAt,
 courses: {CODE: {sections: [[sectionCode, typeLetter, enrolled, capacity], …],
                  spark: [24 ints: % taken over the day window] | [one int per slot: % at each slot end, ended terms],
                  capDeltas: [ints in the day window],
                  chips: [event, …up to 3, since the open slot started],
                  level: int}}}
```

The name `courseIndex` avoids a clash with the existing `website/catalog.py`, which
means "published semesters".

### 5.4 Size targets

Re-measure with `make site-generate` on Spring 2026 and Fall 2025 before and after.
Targets, raw JSON:

- Summary ≤ 160 KB.
- Department blob ≤ 175 KB.
- Course index ≤ 110 KB.

Ticket 02 adds a test that builds the fixture semester and asserts the budgets scale
(fields per course are bounded). Ticket 12 writes the measured numbers and new targets
into `docs/architecture.md`, replacing the stale lines 191–193 (they claim aggregates,
recent-event previews and retired entities that do not exist).

## 6. SVG step graph (ticket 05; wired into pages by 16 and 09)

The marks are in design.md §2.16. It is one component, `stepGraph.ts`, with its pure
geometry in `model/graphScale.mjs`. The mock's absolute coordinates assume a 1200-wide
viewBox. Here they are restated as px offsets and fractions, because the viewBox width
equals the rendered width.

- **Frame**: height 262 px. Left label gutter 58 px (y labels right-aligned 4 px left
  of the axis). A `before` gutter of 16 px after the axis. Right margin 24 px. Plot top
  at 44 px. Baseline 48 px above the bottom. Slot headers at 26 px and 39 px. Tick
  labels 17 px below the baseline. Footnote 34 px below the baseline.
- **X axis**: one equal column per slot (§3), with stretched first minutes inside each:
  0–5 min → 0–0.2 of the column, 5–30 min → 0.2–0.5, 30 min–2 h → 0.5–1.0, piecewise
  linear. Time after 2 h, up to the next slot, is clamped to the column's end.
  - The **last** slot's 0.5–1.0 segment instead spans 30 min to term end (§3). Drop
    and other deadlines inside it are drawn as `--ink-3` markers with their label. This
    resolves the mock's P3 ticks (open question 24).
  - Time before the first slot goes in the `before` gutter.
  - Round boundaries (the first slot of each round after the first) get a 1px ink rule.
    Other column edges get `--rule-strong` at 0.75 px.
- **Series**:
  - taken: ink, 2px, a step line.
  - capacity: down, 2px.
  - previous term: `--ink-3`, 1.5px, rescaled to current capacity and aligned slot by
    slot. Reuse `historicalComparison.mjs` alignment where it fits. When the two terms
    have different slot counts, align by round and group, and leave unmatched columns
    empty.
  - The previous-term line is solid and the footnote says so. The event markers are the
    dashed lines.
- **Bands**: future (`--tint`), OPEN NOW (accent 20%, omitted in `ended`), and
  registration-unavailable (`--down-tint`, course graph only). Move
  `buildRegistrationUnavailableIntervals` from `chartMapping.mjs:452` into `model/`;
  it is already pure.
- **Marks**:
  - The now line, and the `{n} left` gap label (the limiting type's left in the course
    graph).
  - Event markers use `eventText.mjs`. Markers closer than 8 px merge into one,
    labelled `{n} changes`.
  - Labels stack in lanes starting 38 px below the plot top, 18 px apart. A label
    anchors at its end when its x is past 75% of the plot width.
- **Text**: 12px ticks and labels, 15px gap label (rendered px).
- **Accessibility**: `role="img"` with the design's `aria-label` template. A visually
  hidden `<table>` gives the per-slot values (taken and capacity at each slot start and
  at `asOf`) for screen readers.
- **Scrub readout** (Decision 9): on pointer move, or touch-drag, over the plot, a 1px
  ink line follows the pointer. One line replaces the `.h2` caption:
  `{time} · {slot context, e.g. P1 Y3 +4 min} · {taken} of {cap} taken · {prev name}
  {prevTaken}`. It disappears on leave. With the keyboard, the focused graph
  (`tabindex="0"`) moves the readout slot by slot with ←/→ and Home/End, and Esc clears
  it. There is no zoom, no pan and no pin.
- **Sparklines** (`sparkline.ts`): 96×20 row and 120×24 tile, from design.md §2.9.
  Hairlines sit at the day window's slot starts. Ended-term sparklines have one point
  per slot and no hairlines.

Phone (<600) shows no big graph, as the design does.

## 7. Pages

Every page is a static HTML shell generated by Python. It carries the header, slot strip
skeleton, headings, `data-manifest-url` and, for course pages, `data-initial-course`,
`data-preview-hash` and `data-page-archived` (`share.py` and the Worker read these).

Each page has its own Vite entry: `pages/overview.ts`, `pages/courses.ts`,
`pages/course.ts`. Today `_get_asset_info` (`templates.py:50-77`) resolves one entry
and only `css[0]`, and `frontend/test/viteBuild.test.mjs:41` assumes `src/main.js`.
Ticket 01 extends both so that each page gets its entry's script, all of its CSS
(including imported chunks') and modulepreload links. Pages render `before`, `live`
and `ended`.

### 7.1 Course page `/courses/<sem>/<course>/` (tickets 06, 16, 07)

SysCourse and SysPhoneCourse, design.md §3.2 and §4. The page has a breadcrumb, an h1
(code + title + status tag), a term `.seg` and a Watch toggle.

- **Term switch**: the current term and the same-season previous term (when published).
  The state is in `?term=<slug>`.
- **KPIs** (06):
  - Current term: Sections strip, Seats left (limiting type) `of {cap}`, Taken %
    `+n in {group} slot`, Your slot.
  - Previous or ended term: Seats left `of {cap} at end`, Full by, Changes.
- **Sections table** (06): sorts Seats left / Section / Professor. Chips (two, then
  `+N more`), removed rows last. The design's "row expander" (Events footer "Full
  history when the row opens") is resolved as a link: `+N more` goes to
  `#changes-{section}` in All changes. No row expands.
- **Graph** (16): with legend. A type `.seg` appears when there is more than one type;
  the default is the limiting type.
- **All changes** (16): a collapsed `<details id="changes">` list of every `changes`
  entry for the course in the term, grouped by day (by slot, for ended terms), newest
  first, in `eventText.mjs` wording. Each section's entries carry an id anchor.
- **Professors table** (07): uses the previous same-season term for "full by". Its
  caption names that term, so it follows the selected term (fixes open question 21).
  It is hidden when there is no previous term. A professor with no section in the
  previous term shows `new`.
- **Heatmap** (07): "Seats left when each slot opened", with a column picker and an
  answer panel. The default column is Your slot, else the build's open slot, else the
  last slot. The `Pick your year` control is in the Your slot KPI and the answer panel.
- **States**:
  - No previous term: no grey line, legend item, Professors table or heatmap
    previous-term block.
  - New this term while a previous term exists: as above, plus the heatmap's
    previous-term block reads `Not offered in {prev}`.
  - All sections removed: `Gone` tag in the h1. Seats left `0`, caption
    `all sections removed`. The graph ends at the removal marker.
  - Course not in this term (archived page, `data-page-archived="true"` as today):
    `{code} isn't offered in {semester}.` with a link to the Courses page.
  - `before`: KPIs from the latest snapshot. The graph shows only the capacity line and
    `No seats taken yet`.
- **Phone**: as design.md §4. Controls in a 3-column grid. No graph, no Professors, a
  fixed sort. Heatmap simplified, with the selected column following Your slot or the
  open slot.

### 7.2 Courses page `/semesters/<sem>/courses/` (ticket 08)

SysCourses, design.md §3.3.

- Title row and term `.seg`. KPIs for `live` and for `ended`.
- Department nav, 200px, with `All` first. The default is `All`, not the mock's CSCI.
- Filter: substring over code, title and professors. Level `Any/100/200/300/400/500+`
  (adds 500+, fixing open question 29). `With seats` checkbox.
- Table with sortable Course / Left / gain-or-Full-by columns, department group rows
  when sorted by Course in All, and Watch toggles.
- `Show {n} more` in pages of 60.
- State in the URL: `?d=&q=&level=&seats=1&sort=&term=`, via `history.replaceState`.
- Data comes from the summary and the course index.
- Empty result (also where an unknown code typed in the header search lands):
  `No courses match "{q}" in {dept}.` with a `Clear filters` button.
- Phone (not drawn): the department nav becomes a native `<select>`. Rows use the
  phone watch-row grid (design.md §4), with no sparkline and no professors column.
- The mock's `cat` field is not shown and not published (open question 30).

### 7.3 Overview `/semesters/<sem>/` (tickets 09, 17, 10)

SysHome and SysPhoneHome, design.md §3.1. The page has a visually hidden
`<h1>{semester} registration</h1>` (fixing open question 26).

- **Top row** (09): a 200px "So far" stack (Seats left, Sections full) and the "Seats
  taken by slot" graph from `semesterHistory`, with the previous same-season term's
  summary as the grey line.
- **Middle row** (17, plus 10 for Watching):
  - Watching section (ticket 10). Until ticket 10 lands, the slot is not rendered.
  - Slots so far (`slotRecap`; `—` for null first-5-min). The open slot's row is
    highlighted and its Rest reads `{n} so far`.
  - Section changes (`recentEvents`): heading per §3 "Day window". Grouped by time; for
    a batch, top 5 then `+N more`. Below it: `{seats} seats reopened in {sections} full
    sections` and the day.
- **Departments** (17): tiles with sorts `A–Z`, `Fill`, `Since {slot start}`, from
  `departments`.
- **States**:
  - `before`: the KPIs show totals, the graph shows capacity only, Slots so far and
    Section changes show `Nothing yet. Priority registration opens {Tue 22 Dec, 09:00}.`
  - `ended`: KPIs `at end`, graph to the end, no OPEN NOW band. The middle row shows the
    full Slots recap. Section changes is hidden.
- **404** (09): if `workers/site/wrangler.jsonc` has no `not_found_handling`, add
  `"404-page"` and generate a `404.html` in the new shell (`Page not found.`, with links
  to Overview and Courses). Allow it in `validate_public_output`. The wrangler change
  ships with ticket 13's Worker deploy.
- **Phone**: as design.md §4. KPIs in 2 columns, then Watching rows, then dept tiles.

### 7.4 Watching (tickets 14 and 10)

This is a section on Overview only (**Owner**). Ticket 14 owns
`model/watchStore.mjs` (`list`, `add`, `remove`, `has`, `subscribe`) with the web
backend. Ticket 10 adds the Mini App backend and the section.

- **Web backend**: localStorage `courseBookmarks` (same key, so existing users keep
  their watches). It is a list of codes with no semester, so the list is filtered to
  codes present in the current semester's summary.
- **Mini App backend**: `miniappApi.mjs` (`GET/POST /miniapp/watches`,
  `DELETE /miniapp/watches/{id}`). Bot watches belong to the bot's active semester and
  may be section-level (`miniappApi.mjs:45-63`).
  - On another semester's Overview, the section reads `Your Telegram watches are for
    {semester}.` with a link.
  - Section-level watches appear as their course row with the watched section codes
    listed.
  - `×` removes every watch for that course. Its label is
    `Stop watching {code} ({n} watches)` when there is more than one.
- **Session**: today `miniapp.ts:94` starts only when the launch hash is present, and
  that hash is lost after the first navigation between real pages. At launch, store the
  Mini App session in `sessionStorage` (`seatwatch.miniapp`). Every page resumes from
  it. Never log `initData`.
- **Caption**: on the web, `Saved in this browser`; in the Mini App,
  `Alerts go to Telegram`. The mock's caption is true only for bot watches.
- **Rows**: from the summary and course index. Each row has an `×` remove control.
- **Web only**: `Copy for bot` (`Copy {n} for bot`) copies `buildTelegramImportText`
  and announces `Copied`.
- **Empty**: `You're not watching any courses. Use Watch on a course to follow it here.`
  with a link to Courses.
- **Mini App chrome**:
  - `data-theme` follows `Telegram.WebApp.colorScheme`, updated on `themeChanged`.
  - `setHeaderColor` and `setBackgroundColor` are set to `--paper`.
  - The BackButton is shown on Course and Courses pages and calls `history.back()`.

## 8. Previews and icons (ticket 11)

- **Worker card** (`workers/site/src/card.ts` inline CSS): restyled to the light tokens,
  with system fallbacks (Arial Narrow or Arial for the code, Georgia for the title), the
  status tag style and the seat strip. It must stop reading `milestone.color`
  (`card.ts:159`) so ticket 12 can drop it. The same goes for
  `frontend/previews/root.svg` and the regenerated `root.png`.
- **Favicon**: stays an inline `data:` SVG in `base.html.jinja:11`. A root file would
  fail `validate_public_output`. It is an ink square with a white `S`, with a
  `prefers-color-scheme` dark variant inside the SVG.
- **theme-color** (`base.html.jinja:12`, today a single `#ffd700`): two metas, `#ffffff`
  with `(prefers-color-scheme: light)` and `#161615` with dark. Ticket 01 does this as
  part of the shell.
- Deploying the Worker is part of ticket 13 only.

## 9. Decisions

| # | Question | Choice |
| --- | --- | --- |
| 1 | Which design page? | "One visual language" only. **Owner, 2026-12-04** |
| 2 | Scope and staging | Staged: A = visual language + Courses + Course; B = Overview; C = Watching. **Owner, 2026-12-04** |
| 3 | Go-live | Everything before 22 Dec 2026. **Owner, 2026-12-04**. One cutover, no partial deploys (section 10). |
| 4 | Dark mode | Light and dark follow the system; the Mini App follows Telegram's colorScheme; no toggle. **Owner, 2026-12-04** |
| 5 | Professors page | Not built. **Owner, 2026-12-04** ("no need for profs page"). Nav is Overview and Courses. The per-course Professors table stays. |
| 6 | Features to keep | Copy for bot, older semesters, course event history: kept. Elective filter: removed. **Owner, 2026-12-04** |
| 7 | Your slot | The visitor picks a year group once; it is saved in localStorage. **Owner, 2026-12-04** |
| 8 | Watching | A section on Overview only; web = localStorage, Mini App = bot watches. **Owner, 2026-12-04** |
| 9 | Chart engine, zoom, sliding readout | *Assumed*; it stands unless the owner overturns it. Hand-drawn SVG; Chart.js and its two plugins are removed. The owner was unsure about losing zoom, and asked whether the old sliding readout is redundant with the new tables. Zoom existed mainly to read the first minutes of a slot, and the new axis already stretches them (the first 5 min take 20% of each column, about 5 px a minute on desktop). The heatmap and answer panel give per-slot answers. So zoom, pan and pinning are dropped. What the tables don't give is the exact value at an arbitrary moment and the previous term at the same point, so a light scrub readout stays (section 6). If zoom turns out to be missed, a "focus one slot" view can be added later without data changes. |
| 10 | Page model | *Assumed*. Real pages (MPA) with one Vite entry each. Cross-document view transitions only as an enhancement. Hash routes and the modal are removed, with no redirects (AGENTS.md: no compatibility layers). |
| 11 | Fonts | *Assumed*. Self-hosted from @fontsource (the CSP allows only `'self'`). |
| 12 | Where event classification runs | *Assumed*. Once, in Python, into a new `changes` list. The raw `events` list stays for its current readers. |
| 13 | Mock wording conflicts (design.md §6 items 13–19) | *Assumed*. The Events board wins; section 3 number formats; zero gain is blank. |
| 14 | Margins and scale | *Assumed*, following the owner's request. The normalized scale in section 4 overrides mock values. The content cap is 1200 with `clamp(16px, 4vw, 64px)` side padding. |
| 15 | Header search | *Assumed*. A GET form to the Courses page filter; an exact course code jumps to the course. No dropdown. |
| 16 | Course numbers with several section types | *Assumed*. The course graph, Left and gain use the limiting type, with a `.seg` to switch the graph. Semester and department totals sum all sections, as the design does. |
| 17 | Removed status filters (Full/Near/Open/Starred), sort select | *Assumed*. Removed. `With seats`, sortable columns and Watching cover them. |
| 18 | Course-index blob instead of fetching all departments | *Assumed*. One extra blob per semester (~1.1–1.4 MB otherwise). |
| 19 | Previous terms compared | *Assumed*. The same-season previous term only, as today; older terms are reachable through the term menu as their own `ended` sites. |
| 20 | Build-time "now" | *Assumed*. Python uses `asOf` (the latest snapshot), never the wall clock, so blobs stay content-addressed. The browser clock drives only the strip, countdowns and the stale line. |
| 21 | Slot strip and P3 | *Assumed*. The strip shows every slot, P3 included, because P3 is open for a month. This departs from the mock's 8 cells. |

## 10. Build order

Today is Fri 4 Dec 2026. Spring 2027 P1 Y4+ opens **Tue 22 Dec 09:00**. Site
generation runs while a semester is within 7 days of its milestones
(`website_service.is_any_semester_active`), so from about 15 Dec production
regenerates the site on its own. AGENTS.md says to deploy only well outside milestone
windows, so the cutover is no later than Fri 18 Dec, before the run-up weekend.

| Milestone | Tickets | Target | Leaves |
| --- | --- | --- | --- |
| A | 01 ∥ 02 ∥ 05 ∥ 15; 01 → 14; 02 → 03 → 04; (14, 03, 15) → 06 → 16 → 07, with 16 also needing 05; (14, 04) → 08, side by side with 06/16/07 (hot files merged one at a time); 01 → 11 any time | Thu 10 Dec | New tokens, header, strip; Course and Courses pages working locally on the new read model; previews restyled |
| B | (14, 02, 05) → 09 → 17, with 17 also needing 03 and 15 | Mon 14 Dec | Overview replaces the semester page |
| C | (04, 06, 08, 17) → 10; (07, 08, 10, 11, 16, 17) → 12 | Wed 16 Dec | Watching and Mini App; old code removed, docs updated; `make check` and `make test-browser` green |
| Cutover | 12 → 13 | Thu 17 Dec (fallback Fri 18 Dec, 12:00) | Live site |

**Freeze**: from Sat 19 Dec 2026 to Sat 23 Jan 2027 (Close is Fri 22 Jan 17:30), no
production deploys of this work.

**Safe stopping points**: none is partial in production. The old site keeps running
until ticket 13. If milestone C is not green by the end of Wed 16 Dec, skip the cutover
and resume after 23 Jan 2027. Nothing has to be rolled back, because nothing was
deployed. Inside the build, every ticket leaves `make check` green, so work can pause
after any ticket.

Locally, between tickets 06 and 09 the old semester page and its modal still exist next
to the new Course pages. That is accepted. Their smoke tests are replaced in 06 and 09.

Spring 2027 is published once it has snapshots (`catalog.py`), and that depends on when
the scheduler starts polling it. At cutover the latest published semester may be Fall
2026 (`ended`) or Spring 2027 (`before`). Both must work.

## 11. Out of scope

- Professors page and per-professor pages (Decision 5).
- One merged watch list across the web and Telegram. The static site has no identity.
- Comparing more than one previous term, or publishing terms not in `settings.toml`.
- A manual theme toggle.
- Zoom, pan and a pinned readout on graphs (Decision 9).
- The elective filter.
- Expandable table rows (`+N more` links to All changes instead).
- The mock's `cat` field.
- Any change to the Telegram channel reports or bot text.
- The customizable `<select>` (`appearance: base-select`). Native selects are styled
  only through their border and font.

## 12. Acceptance criteria

1. **Design match.** For each page, a Playwright test on the fixture site asserts the
   design's block order, `.h2` headings and captions, table column headers, and the
   copy strings listed in design.md §3 and §4, with the spec's resolutions applied:
   - Overview vs SysHome and SysPhoneHome.
   - Course vs SysCourse and SysPhoneCourse.
   - Courses vs SysCourses.

   Visual match is a human sign-off. Each page ticket runs `make design-shots PAGE=<page>`
   (ticket 01) and attaches the side-by-side images it writes (fixture page next to the
   artboard PNG, 1280 and 390, light and dark, in each term state the page supports) to
   its Comments. Spacing follows section 4, not the mock.
2. `npm --prefix frontend run lint` (which `make check` runs) runs `eslint .` and
   `lint:css-scale`. `lint:css-scale` (ticket 01) finds no raw length (`px`, `rem` or
   `em`) in `margin*`, `padding*`, `gap`, `row-gap`, `column-gap`, `inset*`, `top`,
   `left`, `right` or `bottom` in `frontend/src/ui/`, except in `tokens.css` and the two
   exemptions in section 4.2.
3. `node --test frontend/test/tokens.test.mjs` passes. It reads the token values from
   `frontend/src/ui/tokens.css` and checks exactly the pairs listed in section 4.4.
4. Margins (Playwright), on every page:
   - At 1280 wide, the main content's left edge is ≥ 48 px.
   - At 1440 wide, the content is ≤ 1200 px wide and centered (left edge ≥ 112 px).
   - At 390 wide, the left edge is 16 px.
   - At 320, 390, 768, 1280 and 1920, `document.documentElement.scrollWidth ===
     clientWidth`.
5. Dark mode (Playwright `colorScheme: 'dark'`): computed `--paper` is `#161615` and body
   text is `--ink`. In the Mini App fixture with `colorScheme: 'dark'` under a light
   system, `html[data-theme="dark"]` is set and stays set after navigating to a Course
   page.
6. Fonts: the built `frontend/public/assets` contains Plex Sans, Plex Sans Condensed and
   EB Garamond woff2 files. On non-Mini-App pages, no request leaves the origin
   (Playwright request log). The CSP header is unchanged.
7. Read model: `uv run pytest tests/test_static_manifest.py
   tests/test_website_aggregates.py tests/test_website_events.py
   tests/test_website_course_index.py tests/test_website_checksums.py` pass. On fixture
   snapshots they cover:
   - Totals equal the sum of live sections.
   - `fullSectionsAt` and `totalsAt` at each slot.
   - `takenFirst5m` is 0 when no snapshot changed in the first 5 min, and null for a
     slot after `asOf`.
   - Slot `round` and `group` for a Summer 2026-shaped config, with `Y3+` in
     P2 and `_Cap+` omitted from website milestones. A config with no deadlines
     sets term end to the last slot + 7 days.
   - Every change kind in section 5.2, including `moved` vs `replaced` vs `typeChanged`
     and spelling-only instructor changes dropped.
   - The raw `events` list is unchanged.
   - `recentEvents` is capped at 150.
   - The semester hash changes when a schema version changes.
   - The validators reject a summary, department blob or manifest with the old version.
8. `node --test frontend/test/eventText.test.mjs` reproduces every row of the
   design.md §5.1 catalogue for the section-row, watch-row, graph and Overview columns,
   with the Decision 13 resolutions. Negative values use U+2212, and no output contains
   `+-`.
9. `node --test frontend/test/graphScale.test.mjs`:
   - The slot start maps to the column's left edge, +5 min to 0.2 and +30 min to 0.5.
   - The last slot's 0.5–1.0 segment spans to term end.
   - Markers 7 px apart merge and markers 9 px apart do not.
   - The previous-term line is rescaled to the current capacity, and aligned by round
     and group when the slot counts differ.
   - The readout text for a fixture point matches.
10. `node --test frontend/test/slots.test.mjs`: term state, open slot (browser vs
    build), slot gain header, day window (including a quiet P3 day), Your slot for each
    year against Spring 2027 and Summer 2026 groups, and the phone 4-slot window in
    `before`, `live` and `ended`.
11. Browser smoke on the fixture site (`make test-browser`, with the clock fixed by
    Playwright `page.clock` per state):
    - Overview, Courses and Course render with no console errors in each term state
      (fixtures for `before`, `live` and `ended`).
    - The header search for an exact code lands on the course page, and an unknown code
      lands on the Courses empty state.
    - The Courses filter, Level and With seats change the count and the URL.
    - Sorting sets `aria-sort` and announces the sort in `#status`.
    - Watch on Courses adds a row to Overview Watching, and `×` removes it.
    - Copy for bot writes `/import\n{semester}\n…` to the clipboard and announces
      `Copied`.
    - The term switch on a Course page changes the KPIs to the `at end` set.
    - The heatmap column picker changes the answer panel.
    - Picking a year persists across reload.
    - The graph scrub readout appears on hover and with ←/→ when the graph has focus.
12. Keyboard and accessibility. `@axe-core/playwright` is not installed and is not
    added; these assertions are the test:
    - Tabbing through each page reaches every control, and each shows the 2px `--up`
      outline.
    - Every sortable header button has `aria-sort` on its `th`.
    - Every toggle has `aria-pressed`.
    - Graphs have `role="img"` and an `aria-label`.
    - Each page has exactly one `h1`.
    - With `prefers-reduced-motion: reduce`, every computed `transition-duration` is
      `0s`.
13. Performance: on the fixture Overview, layout shift measured with a `layout-shift`
    PerformanceObserver over load and data render is ≤ 0.05.
14. Removal (ticket 12): `rg -n 'chart\.js|chartjs-plugin|modalOverlay|electiveFilter|hashchange' frontend/src frontend/package.json`
    finds nothing. `frontend/src/style.css`, `grid.ts`, `modal.ts`, `chart.ts`,
    `chartJsCore.ts`, `chartMapping.mjs` and `electiveFilters.mjs`, with their tests,
    are gone.
15. Previews: `npm --prefix workers/site test` passes with updated card snapshots, and
    `make worker-check` passes.
16. `docs/architecture.md` describes summary v2, the department blob v2 `changes`, the
    course index, the measured sizes and the new targets. Grepping it for "retired
    entities" finds nothing.
17. With local data: `make site-generate` succeeds, then `make site-sizes` (ticket 02)
    exits 0: every published semester's summary, largest department blob and course
    index meet section 5.4. Paste its table into ticket 02's, 03's, 04's and 12's
    Comments.
18. Every ticket that writes HTML, CSS or client JS (01, 05–12, 14–17) has a Comments
    entry listing the Modern Web Guidance guides retrieved, the result of the Step 3
    cross-check, and any guidance not followed, with the reason. The reviewer checks the
    diff against those guides.

## 13. Verification

- Focused: `uv run pytest tests/test_x.py -k name`; `node --test frontend/test/x.test.mjs`;
  `npm --prefix workers/site test`.
- Per ticket: `make check-fast`. For frontend or cross-cutting tickets: `make check`
  (Ruff, ty, pytest, frontend lint, typecheck, unit, build).
- UI tickets: `make test-browser` (Chromium). It fails today, because
  `scripts/seed_smoke_data.py:30-63` has no Spring 2027 timestamps; ticket 01 fixes the
  smoke fixtures and fixes the clock with Playwright `page.clock`.
- Ticket 11: `make worker-check` (wrangler dry-run).
- Page tickets: `make design-shots PAGE=<overview|courses|course>` for the sign-off
  images.
- Read-model tickets, with local `data/`: `make site-generate && make site-sizes`.
- With local `data/`: `make site-generate`, then inspect `frontend/public` with
  `npx vite preview` or the repo's preview command.
- Cloud sessions have no `data/` and no `.env`; fixtures only. Without a default uv cache,
  use `UV_CACHE_DIR=/private/tmp/uv-cache`.

## 14. Round 3 (owner review of ticket 20, 2026-12-08, and owner requests, 2026-12-09)

Sources: `.scratch/website-redesign/round3-handover.md` (items 1–22, Q1–Q8; shots in
`.scratch/website-redesign/run/shots/owner-review-3/`), the owner's 2026-12-09 list
(quoted in Comments) and `evidence/round3.md`. Checked at jj change `vsuxytom` (git
`4f5ac731`). The estimator spec (`docs/plans/registration-estimator-spec/`) is read from
the owner's jj change `kvpqnylv`; none of it is built yet.

### 14.1 What round 3 delivers

| Item | Source | Ticket |
| --- | --- | --- |
| Hidden `_` milestones leak on old terms | handover 21 | 22 |
| Drop/Close columns and Drop row (old 21); remove "reopened" and "first 5 min"; per-slot sparkline data | handover 20, 22, Q5; owner 2, 8 | 23 |
| One table component; header-only sorting; type-then-number order; Departments table | handover 7, 8, 10, 11, Q6, Q8 | 24 |
| Duration format; light/dark switch; Professors "Full by" without "new" | handover 13, 14; owner 3 | 26 |
| One-term heatmap, column pick, change-kind filter, sparkline ticks | handover 9, 12, 15–19, Q3, Q4, Q7 | 27 |
| Priority lists: download, parse, refresh during registration | owner 4, 11 | 28 |
| Profile (year + major), your slot per course, overrides | owner 4, 5, 6; handover 5 | 29 |
| Forecast verdicts, prominent ("Can I register?") | owner 5, 7 | 30 (replaces estimator 04) |
| Handbook category tables: engine, 2026 and 2025 | owner 9 | 31 |
| Handbook category tables, 2021–2024 | owner 9 | 33 |
| Tag filter and course tags | owner 9 | 32 |
| Alignment, contrast, separators, consistency of all new UI | handover 1–4, 6; owner 1, "visually consistent" | 25 (last) |

Handover Q1 (land 20) is done. "Sorting works weird" (handover 12) is the two-term
heatmap; ticket 27 removes the cause.

### 14.2 Screens for the new features

Everything reuses existing components and tokens (owner: "I don't want them to feel tacked
on"). Ticket 25 checks it.

- **Strip**: at its right end, the profile button (`Set your year and major` /
  `Y3 · Computer Science`) in the strip's own type, replacing the native select. Your
  slots are highlighted as the open slot is today, but outlined rather than filled.
- **Profile dialog** (`<dialog>`, same card style as the term menu): Year `.seg`
  `Y1 Y2 Y3 Y4 Y5+`, Major `<select>` grouped by school (each with `Undeclared`), `Save`
  and `Clear`. One line under it: `Used for your slot per course and the handbook tags.
  Saved in this browser.`
- **Course page**, after the title row: one band, as wide as the KPI row.
  - Left, **Can I register?**: **one** prominent verdict label in the panel header (`Can I
    register?` when no forecast; otherwise the single verdict tag at KPI scale: `Likely open`,
    `Risky`, `Likely full`, `Permission only`, `Not open to you`, or `Your slot has opened` —
    no duplicate heading + tag, estimator Decision 24), then the KPI-size line
    `P2 Y3 · Wed 23 Dec, 11:00` and a muted `in 1 d 3 h`; two-state `fills by` phrasing
    (`often full by the time your slot opens` when `fillsBy <= your_slot` vs `usually still open
    at your slot, fills later`, or `usually has seats` — disambiguating `risky` and Round 1
    bottlenecks without percentages); on multi-section courses whose forecasted non-full
    limiting-type sections disagree, a compact spread line counting sections at the **best**
    verdict (`3 of 8 sections risky at P2 Y3`); up to three reasons (30, including `No earlier
    priority group before your slot` when ahead == 0 and `!tiersChanged`; suppress `demand` when
    `tiersChanged` is true); `Why P2: 2nd priority — 3 year UG SCAI Computer Science`; `Not right?
    Set your round` opening a `.seg` `P1 P2 P3 Permission Not open` with `Reset` (`set by you`
    when overridden); a footer line `Priorities as of 6 Dec, 20:04 · Forecast from 16 Dec` (plus
    a muted note when the site build's `tiersChanged` flag is true), and `<details>` "Who
    registers when" (the four tiers as written) and "How the forecast works" (updated estimator
    §4 copy).
  - When your year and major are in no tier: heading `Not open to you`, the tiers listed
    open. A course missing from the list: `Not in the priority list`.
  - The Your slot KPI is removed (the panel replaces it). The panel spans the KPI row's
    width; phone: full width.
- **Courses page**: `Your slot` column after Left (`P2`, `perm`, `no` not open to you, `P1*` overridden; with a
  forecast the best verdict tag under it), filters `My slot` and `Likely open at my slot`
  next to Level, and `Counts as` (32).
- **Watching**: each row adds its slot label and, with a forecast, the verdict tag.

### 14.3 Rules for round 3

- Hot files as §2, plus `frontend/src/components/table.ts`,
  `frontend/src/model/eventText.mjs`, `frontend/src/pages/course.ts` (23, 24, 26, 27, 29,
  30, 32), `frontend/src/pages/courses.ts`, `src/seatwatch/main.py` (28, 31, estimator 01),
  `pyproject.toml`/`uv.lock`, `settings.toml`. 26 and 27 both edit `course.ts`: merge one
  at a time.
- Reserved: `SUMMARY_SCHEMA_VERSION = 3`, `COURSE_INDEX_SCHEMA_VERSION = 2`,
  `DEPARTMENT_SCHEMA_VERSION = 4` (23). `MANIFEST_VERSION = 3` covers all estimator and
  round-3 blobs together (`forecast`, `forecastLive`, `priorities`, and `tags` are all optional
  per-semester references under v3): whichever of estimator 03 or redesign 29 lands first bumps
  2 → 3 and reserves all four keys, and the second stays on 3. No reader accepts version 2.
- Shared vector files keep Python and JS in step: `tests/fixtures/priorities/round_cases.json`
  (28 writes, 29 reads) and the estimator's `verdict_cases.json` (30 extends; its expected rounds are regenerated from `rules.py`, Decision 34).
- §2's Modern Web Guidance rule applies to 24–27, 29, 30, 32 and 25 (dialog, toolbar,
  sortable-table, dark-mode, color guides at least).
- `src/seatwatch/data/instructor_normalization.py` stays untouched.

### 14.4 Build order

Today is Wed 9 Dec. The owner chose everything before the cutover (Decision 26).

| Milestone | Tickets | Target | Leaves |
| --- | --- | --- | --- |
| R3-A | 28 (resolved `d0bdd4b0`); 22 ∥ 23 ∥ 31 (starts now; `31 → 33`, prioritizing 2022/2023/2024 before 2021); 23 → 24 | Fri 11 Dec | Bugs fixed, new read model, tables standard; priorities parse and refresh locally; handbook extraction (tags + study plans) under way |
| R3-B | (23, 24) → 26 ∥ 27 | Mon 14 Dec | Durations, theme switch, filters, one-term heatmap |
| R3-C | (28, 24, 27) → 29 → 30 (also needs estimator 03); (31, 29) → 32; estimator 06 after (30, 05); owner reviews 31 by Tue 15 Dec and 33 by Wed 16 Dec | Wed 16 Dec | Profile, your slot, verdicts, Mini App verdicts, tags |
| R3-D | 25, then ticket 13 (coordinated with estimator 07) | Thu 17 Dec (fallback Fri 18 Dec 12:00) | Audit, design-shots sign-off, cutover |

The estimator spec runs beside it: 01 and 02 are resolved; 10 (v8) and 03 run in parallel with
R3-A/R3-B (03 must land by Tue 15 Dec for 30, and 10 before 09 and the final Wed 16 Dec build).
Whichever of estimator 03 or redesign 29 bumps `MANIFEST_VERSION` first reserves optional
`forecast`, `forecastLive`, `priorities`, and `tags` per-semester keys so 09 and 32 need no extra
manifest-version bump. 26 and 27 both touch `eventText.mjs` and the smoke tests: merge one at a time.

**If days slip, drop in this order**: 33 (older handbook years; tags then cover Y1–Y2
only), then 32 (tags; the tables stay for later), then
30 (the panel works without verdicts), then 27's change filter. 22, 23, 28 and 29 are the
core. 25 always runs, on whatever landed. Production ticket 13 also copies
`data/priorities/` (owner); the scheduler runs 28's refresh
([staggering spec](../stagger-runtime-work.md)), not a timer.

### 14.5 Decisions (round 3)

| # | Question | Choice |
| --- | --- | --- |
| 22 | Land ticket 20 as is | **Owner, 2026-12-08**. Landed in `vsuxytom`. |
| 23 | Strip separators | *Assumed* (handover Q2): one heavy rule before P3; P3, Drop, Close one group. |
| 24 | Heatmap column pick | *Assumed* (Q3): selects the column for highlight and answer panel only; never changes the profile. |
| 25 | Heatmap terms | *Assumed* (Q7): one term at a time with a term `.seg`; no row pairing (section codes are reused labels: 51% same professor, 32% same capacity). |
| 26 | Round 3 timing | **Owner, 2026-12-09**: everything, including handbook tags, before the 17 Dec cutover. Drop order in §14.4 if days slip. |
| 27 | "Reopened" | **Owner, 2026-12-09**: removed from the website entirely. `reopenedByCap` becomes `capRaised`. Telegram unchanged. |
| 28 | Change filter | *Assumed* (Q4): one site-wide filter in localStorage, "professor assigned" off by default. |
| 29 | Theme | *Assumed* (handover 14), reverses Decision 4: System / Light / Dark switch; Mini App follows Telegram. |
| 30 | First 5 min | *Assumed* from the owner's "useless kinda": removed, not replaced. |
| 31 | Sparklines | *Assumed* (Q5): one point per slot everywhere, live point updates; no day-window sparklines. |
| 32 | Where priorities refresh | **Owner, 2026-12-09**: on the VM, in its own oneshot unit (`MemoryMax=500M`), hourly; pdfplumber becomes a main dependency imported only there. Changes the estimator spec's "pdfplumber only in `forecast`" rule. **Owner, 2026-12-11**: the scheduler runs it instead of its own unit ([staggering spec](../stagger-runtime-work.md)). |
| 33 | One rule parser | *Assumed*. `seatwatch.priorities.rules` is the only parser of priority items; the estimator's 01 uses it for pools and features. |
| 34 | Rounds from tiers | *Assumed*, as estimator Decision 6 and §3.1: **Owner, 2026-12-09** for the core: tier n = round n, and a student in no tier can't register the course (`Not open to you`). The 4th column folds into tier 3, since there is never a 4th round (**Owner, 2026-12-09**). *Assumed*: permission with no match = `Permission only`; a course missing from the PDF = `unknown`. Majors: aliases, then equal, then containment ≥ 6 characters. Year 5+ is its own profile choice; a `4 year` rule matches 4 and 5+, a `5 year (pending graduation)` rule only 5+; both use `Y4+` slots. Undeclared needs a school. School comes from the PDF's year forms, not the census. |
| 35 | Forecast on the site | *Assumed*. Ticket 30 replaces estimator 04; the slot comes from 29 (profile, list, override), the verdict rules stay the estimator's. Owner asked for it to be prominent: the course page's first block. |
| 36 | Handbook tags & study plans | **Owner, 2026-12-09 / 2026-12-10**: all handbooks for current students (entry years 2021–2026); agent extraction (OCR for 2023–2026) plus owner review, committed tables, rules resolved at build. General/open electives are not tags. In the same pass, tickets 31 & 33 may also extract recommended 4-year study plans (`src/seatwatch/handbooks/plans/<year>.csv`, `load_study_plans()`) for post-Spring-2027 estimator testing (**off v8's critical path**, estimator Decision 23). |
| 37 | Entry year & academic year | **Owner, 2026-12-10**: academic year runs `Fall X -> Spring X+1 -> Summer X+1` (`acad_year_start = year if season == "Fall" else year - 1`). *Assumed*: handbook year = `acad_year_start - (year of study - 1)`; Y5+ = 2022 (for AY 2026–2027). NUFYP students count from their UG entry. |
| 39 | Requisites | **Owner, 2026-12-09**: not shown. The registrar's AND/OR text has no grouping (20 of 283 courses mix both), so showing it would mislead. Parsed only for the estimator's features. |
| 38 | Profile storage | *Assumed*: one localStorage profile `seatwatch.profile` replaces `seatwatch.slot` (no migration). Bot and Mini App profiles stay with estimator 05/06. |

### 14.6 Acceptance criteria (round 3)

R1. `rg -n "reopen|takenFirst5m|first 5 min" src/seatwatch/website frontend/src` prints
    nothing (23).
R2. With `output/estimator/prio/sp27.pdf`, `seatwatch priorities parse` reports 430
    courses and the counts in ticket 28, and every course gets a round for the profile
    Y3 / Computer Science (28).
R3. The round vectors pass in `pytest` and `node --test`; the estimator's verdict vectors
    pass with slots from `priority.mjs` (28, 29, 30).
R4. On the fixture site before P1, the Course page's first block after the title answers
    "Can I register?" with slot, time and verdict, or `Not open to you`; overrides persist; with no
    priorities or forecast blob the related UI is absent (29, 30).
R5. Courses filters `My slot` (`slot=`), `Likely open at my slot` (`likely=1`) and
    `Counts as` (`tag=`) filter the table and survive a reload through the URL (29, 30, 32).
R6. Handbook category tables (`2021.csv`–`2026.csv`) exist with source pages (plus any
    optional `plans/*.csv` study plans captured in the same pass), their tests pass, and the owner
    has signed off each year in tickets 31 and 33's Comments.
R7. Title-row and badge geometry within 1 px of the title's x-height middle, at 390 and
    1440 px in both themes; on-highlight contrast ≥ 4.5:1 text, ≥ 3:1 bar (25).
R8. No segmented sort controls remain; every listed table uses the shared component (24).
R9. `make check`, `make test-browser`, `make worker-check`, and with local data
    `make site-generate && make site-sizes` all pass on the final tip.


## Comments

- 2026-12-04: Spec written from design version `1796400687-fb0a`. Owner decisions
  recorded (Decisions 1–8). The Professors page was dropped by the owner. The
  healthy-margins request became section 4.1. The owner's question about zoom and the
  sliding readout is answered by Decision 9, which is *Assumed* and awaits confirmation.
  The folder is `docs/plans/website-redesign-spec/` because the write-spec hook only
  allows `*spec*` folders.
- 2026-12-04: Applied the spec review. Fixes: smoke fixtures with a fixed clock (01);
  multi-entry Vite assets (01); schema versions in the semester hash (02); the raw
  `events` list kept beside the new `changes` (03); generic slot model, open slot and
  term end (section 3); explicit contrast pairs; graph geometry in px and fractions
  (section 6); the Mini App session kept in sessionStorage (10); favicon stays inline,
  and `card.ts` stops reading `milestone.color` before 12 drops it (11); cutover with
  `seatwatch deploy --force` (13); corrected claims about polling and the history
  window; states for new and removed courses, a 404 page and the row expander; tighter
  acceptance criteria 1–3, 6, 12 and 14. Oversized tickets were split: 01 → 01 + 14
  (components, slot strip, `slots.mjs`, the web `watchStore`), 03 → 03 + 15
  (`eventText.mjs`), 06 → 06 + 16 (graph wiring and All changes), 09 → 09 + 17 (Slots so
  far, Section changes, departments). Decision 9 stays *Assumed*.
- 2026-12-04: Owner asked for two helper scripts. `make design-shots` (ticket 01) renders
  fixture pages next to the artboard PNGs for the Acceptance 1 sign-off.
  `make site-sizes` (ticket 02) checks generated blob sizes against section 5.4 and turns
  Acceptance 17 into a command. `Makefile` joins the hot files.
- 2026-12-06: `docs/plans/registration-estimator-spec/` builds on this spec (course page,
  courses page, Mini App, cutover) and takes `MANIFEST_VERSION = 3`. Its site tickets wait
  for tickets 04, 06, 07, 08, 10 and 14 here. Its production steps run inside ticket 13.
- 2026-12-08: Tickets 01–12 and 14–17 built and resolved. The final cross-ticket review fixed eight
  findings in 85291f82 and 2489065c: Watching sparklines drew hairlines at NaN; older terms kept
  a stale term menu; preview cards showed `_Cap+`; the 404 page crashed with no published term;
  section-type short labels differed by page; dead modules and adapter fields were left; the
  stale line appeared only on Overview; department tiles had no slot hairlines. Known issues
  left open:
  - The design-shots sign-off for Acceptance 1 is not attached for any page. It needs the
    owner's visual check.
  - Acceptance 12 is partly met: a full Tab traversal and the reduced-motion check run only on
    Course.
  - Ended or archived terms: department sparks are still day-window shaped, not one point per
    slot (§6).
  - Past slots in the slot strip are not greyed as in the design.
  - The Courses page hides the header search.
  - The department heading says "since 08:00" in the before and ended states.
  - The ended state still shows Pick your slot and the year picker.
  - Watching borrows `id=courses-table` and `page--courses` for Courses CSS.
  - The Mini App list order differs from the web order.
  - The BackButton shows when the Mini App opens straight on a Course page.
  - `_patch_asset_hashes_in_html` skips unknown `page--` classes without a warning.
  - The summary wire format changed without a hash bump, so regenerate the site output from
    scratch before the first deploy (13).
  - Decision 9 (no zoom) is still *Assumed*.
- 2026-12-08: Owner review of the built site. New tickets 18 (read model), 19 (visual
  polish), 20 (behaviour) carry it. Decisions: the visitor's slot moves to one control in
  the slot strip (later filled from course priorities, overridable); reopen churn is
  netted per section per slot; change times are `+N min` in a slot's first hour, else
  day and clock time; the department caption follows the term state and the section is
  hidden before registration. Decision 9 (no zoom) stays: on desktop the scrub readout,
  on phone the same readout by touch-drag. Kept: no header search on the Courses page.
  Ticket 13 must regenerate site output from scratch before the first deploy.
- 2026-12-09: Round 3 added (§14, tickets 22–32) from the round-3 handover and the owner's
  list: "1. again uncentered text 2. first 5 min statistic is useless kinda 3. full by new
  is confusing 4. … a person selects their academic year and major, and the website displays
  all the correct priorities for them 5. combined with the estimator, this will answer 'can I
  register it?' 6. it should be overridable per course 7. good estimator integration. it
  should be prominent 8. reopened seats are very confusing … maybe get rid of them 9. … tags
  … from handbooks … filter by this 10. list pre-reqs coreqs antireqs just for information
  11. course priorities can change during the registration. handbooks cannot", plus "it
  should also be all visually consistent". Owner answers: everything before the cutover;
  remove "reopened"; agent extraction plus review for all handbooks (year of enrollment picks
  the handbook); refresh priorities on the VM in its own unit. Ticket 21 merged into 23.
  Decision 4 (no theme toggle) is reversed by 29; Decision 6's elective filter stays removed,
  replaced by handbook data (32). §11's "manual theme toggle" line no longer applies.
  The estimator spec needs matching edits in the owner's change: its 04 is replaced by 30,
  its 01 uses 28's parser, its 03 takes `MANIFEST_VERSION = 4`, and pdfplumber leaves the
  `forecast` group.
- 2026-12-09: spec review applied. Fixes: manifest version order (estimator 03 keeps 3, 29
  takes 4); round rules adopt the estimator's major and year matching (Decision 34); 23 keeps
  the fill producer and merges `reopenedByCap` into the existing `capRaised`; sparkline
  points defined, including before P1; 31 split into 31 (engine, 2026, 2025) and 33
  (2021–2024), blocked on 28, with its own WCS→ASC table; the course-level verdict in 30;
  27 tests against today's `seatwatch.slot`; 28's units live in `scripts/setup_vps.sh` and
  `priorities_url` needs `config.py`; hot files widened; 22 covers the scheduler path,
  `preview.py` and the `Cap+` tests; URL params for the new filters; profile button states.
- 2026-12-09: owner answers on the assumed decisions: a student in no tier can't register
  (Decision 34, `Not open to you`, replacing "no match = P3"); requisites dropped from the
  site (Decision 39; owner item 10 withdrawn); overrides, Y5+, Undeclared, major matching
  and first-5-min removal confirmed. Tickets 28, 29, 30, 25 updated. Estimator spec edited
  in the owner's change `kvpqnylv` to match (its 04 replaced by 30, 01 uses 28's parser,
  manifest order, pdfplumber dependency, not-listed rule).
- 2026-12-10: unified handbook study-plan extraction (`src/seatwatch/handbooks/plans/2021..2026.csv`,
  `load_study_plans()`) into tickets 31 and 33 alongside category tags so estimator v8 (ticket 10)
  and site tags share one extraction pass; recorded owner's academic-year rule
  (`Fall X -> Spring X+1 -> Summer X+1`) in Decision 37 and fixed stale Decision 8 threshold
  (`p_full` 0.7 -> 0.8 at round-2/3 slot) in ticket 30.
- 2026-12-10 (Claude review fixes): took handbook study plans off v8's critical path (optional
  post-Spring-2027 data in 31/33), unified `MANIFEST_VERSION = 3` across 03/09/29/32, simplified
  §14.2 / ticket 30 to one verdict label, two-state `fills by` phrasing, best-verdict spread count,
  and Python-computed `tiersChanged` flag (with `demand` suppression).
