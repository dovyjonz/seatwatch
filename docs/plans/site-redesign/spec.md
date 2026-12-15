# Site redesign: spec

Status: phase A done (checkpoint 3 approved 14 Dec; gate G evidence in `evidence/`). Phase B
(migration) in progress, not split: B0 built 14 Dec; B1 built 14 Dec (merged ad59f885); B2, B3 and B4 done. Target: redesign go/no-go Mon 21 Dec 12:00, its own
cutover before registration opens Tue 22 Dec 09:00 (Decision 1).
Source: owner-approved direction `mockup.html` (12 Dec 2026) and the handoff
`~/Code/seatwatch/.scratch/round3/redesign/handoff.md`, both untracked in the main checkout.
Owner feedback: T3 threads "Dashboard Design Consolidation" and "Round 3 Design
Consolidation Spec", and `~/.t3/userdata/attachments/877fe9e7-*.png`.
Checked: main `8722e186`. Redesign R22–R32 are merged except R25 (superseded here); R33
(handbook tables for older years, data only) is open. Estimator E03, E05, E06, E09 and E10 are
merged; E07 (production) is ready-for-human and E08 follows from 25 Dec.
Builds on: [website redesign](../website-redesign-spec/spec.md) (features 01–33),
[registration estimator](../registration-estimator-spec/spec.md) (verdicts, Decision 8 and 24).
Supersedes: the design-consolidation spec and R25, both closed by the PR that adds this spec.

## 1. Goal and current state

Students should find their registration time and see whether their courses are safe at a
glance. The site should feel simple at first and show more to a reader who digs in. Every
feature of the current site and the Mini App stays. Features may move, merge or go deeper,
but dropping one needs the owner's explicit approval.

Today the site has every feature but no shared visual
language. Three consolidation rounds were rejected: R25, the design-consolidation spec and
its paused slice 1. The hierarchy was inconsistent, space was wasted and each page
reinvented its controls. Those rounds failed for four reasons:

- They wrote rules before the owner liked a look.
- They consolidated the old CSS instead of replacing it.
- They showed the owner dozens of captures to hunt for defects.
- They fixed feedback only where the owner spotted it.

This plan does the opposite. Phase A designs the site in a static mockup, one frozen layer
at a time. Phase B rebuilds the frontend's styles and components fresh from the approved
mockup, page by page, and deletes the old CSS. That CSS is `frontend/src/ui/*.css` and
`ui/pages/*.css`, about 2,050 lines.

The approved mockup (`evidence/mockup.html`, gate G) covers Overview, Courses, ANT 140 and
PHYS 162 before, during and after registration, the Mini App and the unhappy states, with real
data in `evidence/data/`. Its copy is traced to read-model fields in the ledger (A4).

## 2. Rules

- **Frozen layers.** Phase A freezes four layers in order:
  1. information architecture
  2. layout and components
  3. tokens
  4. details

  Do not reopen a frozen layer unless the owner asks.
- **Feedback becomes a rule.** Every piece of owner feedback becomes a rule in
  `design-rules.md`, with the owner's words, the date and the reason, and is applied to
  every screen and component. Never fix only the instance the owner pointed at. If the
  owner gave no reason, propose one and ask; never invent one.
- **Small checkpoints.** Each checkpoint shows at most three screens, the same screens and
  states each time: Overview, Courses (Economics) and Course PHYS 162. Other screens are
  shown only when the checkpoint's decision concerns them. Show before and after side by side when something changed. Lead with
  the one decision needed and present choices or an approval, never a defect hunt. List
  any reorganisation in one line per change.
- **Self-review first.** Run the audit (A5) and fix everything it finds before the owner
  sees a checkpoint. The owner judges taste only.
- **Where phase A lives.** Phase A works in the main checkout's
  `.scratch/round3/redesign/`, which holds `mockup.html`, `feature-ledger.md`,
  `design-rules.md` and `audit/`. It is copied into `evidence/` at gate G.
- **Who owns what in phase B.** Ownership is by layer, not by today's file names; B1 may
  rename, merge or split the shared front-end files as it likes (Decision 16). B0 owns the
  read models and stores: `src/seatwatch/website/` Python modules and
  `frontend/src/model/watchStore.mjs`. B1 owns every shared front-end file: tokens, base and
  component styles, shared components, the shell template, `website/templates.py` and the
  design audit. B2–B4 each touch only their own page's script, template and stylesheet. If
  one needs a shared change, it lands as its own small PR first. B2–B4 edit
  `browser-smoke.spec.mjs` and merge in order B2, B3, B4, rebasing each on the last.
- **Other production work.** E07 cuts over Thu 17 Dec on the current site and the OVH VPS
  cutover is Fri 18 Dec; both finish before the redesign's Mon 21 Dec deploy. The code
  freeze starts Mon 21 Dec evening for this redesign only (owner, 14 Dec), so B slices may
  merge Sat–Sun. Deploy the
  redesign well outside a milestone window (P1 opens Tue 22 Dec 09:00).
- **Skills.** Load each skill below before the work it covers, and tell every delegate in its
  brief which ones to load. If a skill is unavailable or does not fit, say so in the PR or at
  the checkpoint instead of working around it.

  | Work | Skills |
  | --- | --- |
  | All HTML, CSS and client JS (mockup and frontend) | `modern-web-guidance` (search it before writing each pattern: dialogs, disclosures, tables, dark mode, View Transitions, `@starting-style`, forced colours) |
  | A1 rules and every later piece of feedback | `learn-taste` |
  | A2 variants | `prototype`, `frontend-design` |
  | A2 charts (step graph, sparkline, heatmap, section bar) | `dataviz` |
  | A4 edge states | `break-ui` |
  | A4 motion, and any B slice that adds motion | `animation-vocabulary`, `animate`, `emil-design-eng`, then `interrupt-ui` and `review-animations` before review |
  | Phone widths and the Mini App (A2, A4, B1–B5) | `mobile-native` |
  | B1–B4 loading and data arrival | `fix-layout-shift` (the "no layout shift" rule) |
  | A5 and every B review | `web-design-guidelines` (accessibility and UI audit), `playwright-cli` (audit script) |
  | B0–B5 | `seatwatch-dashboard` (`frontend/`, read models, publication, Worker) |
  | B1 profile and B5 Mini App | `seatwatch-telegram` (deep links, Mini App API, profile sync) |
  | B5 preview cards | `cloudflare:workers-best-practices` and `cloudflare:wrangler` for `make worker-check` |
  | Phase B delivery | `spec-workflow:implement-spec` leads; `spec-workflow:ticket-reviewer` for each UI PR |
  | R13 cutover, the redesign deploy step in `docs/plans/README.md`'s schedule (not this spec's work) | `seatwatch-production` |
