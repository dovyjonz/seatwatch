# Site redesign: spec

Status: ready-for-agent (phase A). Phase B (migration) is needs-info until the owner approves
the mockup at gate G. Target: ships with the Thu 17 Dec cutover (R13).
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

The mockup today covers four screens before opening (Overview, Courses, ANT 140 and
PHYS 162), with real data in `redesign/data/`. Some of its copy is hand-written, and it has
known kinks (§3, A4).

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
- **Hot files in phase B.** B1 owns every shared file: `frontend/src/ui/tokens.css`,
  `base.css`, the new component stylesheet, the shared components
  (`frontend/src/components/*.ts`), `base.html.jinja`, `website/templates.py` and
  `frontend/test/design-audit.spec.mjs`. B2–B4 touch only their page file, page template
  and page stylesheet. If one needs a shared change, it lands as its own small PR first.
  B2–B4 edit `browser-smoke.spec.mjs` and merge in order B2, B3, B4, rebasing each on the last.
- **Other production work.** The OVH VPS cutover is Fri 18 Dec. The redesign's fallback
  window (Fri 18 Dec 12:00) must not overlap it; the owner orders the two.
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
  | B1–B5 | `seatwatch-dashboard` (`frontend/`, read models, publication, Worker) |
  | B1 profile and B5 Mini App | `seatwatch-telegram` (deep links, Mini App API, profile sync) |
  | B5 preview cards | `cloudflare:workers-best-practices` and `cloudflare:wrangler` for `make worker-check` |
  | Phase B delivery | `spec-workflow:implement-spec` leads; `spec-workflow:ticket-reviewer` for each UI PR |
  | R13 cutover (not this spec's work) | `seatwatch-production` |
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
Decide any exception to the type rules here; for example, the mockup's `.brand` uses
`letter-spacing: .02em`. Record each exception in `design-rules.md` so B1's lint can allow it
by selector.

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

It also writes a PNG per frame, so it replaces `make design-shots` for comparisons.

Then fill in both references' audit tables and the `design-rules.md` checklist in `audit/`.
Gemini runs an independent rendered audit of the same frames: crops of every component,
both themes. Fix everything both find before the checkpoint.

**Gate G (docs PR, merged on its own).** Copy these into `evidence/`:

- the approved `mockup.html` and `data/`
- `feature-ledger.md`
- `design-rules.md`
- the audit script
- reference frames at 390, 768 and 1440 × light and dark for each phase, the Mini App and
  the unhappy states

Record the approved variants in §5. Update phase B below with the frames and any read-model
fields the mockup needs that do not exist yet. Set B1–B5 to ready-for-agent.

### Phase B: migration (needs-info until gate G)

Build new tokens and components fresh from the mockup and delete the old styles as each
consumer moves. Add no compatibility layer. Before asking for review, audit each PR's
generated site with `audit/run.mjs` and compare its frames with the gate G frames at the same
widths and in both themes. Record the merge commit of each B slice in Comments (Decision 10).

- **B1. Foundation, shell and shared components.** Build:
  - new `tokens.css`, a component stylesheet and base styles
  - the shared components: table row, section bar (`seatStrip.ts`), sparkline, step graph,
    heatmap, verdict block (`registerPanel.ts`), Watch toggle, tags and controls
  - header, nav, search, theme switch, profile and the slot strip
  - 404, loading, asset-failure and wrong-semester states
  - fonts: Plex Sans only (Latin, Latin-ext and Cyrillic, two weights). Drop EB Garamond and
    Plex Sans Condensed from `base.css`, the preloads in `website/templates.py`, the
    assertions in `viteBuild.test.mjs` and `tokens.test.mjs`, and `frontend/package.json`

  Move `audit/run.mjs` into the repo as `frontend/scripts/design-audit.mjs` with a
  `make design-audit SITE=<dir>` target, and add `frontend/test/design-audit.spec.mjs`, which
  runs the same checks under `make test-browser`. Rewrite `lint-css-scale.mjs` for the new
  scale. It rejects:
  - any font size outside the scale
  - a font weight other than the two chosen
  - `text-transform: uppercase`
  - positive `letter-spacing`, except selectors exempted in `design-rules.md`
  - transitions or animations on anything other than `transform` and `opacity`

  Until B5, the lint and the audit spec cover only the shared files and migrated pages, from
  an explicit list in each tool that each slice extends.
- **B2. Overview and Watching**, all three phases.
- **B3. Courses** (filters, table, phone layout).
- **B4. Course** (verdict, reasons, graph, sections, professors, heatmap, changes).
- **B5. Mini App, previews and cleanup.**
  - Check the Mini App under Telegram: theme on launch, resume and change, deep links and the
    watch API.
  - Restyle the Worker's `/preview/*` cards (`workers/site/src/card.ts`) to the new sans and
    tokens; the routes themselves do not change.
  - Delete every old CSS file, selector and token no longer used, and
    `frontend/scripts/design-shots.mjs` with its make target.
  - Remove the migrated-file lists, so the lint and the audit cover everything.
  - Check every ledger row in the built site.

B2, B3 and B4 run in parallel after B1 merges and merge in that order (§2). B5 runs last.

## 4. Build order

The owner needs to be available for one checkpoint a day. Times are Almaty time.

| When | Work | Leaves working |
| --- | --- | --- |
| Sun 13 Dec | A0, A1 → checkpoint 1 | confirmed ledger and rules |
| Mon 14 Dec | A2 and A3 → checkpoint 2 | approved layout and tokens |
| Tue 15 Dec, by 12:00 | A4, A5 → checkpoint 3; gate G PR | approved mockup, phase B ready |
| Tue 15 Dec, afternoon | B1 | new foundation on `main` |
| Wed 16 Dec | B2, B3 and B4 in parallel (E07 step 1 runs in the evening) | migrated pages on `main` |
| Thu 17 Dec, by 12:00 | B5; owner reviews the built site against the gate G frames | go/no-go for the cutover |
| Thu 17 Dec (fallback Fri 18 Dec 12:00) | R13 with E07, each step authorised by the owner | redesign in production |

Phase A must not slip past Tue 15 Dec 12:00. If it does, the owner chooses between cutting
phase A's scope (for example approving "after close" with fewer states) and Decision 10.

## 5. Decisions

| # | Question | Choice |
| --- | --- | --- |
| 1 | When does the redesign ship? | Before the Thu 17 Dec cutover, in full. **Owner, 12 Dec 2026** ("the parts are all here") |
| 2 | What does this spec cover? | The whole plan, with migration gated on mockup approval; the spec is updated in place at gate G. **Owner, 12 Dec 2026** |
| 3 | Who designs? | Opus 5.5 leads the design layers; Gemini runs independent rendered audits. *Assumed* for phase B: Opus for B1 and B4, Sol medium for B2, B3 and B5 cleanup, with an Opus review of each UI PR. |
| 4 | Install third-party skills? | Yes: `emilkowalski/skills`. **Owner, 12 Dec 2026** |
| 5 | Standing visual rules | The handoff's list: one hierarchy, no wasted space, light controls, one mark per meaning, no clipping, visible alignment, no slop tells, compact countdowns, phase-aware. **Owner, 1–12 Dec 2026** |
| 6 | Motion | Allowed only as a motivated move (§3, A4). **Owner, 12 Dec 2026** |
| 7 | Feature drops | None without the owner's explicit approval, recorded in the ledger and in Comments. **Owner, 12 Dec 2026** |
| 8 | Course verdict definition | The estimator's own (Decision 24 (3)) and the forecast file's `thresholds`, used everywhere. *Assumed*: the owner already approved it in the estimator spec, and one definition avoids a third. |
| 9 | Where phase A artefacts live | In `.scratch/round3/redesign/` during iteration; copied into `evidence/` at gate G. *Assumed*: a docs PR per change would cost a day. |
| 10 | Fallback if the built site is not approved by Fri 18 Dec 09:00 | Revert the B slices' merge commits on `main` in one PR (`git revert -m 1`, newest first), so `main` is the current feature-complete site plus any unrelated work (R33, docs). Cut over from that. Re-apply the redesign after the freeze (from Sun 24 Jan) by reverting the revert. *Assumed*: a half-migrated site must not ship, and `main` must stay deployable through the freeze. |
| 11 | Typeface | IBM Plex Sans only. The serif and condensed faces go. **Owner, 12 Dec 2026** (approved `mockup.html` over `mockup-serif.html`) |
| 12 | Old CSS | Replace it, don't consolidate it. *Assumed*: consolidating is what the rejected rounds did. |
| 13 | The design-consolidation spec and R25 | Closed by the PR that adds this spec: the folder is deleted and R25 is marked wontfix. *Assumed*: the handoff guardrail. |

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
10. None of the old stylesheet files remain. B5 records the removed selectors and tokens in
    Comments, and `rg` for each in `frontend/src/`, `src/seatwatch/website/` and
    `workers/site/src/` finds nothing. No EB Garamond or Plex Sans Condensed asset is in the
    generated site, and Cyrillic text renders in Plex Sans.
11. Unit tests show one verdict function for Course, Courses, Watching and the Mini App. It
    agrees with the estimator's definition on PHYS 162 and ANT 140 in a Spring 2027
    fixture.
12. A browser test with `prefers-reduced-motion: reduce` opens a disclosure, switches the
    heatmap term and changes a filter on each page. After each action,
    `document.getAnimations().length === 0`, and every element's computed
    `transitionDuration` and `animationDuration` is `0s`.
13. Every row in `feature-ledger.md` is marked verified in the built site, either by a
    named test or by a manual check with a date.
14. Captures of the built site at the gate G widths and themes sit side by side with the
    gate G frames, and the owner signs off in Comments.

## 8. Verification

- Phase A: `node .scratch/round3/redesign/audit/run.mjs .scratch/round3/redesign/mockup.html`,
  run from the main checkout. It loads the mockup from a `file://` URL, so no server is
  needed.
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