- **Design references.** Read each before the layer it informs. They inform choices; the
  owner's rules in `design-rules.md` win on any conflict. Cite a reference in the
  checkpoint's one-line change notes when it drove a change.

  | Layer | Reference | What to take from it |
  | --- | --- | --- |
  | A1 | [NN/g, Progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/) | Whatever appears first tells readers it matters, so depth 0–1 must hold only what most readers need. Most readers never open the second level, and that is fine. |
  | A2 | [Matthew Ström, UI density](https://matthewstrom.com/writing/ui-density) | Density is the value a reader gets for the space and time a screen costs, not how much it crams in. Use it to judge tables, the slot strip and the course page. |
  | A2 | [Tufte, Sparkline theory and practice](https://www.edwardtufte.com/notebook/sparkline-theory-and-practice-edward-tufte/) | Sparklines are word-sized graphics at the resolution of type. Use it to settle the sparkline size kink, and for section bars in table rows. |
  | A2 | [GOV.UK Design System, Table](https://design-system.service.gov.uk/components/table/) | Right-align numbers in comparable columns, use header cells with `scope`, and use tables only for data. |
  | A2 | [Every Layout](https://every-layout.dev/layouts/) | Intrinsic primitives (Stack, Cluster, Sidebar, Switcher) that adapt without many breakpoints. Use them for the page grid and for controls that wrap at 390. |
  | A2, A3 | [Datawrapper, Choosing colours for data visualization](https://www.datawrapper.de/blog/colors) | Use the same colour for the same meaning, explain what colour encodes, and check colour blindness. Apply to the verdict colours, the heatmap and the step graph. |
  | A3 | [Evil Martians, OKLCH in CSS](https://evilmartians.com/chronicles/oklch-in-css-why-quit-rgb-hsl) | Define colour tokens in OKLCH so lightness, and so contrast, stays predictable across light and dark. |
  | A3, A4 | [Butterick, Summary of key rules](https://practicaltypography.com/summary-of-key-rules.html) | Line length, line spacing, curly quotes, en dashes for ranges, and restraint with bold. |
  | A4 | [Rauno Freiberg, Invisible details of interaction design](https://rauno.me/craft/interaction-design) | Interactions should follow intent and familiar metaphors: disclosures, tab switches and touch feedback. |
  | A4, B | [WCAG 2.2, Target size (minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) | 24 × 24 CSS px is the AA floor and inline links are exempt. The owner's 32 and 44 px rule is stricter and wins. |
- **AGENTS.md applies.** One branch and PR per slice, merged with a merge commit. No
  production action without the owner's explicit authorisation. No private IDs or tokens
  in artefacts.

## 3. Scope and slices

### Phase A: the mockup (no product code)

**A0. Setup.** Install the AI for UI skills, which the owner approved on 12 Dec:
`npx skills@latest add emilkowalski/skills`. Confirm that `learn-taste`, `prototype`,
`break-ui`, `animation-vocabulary` and `review-animations` load, and that `emil-design-eng`
and `modern-web-guidance` are available.

Make the mockup self-contained: it loads hashed fonts from `../../../frontend/public/assets/`,
which break once copied. Copy the Plex Sans `.woff2` files (Latin, Latin-ext and Cyrillic;
400 and 600) into `redesign/data/fonts/` and point the mockup at them.

Read both design-tell references:

- https://godobject.dev/blog/10-tells-of-slop/
- https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb ("motivated move")

**A1. Feature ledger and design rules (IA layer).**

`feature-ledger.md` has one row per user-visible feature, state and interaction of the
site, the Mini App and the Worker's `/preview/*`:

`feature | today (file:line) | data source | new home (page, section) | depth 0–3 | phase(s) | status`

Status is one of kept, merged, moved or owner-approved drop. Build it from the code and from
every "Done when" in website-redesign issues 01–33 and estimator issues 03, 05, 06 and 09,
not from memory. The handoff's seed list is the minimum, not the whole. Depth follows the
handoff's table: 0 glance, 1 scan, 2 explain, 3 evidence. Pages show depths 0 and 1 by
default, and deeper levels are one deliberate action away, never more than two. The ledger
also gives the page order for each phase:

- before opening: the timetable and Watching lead
- during registration: seat movement leads
- after close: the historical comparison leads

`design-rules.md` starts from the handoff's standing rules, including these easily lost ones:

- Hit areas are 32 px, or 44 px on touch, without making the visible control larger.
- Nothing is boxed except real text inputs.
- An underline means "selected tab" only; links underline on hover.
- No status dots, outlined badges or double rules.
- An empty component becomes a sentence; never draw an empty frame.

Use `learn-taste` to mine these sources:

- `~/.t3/userdata/statev2.sqlite`, opened read-only: table
  `orchestration_v2_projection_messages`, `role='user'`, for threads
  `877fe9e7-ff4b-4262-9998-2f3abc404883` ("Dashboard Design Consolidation") and the "Round 3
  Design Consolidation Spec" thread (id prefix `6b3b9e75-`)
- the 28 screenshots `~/.t3/userdata/attachments/877fe9e7-*.png`
- `.scratch/round3/design-consolidation/handoff.md` (items 1–8 and "standing taste"),
  `owner-shots/` and `lead-shots/`

Note which rules can be measured and the check that covers each.

**Checkpoint 1 (owner):** confirm the ledger, the homes and depths, and the page order per
phase.

**A2. Layout and components layer.** Define the page grid and the component set at 390,
768 and 1440:

- table row
- section bar
- sparkline
- heatmap
- step graph
- verdict block
- slot strip
- controls
- disclosure

Use `prototype` to show two or three variants with real data, behind a numbered switcher,
only for undecided pieces. Candidates:

- the order of the Course page
- heatmap versus table
- how Watching looks during registration
- the size of the sparklines, or dropping them on phones
- whether the header search and the Courses filter search both stay

Extend the mockup to all three phases. Simulate "during" by replaying Spring 2026 at the end
of P2 Y3 from `data/hist.json`, and "after" with the final Spring 2026 state. Add the Mini
App frame (Telegram colours and safe areas, no site theme switch).

**A3. Tokens layer (same checkpoint as A2).** Set the type scale, spacing scale and colour for light and dark. Use
one sans family (IBM Plex Sans) with tabular figures, two weights and few sizes. Only the
Course verdict is large. Yellow means "you or now". Verdict colours appear only on forecast
and status text. Check contrast: at least 4.5:1 for text and 3:1 for marks, in both themes.
Decide any exception to the type rules here and record it in `design-rules.md` so B1's lint
can allow it by selector. (Rule 3 settled on none.)

**Checkpoint 2 (owner):** pick the variants, and approve the layout and both themes.

**A4. Details layer.** Write copy for every state and edge case. All copy must be derivable
from the estimator and the read models: name the field behind each sentence in the ledger,
and keep no hand-written numbers. Then add motion, focus styles and forced-colours support.

Cover each unhappy state in the mockup:

- loading
- error and asset failure
- wrong semester
- 404
- empty filters
- no profile
- permission only
- not on the priority list
- a course with 33 sections
- the longest title and program name
- missing history
- profile dialog
- search results
- change chips with real entries

Add a "Demo data / Worst case" toggle. Worst case covers the longest title and program,
33 sections, five-digit counts, empty lists, missing history, Kazakh and Russian names
(Cyrillic), one-letter professors and permission only. Run `break-ui` and fix causes, not
instances (for example `min-width: 0`, wrapping rules, plural rules).

Motion follows the "motivated move" rule. It must show a change of state, keep the reader
oriented, or point to the next action:

- animate only `transform` and `opacity`, with no layout shift
- prefer CSS transitions, View Transitions and `@starting-style` to JS
- never animate repeated actions or text the reader is reading
- nothing loops or pulses on static state
- honour `prefers-reduced-motion` and forced colours

Review motion with `review-animations` before the owner sees it.

Resolve each known kink from the handoff, as a rule wherever possible:

- **Verdict.** Use the estimator's course verdict (Decision 24 (3)) as `forecast.mjs` and
  `registrationForecast.mjs` compute it today, with thresholds from the forecast file's
  `thresholds` field. Use one definition on Course, Courses, Watching and the Mini App. The
  mockup's own logic and its 20% and 70% thresholds go.
- **Heatmap columns.** Columns before the reader can register must not read as white zeros.
- **Department list.** Settle what capacity means there before opening, and the sort.
- **Phone slot strip.** The expanded strip must have even rows.
- **Step graph.** Give each slot equal width, as the old graph did.
- **Section bars.** Show them with real fills during registration.
- **"New professor".** Use `normalizeInstructorName` (`frontend/src/historicalComparison.mjs:23`).
- **Searches.** Settle whether the header search and the Courses filter search are both
  needed.

**Checkpoint 3 (owner):** approve each phase (before, during, after) and the Mini App, on the
three standard screens plus the Mini App frame.

**A5. Mockup audit (before every checkpoint, run by the lead).**

`audit/run.mjs <url-or-dir>` renders a target with Playwright at 390, 768 and 1440 CSS px, in
light and dark, for each phase and the worst-case toggle. The same script audits the mockup
in phase A and the generated site in phase B. It fails on any of these:

- horizontal document overflow
- clipped text: `scrollWidth > clientWidth`, or the same for height, on any element whose own
  text nodes are not empty
- overlapping boxes among siblings that both paint text or a mark
- clipped focus rings: tab through every focusable element and compare the outline rect,
  widened by `outline-offset` and `outline-width`, with each ancestor's clipping rect
  (`overflow` other than `visible`)
- contrast below 4.5:1 for text or 3:1 for marks: compare each text element's computed colour
  with the nearest painted background after resolving `color-mix()`; compare SVG strokes and
  fills with the chart background

It also writes a PNG per frame, so it replaces `make design-shots` for comparisons. (Gate G
stores the frames as WebP.)

Then fill in both references' audit tables and the `design-rules.md` checklist in `audit/`.
Gemini runs an independent rendered audit of the same frames: crops of every component,
both themes. Fix everything both find before the checkpoint.

**Gate G (docs PR, merged on its own). Done 14 Dec.** Copy these into `evidence/`:

- the approved `mockup.html` and `data/`
- `feature-ledger.md`
- `design-rules.md`
- the audit script
- reference frames at 390, 768 and 1440 × light and dark for each phase, the Mini App and
  the unhappy states

Record the approved variants in §5. Update phase B below with the frames and any read-model
fields the mockup needs that do not exist yet. Set B1–B5 to ready-for-agent.

What landed (`evidence/`, see its `README.md`):

- `mockup.html` and `data/` (fonts and the JSON the mockup embeds), `feature-ledger.md`
  (with the A4 copy trace), `design-rules.md` (rules 1–36 and their exceptions).
- `audit/run.mjs` (the audit B1 moves into the repo), `audit/selftest.html`, and the A5 audit
  tables: `tells-audit.md`, `motivated-move-audit.md`, `rules-checklist.md`,
  `review-animations.md`, `gemini-audit.md`.
- `frames/`: 96 reference frames, `<screen>-<phase>-<web|mini>-<width>-<theme>.webp`, for
  Overview, Courses, ANT 140 and PHYS 162 in each phase at 390, 768 and 1440 (web) and 390
  (Mini App), light and dark, with demo data. The worst-case frames are not stored:
  regenerate them with `node evidence/audit/run.mjs evidence/mockup.html --out <dir>`
  (the audit reports 0 findings on all 192 frames).
- `states/`: 49 shots of the unhappy and edge states (404, data and asset errors, loading,
  wrong semester, empty results, no profile, profile form, missing history, new course,
  permission only, all full, no priorities, not on the priority list, unavailable band,
  Mini App Back and Why, worst-case text). The mockup renders any of them with
  `?state=<name>`.

### Phase B: migration (ready-for-agent)

Phase B ships whole, not split (owner, 14 Dec). The current site's structure does not bind
it: modules, templates, components and page organisation may be refactored, merged, renamed
or reorganised wherever the mockup is simpler to build that way (owner, 14 Dec). What must
still hold: every ledger row, the URL contract (deep links, `?term=`, filter round-trip), the
Mini App API, the bot's links and the Worker's routes.

- **B0. Read models and stores.** Runs alongside B1 (Python and `watchStore.mjs` only, no
  shared front-end files) and merges before B2–B4 start. It adds what the mockup needs and
  the site lacks today (§6's exception):
  - **Prior-year term on Courses and Course.** Each viewed term compares with the same term a
    year earlier (Spring 2027 forecast with Spring 2026; Spring 2026 with Spring 2025). New
    professor and Seats changed filters, the Course page's prior-term tab, graph prior line,
    Professors and the forecast "N more seats than <term>" caption need the prior term's
    sections, capacities, normalised professors and per-section `fullBy`. Courses loads no
    prior data today (`courses.ts:414`, `course_index.py:99`). Use the pattern Overview
    already has: the page template passes `previous_manifest_url`
    (`website/templates.py:225`) and the page loads the prior term's published course index
    and course details. Add a field to the published files only where one of those values is
    missing from them. Keep gaps where observations are missing.
  - **Seats-left change.** Every "In P2 Y3" figure (Slots so far, Department activity,
    Courses and Watching lists, Sections by slot) is the change in seats left since the slot
    opened, which differs from seats taken whenever capacity changes. `summary.slotRecap`
    publishes only `taken` (`aggregates.py:142`): add `seatsLeftDelta`, and the same for
    departments if their aggregate lacks it.
  - **Handbook tags and course tiers** per term and cohort, replacing the mockup's fixtures.
  - **Netted seat movement per slot** for Overview's Section changes and the Course Changes
    log (rule 35). Course can compute it from `detail.s[].h`; Overview needs snapshot deltas
    from `aggregates.py`/`events.py` if `recentEvents` cannot net them.
  - **Section watches** in `watchStore.mjs` (the Mini App API already takes a `section`);
    B1 builds the toggle.

  The Mini App Watching verdict needs no API change: the Mini App page computes it with the
  same JS verdict function as web Watching (`watching.ts` already does this from the
  published forecast), and stops rendering the per-watch verdicts from `GET /miniapp/watches`.
  The bot keeps its Python verdicts (AC 11 checks they agree).

The phase B sizing scout (14 Dec, Gemini) put this at 9–11.5 agent-days, about 5.5–7 on the
critical path. The biggest risks: the prior-term data above, B1's breadth (shared components
plus section watches), and B4's Sections by slot merge with about 45–50 `browser-smoke` tests
to rewrite.

Build new tokens and components fresh from the mockup and delete the old styles as each
consumer moves. Add no compatibility layer. Before asking for review, audit each PR's
generated site with `audit/run.mjs` and compare its frames with the gate G frames at the same
widths and in both themes. Record the merge commit of each B slice in Comments (Decision 10).

- **B1. Foundation, shell and shared components.** Build:
  - new `tokens.css`, a component stylesheet and base styles
  - the shared components: table row, section bar (today `seatStrip.ts`), sparkline, step graph,
    heatmap, verdict block (today `registerPanel.ts`), Watch toggle, tags and controls
  - header, nav, search, theme switch, profile and the slot strip
  - profile entry year: derived from Year, with an override that persists with the profile
    (browser and Telegram) and wins for Counts as (owner, 14 Dec: academic leave and the like)
  - 404, loading, asset-failure and wrong-semester states
  - fonts: Plex Sans only (Latin, Latin-ext, Cyrillic and Cyrillic-ext for Kazakh letters,
    two weights). Drop EB Garamond and
    Plex Sans Condensed from `base.css`, the preloads in `website/templates.py`, the
    assertions in `viteBuild.test.mjs` and `tokens.test.mjs`, and `frontend/package.json`

  Move `audit/run.mjs` into the repo as `frontend/scripts/design-audit.mjs` with a
  `make design-audit SITE=<dir>` target, and add `frontend/test/design-audit.spec.mjs`, which
  runs the same checks under `make test-browser`. The phase A script only half works on a
  generated site; on the move:
  - find pages from the site's real routes (`/semesters/<slug>/courses/`,
    `/courses/<sem>/<course>/`), and add a Mini App launch frame at 390
  - run `motion` and `hit-target` (and the other mockup-only checks that apply) on the site
  - write `report.json` under `--out`, not next to the script, and import Playwright from
    `frontend/node_modules` by package name
  - build the checks `design-rules.md` names that the phase A script lacks: `control-size`,
    `rhythm`, `one-line`, `gaps`, `align`, `boxes`, `underline` (as amended by rule 14's
    `action-style`), `disclosure`, `marks`, `rules`, `empty` and `chrome-height`; rule 12's
    `hit-area` is the existing `hit-target` (owner, 14 Dec). Each check gets a failing
    `--selftest` fixture like the existing ones.

  Rewrite `lint-css-scale.mjs` for the new scale. It rejects:
  - any font size outside the scale
  - a font weight other than the two chosen
  - `text-transform: uppercase`
  - positive `letter-spacing` (rule 3 allows no exception)
  - transitions or animations on anything other than `transform` and `opacity`
  - a control class not in the component stylesheet's list (rule 13)

  Until B5, the lint and the audit spec cover only the shared files and migrated pages, from
  an explicit list in each tool that each slice extends.
- **B2. Overview and Watching**, all three phases. Done.
- **B3. Courses** (filters, table, phone layout). Done.
- **B4. Course** (verdict, reasons, graph, sections, professors, heatmap, changes). Done.
- **B5. Mini App, previews and cleanup.**
  - Check the Mini App under Telegram: theme on launch, resume and change, deep links and the
    watch API.
  - Restyle the Worker's `/preview/*` cards (`workers/site/src/card.ts`) to the new sans and
    tokens; the routes themselves do not change. No frame exists for them: keep each card's
    layout and copy, swap the embedded fonts for Plex Sans at the two chosen weights, and
    replace its colours with sRGB hex values of the light-theme tokens (Satori takes no
    OKLCH). Show the owner one card before and after in the B5 PR.
  - Delete every old CSS file, selector and token no longer used, and
    `frontend/scripts/design-shots.mjs` with its make target.
  - Remove the migrated-file lists, so the lint and the audit cover everything.
  - Check every ledger row in the built site.

B0 and B1 run in parallel. B2, B3 and B4 run in parallel after both merge, and merge in that
order (§2). B5 runs last.

## 4. Build order

The owner needs to be available for one checkpoint a day. Times are Almaty time.

| When | Work | Leaves working |
| --- | --- | --- |
| Sun 13 Dec | A0, A1 → checkpoint 1 | confirmed ledger and rules |
| Mon 14 Dec | A2 and A3 → checkpoint 2 | approved layout and tokens |
| Mon 14 Dec | A4, A5 → checkpoint 3 (approved); gate G PR | approved mockup, phase B ready |
| Tue 15 – Wed 16 Dec | B0 and B1 in parallel | read models and new foundation on `main` |
| Thu 17 – Sat 19 Dec | B2, B3 and B4 in parallel (E07 cuts over Thu 17 on the current site) | migrated pages on `main` |
| Sun 20 Dec | B5; full design audit and ledger check | built site ready for review |
| Mon 21 Dec, by 12:00 | Owner reviews the built site against the gate G frames | go/no-go for the redesign |
| Mon 21 Dec, afternoon (fallback the same evening) | R13 redesign deploy, each step authorised by the owner | redesign in production before P1 opens Tue 22 Dec 09:00 |

If B0 or B1 has not merged by Thu 17 Dec 12:00, the lead tells the owner the same day, with
what is left and Decision 10 as the fallback.

## 5. Decisions

| # | Question | Choice |
| --- | --- | --- |
| 1 | When does the redesign ship? | In full, not split. Its own go/no-go Mon 21 Dec 12:00 and deploy that day; E07 still cuts over Thu 17 Dec on the current site. **Owner, 14 Dec 2026** (was: Thu 17 Dec combined cutover, 12 Dec) |
| 2 | What does this spec cover? | The whole plan, with migration gated on mockup approval; the spec is updated in place at gate G. **Owner, 12 Dec 2026** |
| 3 | Who designs? | Opus 5.5 leads the design layers; Gemini runs independent rendered audits. For phase B the owner prefers Codex delegates and no Claude subagents unless Claude is really needed (13 Dec); the lead routes by quota (Codex was at 98% of its week on 14 Dec). |
| 4 | Install third-party skills? | Yes: `emilkowalski/skills`. **Owner, 12 Dec 2026** |
| 5 | Standing visual rules | The handoff's list: one hierarchy, no wasted space, light controls, one mark per meaning, no clipping, visible alignment, no slop tells, compact countdowns, phase-aware. **Owner, 1–12 Dec 2026** |
| 6 | Motion | Allowed only as a motivated move (§3, A4). **Owner, 12 Dec 2026** |
| 7 | Feature drops | None without the owner's explicit approval, recorded in the ledger and in Comments. **Owner, 12 Dec 2026** |
| 8 | Course verdict definition | The estimator's own (Decision 24 (3)) and the forecast file's `thresholds`, used everywhere. *Assumed*: the owner already approved it in the estimator spec, and one definition avoids a third. |
| 9 | Where phase A artefacts live | In `.scratch/round3/redesign/` during iteration; copied into `evidence/` at gate G. *Assumed*: a docs PR per change would cost a day. |
| 10 | Fallback if the built site is not approved by Mon 21 Dec 12:00 | Revert the B slices' merge commits on `main` in one PR (`git revert -m 1`, newest first), so `main` is the current feature-complete site plus any unrelated work (R33, docs, E07). Production keeps the current site through registration. Re-apply the redesign after the freeze (from Sun 24 Jan) by reverting the revert. *Assumed*: a half-migrated site must not ship, and `main` must stay deployable through the freeze. (Date moved from Fri 18 Dec with Decision 1, 14 Dec.) |
| 11 | Typeface | IBM Plex Sans only. The serif and condensed faces go. **Owner, 12 Dec 2026** (approved `mockup.html` over `mockup-serif.html`) |
| 12 | Old CSS | Replace it, don't consolidate it. *Assumed*: consolidating is what the rejected rounds did. |
| 13 | The design-consolidation spec and R25 | Closed by the PR that adds this spec: the folder is deleted and R25 is marked wontfix. *Assumed*: the handoff guardrail. |
| 14 | Checkpoint 2 variants | V1 search: one box, the header search; on Courses it filters the list with a 'Search: q' chip (owner 14 Dec, superseding 'keep both', rule 36). V2: sparklines stay on phones. V3: graph labels, no separate last-spring recap before opening. V4: Course page in ledger order. V5: table and heatmap are two views of Sections by slot. V6: Watching during registration is the same table with live seats left and the change in the current slot. **Owner, 13–14 Dec 2026** |
| 15 | Comparisons between terms | Each viewed term compares with the same term a year earlier, and labels derive from the viewed term. Course lists show no prior-term column: their sparkline is the viewed term's own Seats taken (none in the forecast view), and the change column is headed by the current slot ('In P2 Y3'). **Owner, 14 Dec 2026** |
| 16 | Phase B structure | Not split; the current site's code and page structure may be refactored or reorganised freely (§3 Phase B). **Owner, 14 Dec 2026** |

## 6. Out of scope

- The estimator model, thresholds, bot text, Worker routes (the preview cards' styling is in
  B5), the manifest schema and
  enrollment data. Exception: a read-model field an approved frame needs and the data lacks,
  listed at gate G.
- New features. Phase A may merge or move features, not add product scope.
- R33 handbook data. It is unaffected and can still land separately.
- A component framework or JS animation library.

## 7. Acceptance criteria

Phase A:

1. `feature-ledger.md` has a row, with every column filled, for each item in the handoff's
   seed list and each user-visible "Done when" in website-redesign issues 01–33 and
   estimator issues 03, 05, 06 and 09. No row has status "dropped" without a dated owner
   approval.
2. Each rule in `design-rules.md` names its source (the owner's words and date), its reason
   and where it applies. Each measurable rule names its check in `audit/`.
3. The mockup renders before, during and after, the Mini App frame, every unhappy state
   listed in A4 and the worst-case toggle. Every number and sentence in it traces to a
   ledger data source.
4. `node audit/run.mjs` exits 0 at 390, 768 and 1440 × light and dark × every phase ×
   demo and worst case.
5. `audit/` holds both references' completed audit tables, with no open "cut" item, and
   the `review-animations` report.
6. Comments record each checkpoint's date, the screens shown and the owner's decision.
   Checkpoint 3 records approval for before, during, after and the Mini App.

Phase B:

7. `make check`, `make test-browser` and `make worker-check` pass. `make site-generate &&
   make site-sizes` stays within the existing budgets.
8. After B5, `design-audit.spec.mjs` runs the A5 checks (overflow, clipping, overlap, focus
   rings, contrast) on Overview, Courses, Course, 404 and the Mini App launch at 390, 768
   and 1440 in both themes, with no page list left.
9. A `node --test` unit test feeds `lint-css-scale.mjs` one fixture stylesheet per forbidden
   pattern in B1 and expects each to fail. `npm --prefix frontend run lint` passes on the
   shipped CSS.
10. `frontend/src/ui/layout.css`, `components.css`, `graph.css` and `ui/pages/*.css` are
    gone (or rewritten from scratch if B1 keeps a name), and `tokens.css` and `base.css` hold
    only new tokens and styles. B5 records the removed selectors and tokens in Comments, and
    `rg` for each in `frontend/src/`, `src/seatwatch/website/` and `workers/site/src/` finds
    nothing. No EB Garamond or Plex Sans Condensed asset is in the generated site, and
    Russian and Kazakh text (Қ Ғ Ә Ө Ұ Ү Ң Һ І) renders in Plex Sans.
11. Unit tests show one JS verdict function for Course, Courses, web Watching and Mini App
    Watching. On PHYS 162 and ANT 140 in a Spring 2027 fixture it returns the same verdicts
    as the Python estimator (`forecast/read.py`, which the bot keeps using).
12. A browser test with `prefers-reduced-motion: reduce` opens a disclosure on each page,
    switches the heatmap term on Course and changes a filter on Courses. After each action,
    `document.getAnimations().length === 0`, and every element's computed
    `transitionDuration` and `animationDuration` is `0s`.
13. Every row in `feature-ledger.md` is marked verified in the built site, either by a
    named test or by a manual check with a date.
14. Captures of the built site at the gate G widths and themes sit side by side with the
    gate G frames, and the owner signs off in Comments.

## 8. Verification

- Gate G evidence: `node docs/plans/site-redesign/evidence/audit/run.mjs
  docs/plans/site-redesign/evidence/mockup.html`. It loads the mockup from a `file://` URL,
  so no server is needed.
- Phase B, per PR: the closest focused test, then `make check`, `make test-browser` and
  `make worker-check`.
- Real data: copy the Spring 2027 and Spring 2026 databases, the 11 Dec priorities and the
  v8 forecast from the main checkout into the worktree's ignored `data/`. Check versions
  first. Then run `make site-generate && make site-sizes` and
  `make design-audit SITE=output/<generated site dir>`. Compare its frames with the gate G
  frames.
- Mini App: the existing mocked Telegram flows in `browser-smoke.spec.mjs`. Record a real
  iOS Telegram check separately if available.

## Comments

- 2026-12-12: Spec written from the redesign handoff. The owner chose a full redesign
  before the cutover, a gated whole-plan spec, Opus with Gemini audits, and installing
  `emilkowalski/skills`.
- 2026-12-12: Gemini (Neon, medium effort) reviewed the spec. Applied:
  - B1 now owns all shared components and the font cleanup, and B2–B4 merge in order.
  - Lint and audit coverage grows with each migrated page.
  - A2 and A3 share one checkpoint, so B1 starts Tue afternoon.
  - The fallback reverts the B merges on `main`.
  - One audit script serves both the mockup and the generated site.
  - Restored handoff constraints and worst-case data.
  - Checkable criteria for the lint, the old-selector search and reduced motion.
  - The three standard checkpoint screens are named.
  - The mockup's fonts are made self-contained.
- 2026-12-12: Added design references mapped to the layers they inform (owner request).
- 2026-12-13: Checkpoint 1 (owner approved). Shown: `feature-ledger.md` (248 rows, seed items 6/6,
  Done-when items 140/140), homes, depths and the page order per phase for Overview, Courses,
  Course and the Mini App; `design-rules.md` (26 rules; the owner confirmed every inferred reason).
  Decisions: KPI bands fold into section-head captions; Course sections table and heatmap merge
  into "Sections by slot"; search (one field or both) and phone sparklines are A2 variants; add a
  "You" marker, a phone "All slots" disclosure and a strip data timestamp; asset failure shares the
  data-failure message and Reload; no section-type filter (not a current feature); Departments sits
  in a disclosure during and after, without restoring the 8 Dec heading; no dev gallery; one label
  set across web and Telegram; 2021–24 handbook tags stay with R33. Only drop: condensed and serif
  faces (Decision 11). B1 must also ship Plex cyrillic-ext (Kazakh letters).
- 2026-12-13: Checkpoint 2 (owner, partial). Shown: `checkpoint-2.html` (V1–V6, Overview, Courses
  ECON, PHYS 162; 12 Dec vs A2/A3; during/after; dark; Mini App). Decisions: V1 = both searches stay;
  V2 = keep sparklines on phones; V4 = ledger order; V5 = both (table and heatmap as views of Sections
  by slot); rule 27 reason confirmed. Rule 14 revised (no underline at rest; selection by weight),
  new rules 28 (grid rows share columns) and 29 (graphs interactive, capacity on demand). Owner wants
  more Courses filters: restore the current ones (My slot, Likely open at my slot, Level 500+,
  Counts as). Open: V3 answer "3", V6 (explained: Overview/Mini App Watching during registration),
  whether to add filters beyond today's, graph change events (owner unsure).
- 2026-12-13 (cont.): V6 = 1. Owner: "there can't be too many filters" — add filters beyond today's (section type, verdict at your slot, watched only, new professor, seats changed). Owner asked which site features the mockup lacks and whether intentionally; audit in run/missing-features.md.
- 2026-12-13 (cont.): V3 = 2 (graph labels, no separate recap before opening). All variants decided.
- 2026-12-13 (owner, after the missing-features scout): previous features need not all be ported, but every one left out needs a motivated reason. Behaviour-only rows (sorting, URL round-trip, theme sync, ?term=) stay in the product and the mockup draws only their affordance. Row 15: headings stay left-aligned (centring dropped). Owner likes the mockup's look. Lead triage of the 127 class-D rows: run/d-triage.md (owner approved all 14 drops and every other triage decision 13 Dec).
- 2026-12-13 15:01 (owner): "section type is a useless filter though" -> Section type filter removed (row 98 dropped).
- 2026-12-13 (owner, screenshot): Sections by slot table "awkwardly thin, especially as others are wide. same with graph data" -> rule 30 tables fill their section. Same screenshot: caption "Percent shows share of seats taken at your slot." shows with no percent in the table (copy bug).
- 2026-12-13 (owner): approved layout plan v2 (run/layout-plan.md, after Gemini review) and dropping row 51 sort on Slots so far (chronological list; sorting breaks its meaning).
- 2026-12-13 (owner): "tables to be as consistent within the section as possible (cells same height, column headers aligned, etc.)" -> rule 31 + audit check table-align.
- 2026-12-13 (owner, round-0 review, 4 screenshots): (1) "sections by slot professor still jumps to the left-right": the Professor column starts at a different x between courses/tabs (Section column sized to content) -> rule 31 extends across screens: fixed Section column width site-wide. (2) The big verdict line under the graph ("Opens at P3", "Lab: 20 left, Few left") — "not sure what's the purpose of these" -> verdict must lead the page in P4 block form with its context (round C), not float as a large orphan line under the graph. (3) Changes "looks very bare-bones" -> round C Changes needs the full log treatment (rows 201–204), designed, not a single sentence. (4) Spare width: "use your best judgement" (lead decides).
- 2026-12-13 (owner, Courses filters): "feels a bit random, vertical distances misaligned". Approved lead proposal: labelled filter grid (fixed label column, one row height 32px web / 44px phone, one control type per row: Level | At your slot | Show (checkbox toggles: With seats, Watched only, New professor) | More filters (My slot, Counts as, Seats changed; selects sized to value, note under them)). "Likely open at my slot" merged into "At your slot: Likely open" (duplicate, not a dropped feature). "With seats" stays in the main rows.
- 2026-12-13 (owner): Level filter must allow combinations (e.g. 100 and 200). Lead: Level and At your slot rows become multi-select toggle groups (aria-pressed per option, "Any" = none selected and clears the row; active chips list each value). Phase B note: filter URL takes lists (e.g. ?level=100,200), ledger row 105 round-trip.
- 2026-12-13 (owner, screenshot of Seats left "80 left Capacity +20" / "5 left, Few left"): "this reads funny". Lead fix (after filter round, lead): status() few-left wording "Only 5 left" (risky token, word kept for colour-blind); capacity delta moves to a second meta line in the cell: "20 more seats than last spring" / "N fewer".
- 2026-12-13 (owner, filter grid review): "Counts as is weird to click, same with seats changed"; "on mobile too much empty space"; "on desktop maybe put more filters to the right instead for balanced view". Lead: My slot / Counts as / Seats changed become multi-select option rows like Level (My slot P1|P2|P3; Seats changed More seats|Fewer seats); phone keeps label beside options (~6rem label column); wide desktop shows the extra filters as an always-visible right column aligned row-for-row with the main rows, disclosure only below ~900px. Brief run/brief-filters2.md.
- 2026-12-13 (owner): "counts as can be long too" -> Counts as becomes a type-ahead multi-select (input + suggestions, chips), not an option row. Worker steered mid-run.
- 2026-12-13 (owner): "Programme or requirement is unclickable" -> lead fixed (.search::before hit layer covered the input; now pointer-events:none, wrapper is a label). Owner: "phone like half the screen is taken by the search parameters" -> proposed: on phone show only Filter courses + active chips + one "Filters, N on" disclosure holding all rows (Department included); desktop unchanged.
- 2026-12-13 (owner): approved the phone "Filters, N on" disclosure (Department chip on phone, labels above options, verdict detail as a full-width line under the course); built by lead same day.
- 2026-12-13 (owner): Counts as selections show only once, in the active chips row; inline chips under the input removed on desktop and phone (lead).
- 2026-12-13 (owner, screenshot of Every slot rows 1L, 1PLb, 1R, 2L…): "make sure that every table uses sensible sort, not just alphanumerical" -> rule 32 (type groups then natural number for sections; per-table default orders).
- 2026-12-13 (owner): "what does this even mean: Spring 2026 replay after P2 Y3" -> mockup scaffolding leaked into copy; removed in C1 with all other visible "replay" wording; audit copy check now flags replay/fixture/scenario outside the mockup switcher.
- 2026-12-13 (owner, 3 screenshots of Sections by slot): "a bit confusing that in this section everything changes between tables (groupings, Other, etc.)" -> rule 33 (one structure across phases/tabs/states; real type names, Other only for unnamed codes).
- 2026-12-13 (owner, Courses screenshot): "X more seats than last spring is a bit closer to the next row than to its green text" -> lead: rows with that second line get 8px block padding, line pulled 2px up to its number (Watching + Courses). Audit 0.
- 2026-12-13 (owner, 2 screenshots after C1): "i mean they still differ" (Sections by slot: per-type tables with repeated headers vs one table with group rows and a slot line) -> one form everywhere: single table, header once, type group rows, two-line caption; stronger structural check (triage item 0).
- 2026-12-13 (owner, C1 review): C1 approved apart from triage item 0. Sections by slot last column goes back to plan row 163: "Slot gain" during registration, "Full by" before/after (same column slot; C1's single "Timing" header reverted).
- 2026-12-13 (owner, Every slot 1440): "make the professors column a bit wider? there is plenty of horizontal space"; "this is applicable to all tables, try to make rows with minimal vertical height (if it is appropriate)" -> lead widened Professor (12rem) and narrowed Status (104px) in Every slot >= 600px; new rule 34 (one-line rows when width allows), sitewide sweep folded into C2.
- 2026-12-13 (owner): graph legend had "Spring 2026 history" and "Spring 2026" -> the comparison term is named "Spring 2025" everywhere (live term stays Spring 2026). Folded into C2 item 0.
- 2026-12-13 (owner, C2 review): (1) "End at Close is confusing" -> removed from the graph legend after close. (2) Worried about enrolment "brownian motion" spam in Changes -> rule 35 (net per section per slot, zero-net omitted, 5 per slot then "N more", one note line); mockup log capped. (3) Rule 34 "too strict, now it looks crowded" -> revised: course lists keep 6px cell padding (rows 36 -> 45px at 1440). (4) Professor search should show in results -> rows matched by professor show "Taught by <name>" under the title.
- 2026-12-14 (owner, D1 review): (1) no way to edit a chosen profile -> the Profile menu shows the summary plus Edit (Set profile when empty); the form has Save profile, Clear, Cancel (rows 35, 39, 40), same in the Mini App. (2) data/asset error "Reload" did not read as an action -> rule 14 exception: an action inside a sentence underlines at rest. (3) Watching PHYS 162 Seats left showed a bare "20" -> Seats left always uses the status form ("Lab: 20 left"), Courses and Watching alike. (4) Mini App Watching PHYS 162 had one verdict + Why per watched section -> one course-level verdict + Why, with "Watching 1R, 2L" as one line under it. Built by lead.
- 2026-12-14 (owner, screenshot of the profile form): "looks very broken"; "edit does not look like something you can click" -> lead: form uses the site's borderless select with chevron (as in Courses filters), fields capped to the panel width; menu panels (Profile, Theme, Import) get a full 1px border; Edit profile / Save profile / Clear / Cancel underline at rest (rule 14 exception widened to menu actions).
- 2026-12-14 (owner): profile form "distant and not clickable" -> lead: .select::before hit layer blocked every select (pointer-events none, sitewide); profile form is label | select on one row. Owner asked to check all controls: lead swept every visible control (390/1440, web/mini, b/d/a, demo/worst, 6 screens) with elementFromPoint; no other blocked control (closed phone filters are correctly out of tab order).
- 2026-12-14 (owner, 3 decisions via question card): (1) section watches: star per section row in Sections by slot, web + Mini App; Watching shows "Watching 1R, 2L" inline, never as an extra line (today only via bot /watch or Mini App API). (2) Courses group rows count courses: "Economics, 12 courses" before; "3 of 12 courses full" during/after ("sections full is meaningless"). (3) Long text clamped in tables (titles 1 line >=600px, 2 below; professor names 1 line; full text in title attribute and on Course page/Professors); then break-ui pass over all worst-case distortions. Brief run/brief-rD1b.md.
- 2026-12-14 (owner, three gemfix questions): N2 sortable table headers keep 13 px (rule 4 exception); N5 phone course-list titles stay one clamped line (rule 34 note); S7 each term compares with the same term a year earlier and the filter note names the pair.
- 2026-12-14 (owner): "Spring 2027 compares with Spring 2026, obviously". Supersedes the 13 Dec entry that named the comparison term "Spring 2025" everywhere: every comparison beside the Spring 2027 forecast (Seats vs column and header, capacity tooltip, history sparkline, New professor and Seats changed filters, the Course page's prior-term tab, Professors, the graph's prior line) uses Spring 2026; the Spring 2026 view compares with Spring 2025. Labels derive from the viewed term (`priorTerm()`), never hard-coded. Phase B: the site needs the prior-year term's data for each viewed term (see phaseB-scout risk 1: courses.ts:414, course_index.py:99).
- 2026-12-14 (owner): phase B is not split; the owner expects to finish all of it before cutover. Stated risk: the phase B scout (Gemini Hydrogen, run/phaseB-scout.md) sized it at 9–11.5 agent-days with a 5.5–7 day critical path, against the spec's 2.5; the biggest risks are prior-term data for New professor / Seats changed / Seats vs, the shared components plus section watches in B1, and the Sections by slot merge with about 45–50 browser-smoke tests to rewrite in B4.
- 2026-12-14 (owner): "seats vs isn't that important to display it everywhere … drop it from the courses list … maybe keep in the course page" -> the Seats vs column and phone line are gone from Courses and Watching; the Course page's forecast Sections by slot caption says "N more/fewer seats than <prior term>". The Seats changed filter stays.
- 2026-12-14 (owner): CHECKPOINT 2 APPROVED (as checkpoint 2b: layout and both themes; V1–V6 decided earlier).
- 2026-12-14 (owner, A5 reference audits audit/tells-audit.md, audit/motivated-move-audit.md, audit/rules-checklist.md): (1) Every slot table at 768 may scroll sideways inside its wrapper -> rule 30 exception, "allow". (2) Sections by slot phase-specific last column (Slot gain / Full by, C1) and Every slot per-slot columns -> recorded as rule 33 exception (lead rec, owner "your recommendation"). (3) Mini App Watching keeps the three-line row; forecast detail moves into Why (lead rec, owner "your recommendation"). Remaining audit open items (numeric header alignment, Every slot selection line, crumb/title spacing, hit areas, Changes overflow names its slot, chart band 3:1 edge) are fixes, no owner decision.
- 2026-12-14 (A4 copy trace, run/copytrace-report.md): 127 copy-trace rows in feature-ledger.md, 18 untraced copy groups fixed in the mockup; all known kinks resolved. Phase B data dependencies (not owner choices): publish a Spring 2025 comparison read model for the Spring 2026 view, keeping gaps where observations are missing; replace the mockup's handbook and priority fixtures with term- and cohort-specific tags and published course tiers.
- 2026-12-14 (owner): "Edit profile is underlined, while other buttons like this are not. Create and apply a unified style" -> rule 14 unified: commands (act now, no chevron) underline at rest via textButton()/.action everywhere; expanders and disclosures carry a chevron and no underline ("Show N more" now has one); selection and navigation use weight, glyph or hover underline. New audit check action-style.
- 2026-12-14 (owner, CP3 review): (1) footer sentences looked double-spaced (flex gap between sentence spans) -> sentence-only legends are running text; keys with swatches keep item gaps. (2) "Use priority instead of round where it is appropriate" -> visible copy says Priority (How the forecast works "Priority 3 uses …", slot strip row header, "Set your priority"); P1/P2/P3 labels stay. Phase B: same wording in registerPanel and forecast copy. (3) "no animation" on Why / no chevron rotation -> in-place disclosures (Why, How the forecast works, Not right?, Graph data, N more) fade in 4 px on pointer open (160 ms, transform+opacity, one-shot, not on re-render, immediate for keyboard/reduced motion/forced colours); re-rendered verdict-note chevrons turn via one-shot keyframes. (4) Theme panel "a tad too large" -> no gap between options (32 px desktop / 44 px touch rows). (5) OPEN: header search and Courses filter search both hold a query ("filters from two searches overlap") -> lead rec pending owner answer.
- 2026-12-14 (owner): one search box = the header search ("i would agree, but make sure it is understood by people to use that one"); supersedes checkpoint 2 V1 (keep both). Courses filter field removed; on Courses the header search filters the list, with its own placeholder, a 'Search: q' chip, a caption naming the query and an empty state (rule 36).
- 2026-12-14 (owner, CP3 APPROVED "apart from" two Courses/Watching list points): (1) "Seats left change" column too wide, then "too vertical" when wrapped, then "not clear change compared to what" -> column moved beside Seats left, header names the current slot ("In P2 Y3", from slotName(CURRENT_AT)), matching the summary line "-85 seats left in P2 Y3"; legend says "In P2 Y3 shows how seats left changed since that slot opened"; phone line "-44 seats left in P2 Y3". (2) list sparkline of the previous term ("Spring 2025" column) "may be confusing" -> the column is now "Seats taken" for the viewed term itself (during: up to the latest update, dot = latest; after: whole registration); the Spring 2027 forecast list has no such column (no data yet). The prior-term comparison stays on the Course page graph and Sections by slot tab, where it is labelled. Backup run/mockup-pre-cp3fix.html.
- 2026-12-14: Gate G. Checkpoint 3 approved; the evidence above (mockup, data, ledger, rules,
  audit script and tables, 96 reference frames and 49 state shots as WebP) is in `evidence/`.
  Owner: phase B not split; the site's current structure may be refactored or reorganised.
  Owner chose the redesign's own go/no-go Mon 21 Dec 12:00, with E07 still cutting over
  Thu 17 Dec (Decisions 1, 10, 16). The code freeze starts Mon 21 Dec evening instead of
  Sat 19 Dec, for the redesign only. `run/…` paths in these comments name untracked scratch files
  in the main checkout's `.scratch/round3/redesign/`.
- 2026-12-14: Gemini gate G audit (26 findings; `run/gemini-gateg-audit.md`), verified by the
  lead. Spec: B0 (read models and stores) added, running alongside B1; ownership by layer
  (Decision 16); prior term via `previous_manifest_url` as on Overview; `seatsLeftDelta`
  added; Mini App Watching computes its verdict with the web's JS function, so the Mini App
  API is unchanged and AC 11 checks JS against the Python estimator; B1 fixes the audit
  script for generated sites and ships Cyrillic-ext; B5 preview-card brief; AC 10 and 12
  made concrete. Ledger: row 19 dropped (checkpoint 1 #7), rows 78/113 and their copy follow
  Decision 15, row 112 merged into the professor match and Course Professors (no column in
  the approved Courses layout), row 122 lists the approved columns, Course page order during
  registration matches the mockup. Owner decisions (14 Dec): (1) the header search shows on
  every Mini App page (rule 36 as written); (2) restore Overview's change-kind filter chips
  (row 61); (3) Department activity and Course Sections by slot head their change column
  "In {current slot}" like the Courses lists; (4) B1 builds the 12 rule checks the phase A
  audit lacks; (5) the profile entry year is derived from Year but overridable, for students on
  academic leave (ledger row 36). Mockup findings 12–26 fixed
  (`run/brief-gateg-mockup.md`, Codex): header search on every Mini App page; full sections
  say Full, never "Slot ahead"; "In P2 Y3" on Department activity and Sections by slot;
  Overview change-kind chips restored and Department activity in the Mini App; profile Entry
  year (derived, with an override) and storage note; plus the clipping, wrapping, label and
  caption fixes. Audit 0 findings on 192 frames; a2shot 274 shots pass. Frames and states
  regenerated (53 states; 4 new: entry year override, Mini App change chips and Department
  activity).
- 2026-12-14 (lead): B0 built. Published fields added: `summary.slotRecap[].seatsLeftDelta`,
  `summary.departments[code].seatsLeftDelta`, course-index `seatsLeftDelta` (row index 5) and
  `summary.seatMovements` (per-slot netted rows); Courses and Course pass
  `data-previous-manifest-url` only when the same term a year earlier is published. New models
  `priorTerm.mjs` and `seatMovement.mjs`; `watchStore.mjs` takes section targets. Handbook tags
  and tiers needed no new fields. The publication revision changed, so the next generation
  rebuilds archived terms (sizes checked on all six within budget). Merge commit: c0a7eca4.
- 2026-12-14 (lead): B1 built: new `tokens.css`, `base.css` and `kit.css` rebuilt from
  `evidence/mockup.html` (owner, 14 Dec: recreate the approved mockup, not a rejected
  version), shared header, slot strip, profile with Entry year, Theme, states and 404, IBM Plex
  with `cyrillic-ext` for Kazakh; `design-audit` moved into the browser suite with the 12 new
  checks, and the CSS scale lint rewritten. Owner, 14 Dec: rule 27 (phone chrome height) holds
  on Courses too, so the phone search shares a row with Theme and the term (measured 146 px
  collapsed, 255 px expanded). Real data the mockup did not model: merged year groups ("Y3+")
  span their columns in the phone slot table, deadlines drop the weekday ("Drop 26 Aug", as
  in the mockup's desktop strip) and the phone table sizes columns to content so a later-day
  time ("12/08 09:00") fits. Bot database schema v3 adds a nullable `bot_profile.entry_year`
  (Entry year override): deploying it needs the owner's authorization. Rendered cross-family
  review (Gemini) found 3 issues, all fixed.
- 2026-12-14 (owner, priority grid review: CEE 301 lists P1 Y3, P2 Y4, P3 Y5 but Year 5 got P2): "Explicit Y5 wins" -> a year-4 rule covers year 5+ only when no rule in the course names year 5 for the same cohort. Python (`first_matching_tier`, used by verdicts and forecast pools) and JS (`createPriorityLookup`) share it; CEE 301-style vectors added to `tests/fixtures/priorities/round_cases.json`. Own PR (bot verdicts change too).
- 2026-12-14 (owner, phone header screenshot): search underline "quite distant from the text" (44px input, border on the box) -> lead: the input keeps its 44px target but draws its 1px underline 3px under the text line; checked on every .search input (header, Courses filter, profile major) at 390 touch and 1440.
- 2026-12-14 (lead): B1 merged as ad59f885 (#140). B2 (Overview, Watching) and B3 (Courses) built by one worker in one PR, a deviation from one PR per slice: both pages share the mockup list table. Gemini rendered review: 5 findings fixed (Level Any, one-line phone titles, Courses phone search row, Department activity bars at 390, checkbox gap); its design-audit exemptions (.course-name/.prof-match/[data-search-copy], sr-only tables) judged legitimate.
- 2026-12-14 (lead): B4 built: Course page from the mockup, shared `renderRegistrationGraph` (components/registrationGraph.ts; Overview mounts it next), priority list as the owner-approved cohort x year grid (rule 37), which uses the same explicit-Y5 matcher as verdicts. Gemini rendered review: phone graph deadline labels, professors/sections tables at 390, rule 21 caption, permission-only verdict fixed. On the Courses list the star means a course-level watch; the Course page button reads "Watching" when any section is watched.
- 2026-12-15: B2 merged in #141 (`12485e27`), B3 in #142 (`db691bb1`), and B4 in #143 (`ef64a3e8`).
- 2026-12-15: Counts as fixes merged in #144 (`9ffbf8c9`). The picker uses the exact
  entry cohort and programme, groups requirements, Core Curriculum and electives, and
  counts distinct offered courses after other filters. Unconditional requirements take
  precedence over elective matches. Choice and conditional requirements stay distinct.
- 2026-12-15: B5 built. Owner: "remake the cards in the new style with the design guidance", which
  replaces "keep each card's layout and copy" in §3. Cards now follow the Course page: code and
  title, one status in words, a table by section type with bars (instead of the unlabelled seat
  cells), and the slot graph with round labels and a legend. Before the first slot the status is
  the opening time. `previews/root.png` is redrawn to match. Cards embed Plex Sans and are
  screenshots of HTML from Browser Run, not Satori. Owner, same day: "Astana time" appears
  nowhere, on cards or site. The fonts are imported from
  `frontend/node_modules`, because production installs only the frontend's packages.
  Removed: `layout.css`, `components.css`, `graph.css`, `legacy-tokens.css`, `design-shots`,
  `changeFilter.ts`, `chips.ts`, `kpi.ts`, `registerPanel.ts`, `seatStrip.ts`, the table
  enhancer, the migrated-page lists, and every selector and token those stylesheets defined
  (`--ink-2`, `--ink-3`, `--up`, `--down`, `--tint`, `--accent`, `--s-*`, `.t`, `.thb`, `.tag`,
  `.chg`, `.btn`, `.kf`, `.seg`, `.h2`, `.step-graph*`, `.graph-*`, `.register-*`,
  `.forecast-*`), plus `--tg-link` and `--tg-button`. 60 frames (10 pages, 3 widths, both
  themes) are identical before and after. Still open: the check under a real Telegram client,
  the ledger check (AC 13) and the owner's sign-off (AC 14).
