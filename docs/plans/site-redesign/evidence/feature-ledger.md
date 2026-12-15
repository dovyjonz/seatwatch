# SeatWatch feature ledger

This ledger maps the current site, Telegram Mini App and share previews to their homes in the redesign. The section order and deeper entry points are proposals for checkpoint 1.

- **Depth.** 0 glance, 1 scan, 2 explain, 3 evidence.
- **Phase.** Before = before the first opening. During = registration open. After = closed or archived.
- **Status.** Kept retains a feature in its current area. Merged combines features and names the destination row. Moved changes its home or entry point. Owner-approved drop requires a recorded owner decision. Rows with a missing current implementation carry their reason.
- **Sources.** Bare issue numbers refer to website-redesign tickets. E-prefixed numbers refer to registration-estimator tickets. Code locations are relative to the repository root. Python module names in the data column are under the website package unless a different package is named.

## Page order per phase

The header carries navigation, search, profile and theme on each route. Only depth 0–1 content appears by default. Every depth 2–3 view has a direct entry point from that default view. For example, the Course verdict has separate Why, Priorities and Forecast links, and Sections by slot has direct Forecast and History tabs alongside its default section summary. The graph readout and data table have direct entries from the graph, and each section’s overflow link opens its change log directly.

| Page | Before | During | After |
| --- | --- | --- | --- |
| Overview | Slot strip → Watching → Seats taken by slot with named prior term → Slots so far with separately labelled historical recap → Section changes state | Slot strip → Slots so far and Section changes → Seats taken by slot and live seats-left caption → Watching → department activity disclosure | Ended strip → Seats taken by slot with prior comparison → final Slots so far → Watching with Full by → department activity disclosure |
| Courses | Slot strip → title and term switch → department list and filters → results with At your slot and Watch | Compact strip → title and term switch → department list and filters → results led by Seats left and slot gain → Watch | Ended strip → title and term switch → department list and filters → results led by Full by and prior sparklines → Watch |
| Course | Slot strip → head with term and Watch → verdict and time → Sections by slot → Professors entry → registration graph → Changes entry | Compact strip → head → verdict or live slot status → Sections by slot with seats left and the change in the current slot → registration graph → Changes entry → Professors entry | Ended strip → head → Full by and registration graph against last term → Sections by slot with a direct prior-term tab → Professors entry → Changes entry |
| Mini App | Telegram frame → slot strip → Watching with synced verdicts → historical context, recap and changes state. Courses and Course follow the before order above | Telegram frame → compact strip → Slots so far and Section changes → graph and seats left → synced Watching. Courses and Course follow the during order above | Telegram frame → ended strip → comparison graph and final recap → Watching with Full by or active-term link. Courses and Course follow the after order above |

## Feature ledger

### Shell

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Skip to main content | `src/seatwatch/website/templates/base.html.jinja:64` | Static anchor | Header | 0 | before/during/after | kept | 01 |
| 2 | SeatWatch wordmark links to term Overview | `src/seatwatch/website/templates/base.html.jinja:67` | templates.py semester_slug | Header | 0 | before/during/after | kept | code |
| 3 | Overview and Courses nav, current-page underline and aria-current | `src/seatwatch/website/templates/base.html.jinja:77` | templates.py design_page | Header | 0 | before/during/after | kept | 01 |
| 4 | Published-term menu with current term, chronological Fall/Spring/Summer order and focusout close | `src/seatwatch/website/templates/base.html.jinja:68`, `frontend/src/components/header.ts:44` | templates.py published_semesters | Header, term menu | 1 | before/during/after | dropped (owner 13 Dec, run/d-triage.md) | 01, 19 |
| 5 | Header search matches code, title or professor and filters live on Courses | `src/seatwatch/website/templates/base.html.jinja:86` | Query q and course index | Header on all pages | 0 | before/during/after | merged into the header search (owner 14 Dec) | 01, 08, rule 36 |
| 6 | Courses hides header search today | `src/seatwatch/website/templates/base.html.jinja:86` | templates.py design_page | Courses header | 0 | before/during/after | merged into the header search (owner 14 Dec) | 08, rule 36 |
| 7 | Exact-code search jumps to course, with filters on miss or request failure | `frontend/src/components/header.ts:59` | Manifest summary.courses and urlSlugs | Header, search | 0 | before/during/after | kept | 08 |
| 8 | Keyboard result list and selection | — | Manifest course index from course_index.py | Header, search | 1 | before/during/after | kept (seed item, not in code) | handoff seed |
| 9 | Theme System / Light / Dark, pressed state and persistence | `src/seatwatch/website/templates/base.html.jinja:81`, `frontend/src/components/header.ts:11` | localStorage seatwatch.theme | Header, theme | 0 | before/during/after | kept | 26 |
| 10 | Theme applies pre-paint, system color-scheme and light/dark theme-color metas | `src/seatwatch/website/templates/base.html.jinja:12`, `src/seatwatch/website/templates/theme-init.js.jinja:1` | System media query and saved preference | Header, theme | 0 | before/during/after | kept | 01, 26 |
| 11 | Theme sync on storage and history resume | `frontend/src/components/header.ts:30` | localStorage and pageshow | Header, theme | 0 | before/during/after | kept | code |
| 12 | Self-hosted Plex Sans, Plex Sans Condensed and EB Garamond | `frontend/src/ui/base.css:1` | Bundled font assets | Plex Sans only (header fonts); condensed and serif faces go | 1 | before/during/after | owner-approved drop of condensed and serif faces (Decision 11, owner 12 Dec 2026) | 01 |
| 13 | Responsive shell cap, gutters and no page overflow from 320 to 1920px | `frontend/src/ui/layout.css:1`, `frontend/src/ui/tokens.css:31` | Viewport | Shared page shell | 1 | before/during/after | kept | 01 |
| 14 | Header-only 120ms cross-document transition, reduced-motion opt-out | `frontend/src/ui/layout.css:177` | Motion preference | Header, page navigation | 1 | before/during/after | kept | 01 |
| 15 | Centered titles, controls and status text; clipping audit carried forward from issue 25 | `frontend/src/ui/components.css:1` | Shared styles and viewport | Shared page and section heads | 1 | before/during/after | dropped (owner 13 Dec, run/d-triage.md) | 19, 24, 25 |
| 16 | Polite atomic status announcements | `src/seatwatch/website/templates/base.html.jinja:97` | Action and load messages | Shared live status region | 0 | before/during/after | kept | 01, 14 |
| 17 | Shared table sorting, arrows, aria-sort and announcements | `frontend/src/components/table.ts:1` | Rendered cell sort values | Shared table headers | 1 | before/during/after | kept | 14, 20, 24 |
| 18 | Shared pressed buttons and term tabs | `src/seatwatch/website/templates/base.html.jinja:81` | Selected control value | Header and page controls | 1 | before/during/after | kept | 14 |
| 19 | Component gallery at /dev/gallery.html | — | Component examples named in issue 14 | Dev gallery | 1 | before/during/after | dropped (owner 13 Dec, checkpoint 1 #7: the mockup and audit replace it) | 14 |
| 20 | Legacy hash routes, modal and elective filter stay retired | — | Website redesign Decision 6 and issue 12 cleanup | Current page routes and handbook filters | 1 | before/during/after | kept (retirement already shipped) | 12, 32 |

### Strip

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 21 | Chronological milestones, one equal-width cell per slot or deadline | `frontend/src/components/slotStrip.ts:63` | aggregates.py summary.milestones | Slot strip | 0 | before/during/after | kept | 14, 18, 20 |
| 22 | Drop and Close deadline labels | `frontend/src/components/slotStrip.ts:90` | aggregates.py summary.milestones[].kind/label | Slot strip | 0 | before/during/after | kept | 18, 20, 21 |
| 23 | Hidden underscore milestones stay out of strip, graph, heatmap and recap | `src/seatwatch/website/config.py:131` | Published milestone visibility, raw scheduler settings | Shared milestone displays | 0 | before/during/after | kept | 22 |
| 24 | Slot group, round boundary, date on day change and unbroken times | `frontend/src/components/slotStrip.ts:77` | summary.milestones[].time/round/group | Slot strip | 0 | before/during/after | kept | 14, 19, 24 |
| 25 | Four-milestone phone window follows current slot, starts first and ends last | `frontend/src/components/slotStrip.ts:59`, `frontend/src/model/slots.mjs:130` | summary.milestones and phase | Slot strip, phone | 0 | before/during/after | dropped (owner 13 Dec, run/d-triage.md) | 09, 14 |
| 26 | Expand full timetable beside compact strip | — | summary.milestones | Slot strip, All slots | 1 | before/during/after | kept (mockup interaction, absent from code) | handoff seed |
| 27 | Past cells muted, N full when captured | `frontend/src/components/slotStrip.ts:94` | aggregates.py summary.slotRecap[].filled | Slot strip | 0 | during/after | part dropped (owner 13 Dec, run/d-triage.md) | 14, 20 |
| 28 | Current cell emphasized, aria-current and open, N full | `frontend/src/components/slotStrip.ts:100` | aggregates.py summary.totals.fullSections | Slot strip | 0 | during | part dropped (owner 13 Dec, run/d-triage.md) | 14, 20 |
| 29 | Next slot countdown and initial opening countdown | `frontend/src/components/slotStrip.ts:102`, `frontend/src/model/format.mjs:57` | summary.milestones[].time and browser clock | Slot strip | 0 | before/during | part dropped (owner 13 Dec, run/d-triage.md) | 14, 20, 26 |
| 30 | Term and Astana clock/date, build time before opening, Ended after close | `frontend/src/components/slotStrip.ts:36` | summary.semester/asOf and current time | Slot strip | 0 | before/during/after | part dropped (owner 13 Dec, run/d-triage.md) | 09, 14 |
| 31 | All slots completed after close | `frontend/src/components/slotStrip.ts:94` | summary.termEnd and is_latest | Slot strip | 0 | after | dropped (owner 13 Dec, run/d-triage.md) | 09, 14 |
| 32 | Year highlight across site, specific per-course outline | `frontend/src/components/slotStrip.ts:129` | Profile, priority resolution and overrides | Slot strip | 0 | before/during/after | kept | 29, E06 |
| 33 | Visible You marker alongside the highlight | — | Same slot selection as outline | Slot strip | 0 | before/during/after | kept (seed item, outline exists, text absent) | handoff seed |
| 34 | Live stale notice, Data as of and registrar update explanation | `frontend/src/components/slotStrip.ts:122`, `frontend/src/model/slots.mjs:58` | summary.asOf/openSlotIndex and previous-manifest fallback | Below slot strip | 0 | during | kept | 09, 14 |

### Profile

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 35 | Profile trigger with year/program, year only, Undeclared or setup prompt | `frontend/src/components/profileControl.ts:226`, `frontend/src/model/profile.mjs:63` | seatwatch.profile and Mini App profile API | Header, profile | 0 | before/during/after | moved | 07, 20, 29, E06 |
| 36 | Year Y1 to Y5+, major by school, Undeclared and relevant entry year (derived from Year, overridable for academic leave; owner 14 Dec) | `frontend/src/components/profileControl.ts:57` | priorities.py programs and handbook year mapping | Header, profile dialog | 1 | before/during/after | kept | 29, E06 |
| 37 | Program list falls back to latest term with programs | `frontend/src/components/profileControl.ts:16` | priorities.py programs | Header, profile dialog | 1 | before/during/after | kept | code |
| 38 | Profile storage and purpose note, browser or Telegram | `frontend/src/components/profileControl.ts:97` | Store kind | Header, profile dialog | 1 | before/during/after | kept | 29, E06 |
| 39 | Save, Clear, Cancel, Saving message and disabled close while saving | `frontend/src/components/profileControl.ts:111` | Local profile or PUT /miniapp/profile, Clear sends null | Header, profile dialog | 1 | before/during/after | kept | 29, E06 |
| 40 | Save error, restored focus and resume refresh announcement | `frontend/src/components/profileControl.ts:134`, `frontend/src/components/profileControl.ts:189`, `frontend/src/components/profileControl.ts:235` | Mini App API and opener | Header, profile dialog | 1 | before/during/after | kept | E06 |
| 41 | Browse other program with entry year, Apply and Use my profile | `frontend/src/components/profileControl.ts:195` | tags.json programs by year | Courses, Counts as dialog | 1 | before/during/after | kept | 32 |

### Overview

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 42 | Hidden registration h1 | `src/seatwatch/website/templates/semester.html.jinja:5` | templates.py semester name | Overview, page heading | 0 | before/during/after | kept | 09 |
| 43 | Seats taken by slot heading and capacity context | `src/seatwatch/website/templates/semester.html.jinja:18`, `frontend/src/pages/overview.ts:113` | aggregates.py summary.semesterHistory/capacity | Overview, Seats taken by slot | 1 | before/during/after | kept | 05, 09 |
| 44 | So far: seats left, percent taken, at end and gain since slot | `frontend/src/pages/overview.ts:77` | aggregates.py summary.totals and milestone totalsAt | Overview, Seats taken by slot caption | 0 | before/during/after | merged into #43 | 02, 09 |
| 45 | So far: full sections of total, since-slot gain and end caption | `frontend/src/pages/overview.ts:85` | aggregates.py summary.totals and fullSectionsAt | Overview, Seats taken by slot caption | 0 | before/during/after | merged into #43 | 02, 09 |
| 46 | Phone two-column totals | `frontend/src/ui/pages/overview.css:1` | summary.totals and viewport | Overview, Seats taken by slot caption | 0 | before/during/after | merged into #43 | 09 |
| 47 | Taken SVG step line and area, capacity line and legend | `frontend/src/components/stepGraph.ts:121`, `frontend/src/components/stepGraph.ts:319` | aggregates.py summary.semesterHistory | Overview, Seats taken by slot | 1 | before/during/after | part dropped (owner 13 Dec, run/d-triage.md) | 05, 09 |
| 48 | Previous same-season grey step line mapped to slots and scaled to current capacity | `frontend/src/pages/overview.ts:113`, `frontend/src/model/graphScale.mjs:229` | Previous manifest summary.semesterHistory | Overview, Seats taken by slot | 1 | before/during/after | kept | 05, 09 |
| 49 | Before opening shows No seats taken yet and may show named historical series | `frontend/src/components/stepGraph.ts:349`, `frontend/src/pages/overview.ts:113` | Milestone clock and previous summary | Overview, Seats taken by slot | 1 | before | moved | 09 |
| 50 | Slots so far heading and Seats taken label | `frontend/src/components/slotRecap.ts:18` | aggregates.py summary.slotRecap | Overview, Slots so far | 1 | before/during/after | kept | 17 |
| 51 | Recap Slot / Taken / Filled, signed counts and sortable headers | `frontend/src/components/slotRecap.ts:31` | aggregates.py summary.slotRecap | Overview, Slots so far | 1 | during/after | part dropped (sort; owner 13 Dec, chronological list) | 02, 17, 20, 23, 24 |
| 52 | Recap Drop row, no Close row and terms without deadlines | `src/seatwatch/website/aggregates.py:160`, `frontend/src/components/slotRecap.ts:31` | summary.slotRecap and deadline milestones | Overview, Slots so far | 1 | during/after | kept | 21, 23 |
| 53 | Recap open row highlighted with +N so far, historical round/group labels | `frontend/src/components/slotRecap.ts:40` | Milestones and recap counts | Overview, Slots so far | 1 | during/after | kept | 17 |
| 54 | Recap empty statements, opening time or no activity recorded | `frontend/src/components/slotRecap.ts:21` | First milestone and recap rows | Overview, Slots so far | 1 | before/during/after | kept | 17 |
| 55 | Section changes heading today or dated, Seats caption, hidden after close | `frontend/src/pages/overview.ts:41`, `frontend/src/components/sectionChanges.ts:13` | aggregates.py dayWindow | Overview, Section changes | 1 | before/during/after | kept | 17, 24 |
| 56 | Activity table Time / Course and section / Change / Seats, grouped newest first | `frontend/src/components/sectionChanges.ts:17` | events.py recentEvents and timestamps | Overview, Section changes | 1 | during | kept | 03, 17, 24 |
| 57 | Course and section links from activity | `frontend/src/components/sectionChanges.ts:38` | summary.urlSlugs and event section | Overview, Section changes | 1 | during | kept | code |
| 58 | Activity wording: raised, cut with overage, reverted, added, removed, moved, replaced, changed type, assigned/replaced/removed professor, co-teacher edits and cap batch | `frontend/src/model/eventText.mjs:108`, `frontend/src/model/eventText.mjs:290` | events.py classified kinds and sectionTypeNames | Overview, Section changes | 1 | during | kept | 03, 15, 18, 19, 23 |
| 59 | Activity shows five rows per observation, time-prefixed +N more | `frontend/src/components/sectionChanges.ts:65` | events.py grouped changes | Overview, Section changes | 1 | during | kept | 17 |
| 60 | Activity before opening or no changes statement | `frontend/src/components/sectionChanges.ts:74` | First milestone and recentEvents | Overview, Section changes | 1 | before/during | kept | 17 |
| 61 | Show change filters with per-kind counts, professor assigned off initially | `frontend/src/components/changeFilter.ts:1`, `frontend/src/model/changeFilter.mjs:1` | recentEvents, seatwatch.changeKinds | Overview, Section changes | 1 | during | kept | 27 |
| 62 | Departments activity table, hidden before opening | `frontend/src/pages/overview.ts:60`, `frontend/src/components/departments.ts:31` | aggregates.py summary.departments | Overview, department activity disclosure below Slots so far | 2 | during/after | moved | 02, 17, 20, 24 |
| 63 | All first and department links open filtered Courses | `frontend/src/components/departments.ts:58` | summary.totals/departments and query d | Overview, department activity and Courses, department list | 2 | during/after | kept | 17, 24 |
| 64 | Department fill %, accessible bar, spark, full count, left and live gain | `frontend/src/components/departments.ts:81` | aggregates.py summary.departments spark/atSlotStart | Overview, department activity | 2 | during/after | part dropped (owner 13 Dec, run/d-triage.md) | 05, 17, 18, 23, 24, 27 |
| 65 | Historical Departments, % of seats taken heading and at close caption | — | aggregates.py summary.departments and phase | Overview, department activity | 2 | during/after | kept (ticket copy absent; current table caption differs) | 20, 24, 27 |
| 66 | Earlier First 5 min and Rest recap columns and captions stay retired | — | Issue 23 removed first-five-minute fields | Overview, Slots so far and Courses, results caption | 1 | before/during/after | kept (retirement already shipped) | 02, 18, 20, 23 |
| 67 | Earlier reopened churn rows, sentence and marks stay retired; capacity increase uses cap raised | `frontend/src/model/eventText.mjs:108` | events.py classifies capRaised; issue 23 removed reopen output | Overview and Course, changes | 1 | before/during/after | kept | 03, 17, 18, 20, 23 |
| 68 | Earlier department tiles and A–Z / Fill / Since toolbar became header sorts | `frontend/src/components/departments.ts:31` | summary.departments and table sort | Overview, department activity | 2 | during/after | kept | 17, 20, 24, 27 |

### Watching

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 69 | Watching heading and browser or Telegram save caption | `frontend/src/components/watching.ts:275` | Watch store kind | Overview, Watching | 0 | before/during/after | kept | 10 |
| 70 | Watch count, including N watches on grouped rows and N in bulk copy | `frontend/src/components/watching.ts:42`, `frontend/src/components/watching.ts:232` | Watch store grouped entries and codes | Overview, Watching caption and rows | 0 | before/during/after | kept | 10 |
| 71 | Empty prompt and Courses link | `frontend/src/components/watching.ts:310` | Watch store count | Overview, Watching | 0 | before/during/after | kept | 10, 19 |
| 72 | Loading watched courses or Loading Telegram watches | `frontend/src/components/watching.ts:299`, `frontend/src/components/watching.ts:322` | course_index.py course index and GET /watches | Overview, Watching | 0 | before/during/after | kept | code |
| 73 | Watch sync error above table and live announcement | `frontend/src/components/watching.ts:297` | Watch store error | Overview, Watching | 0 | before/during/after | kept | code |
| 74 | Watch index failure with Reload | `frontend/src/components/watching.ts:319` | Course-index request failure | Overview, Watching | 0 | before/during/after | kept | 14 |
| 75 | Course link, title tooltip and grouped section labels | `frontend/src/components/watching.ts:161` | summary.courses and watch.section | Overview, Watching rows | 1 | before/during/after | part dropped (owner 13 Dec, run/d-triage.md) | 10 |
| 76 | Seat-strip by type and N of M open, tooltips and named bars | `frontend/src/components/watching.ts:176`, `frontend/src/components/seatStrip.ts:23` | course_index.py courses[].sections | Overview, Watching rows | 1 | before/during/after | kept | 10, 14 |
| 77 | Live chips and +N more, wide and phone wording | `frontend/src/components/watching.ts:170`, `frontend/src/model/eventText.mjs:233` | events.py course-index chips | Overview, Watching rows | 1 | during | kept | 03, 04, 15, 23 |
| 78 | Sparkline of slot fill with accessible percentages | `frontend/src/components/watching.ts:196` | course_index.py spark | Overview, Watching rows, Seats taken for the viewed term (none in the forecast view; Decision 15, owner 14 Dec) | 1 | before/during/after | moved | 04, 05, 23, 27 |
| 79 | Seats left, limiting type and capacity deltas | `frontend/src/components/watching.ts:205` | aggregates.py course.left/limitingType and course_index.py capDeltas | Overview, Watching rows | 1 | before/during/after | kept | code |
| 80 | Personal slot, override star and verdict for web watches | `frontend/src/components/watching.ts:213`, `frontend/src/components/registerPanel.ts:60` | priorities.py, overrides and forecast | Overview, Watching rows, At your slot | 0 | before/during | kept | 29, 30 |
| 81 | Telegram verdict, slot and usually fills by | `frontend/src/components/watching.ts:84` | GET /miniapp/watches forecasts from subscriptions/forecasts.py | Mini App Overview, Watching rows | 0 | before/during | kept | E05, E06 |
| 82 | Telegram Why this verdict, reasons and source date | `frontend/src/components/watching.ts:84` | GET /miniapp/watches forecasts from subscriptions/forecasts.py | Mini App Overview, Watching, row disclosure | 2 | before/during | kept | E05, E06 |
| 83 | Forecast date and How the forecast works footer when verdicts exist | `frontend/src/components/watching.ts:249`, `frontend/src/components/registerPanel.ts:42` | forecast builtAt/asOf | Overview, Watching caption link | 3 | before/during | kept | 30, E03, E09 |
| 84 | Live gain and historical Full by / never | `frontend/src/components/watching.ts:222` | aggregates.py atSlotStart/fullBy | Overview, Watching rows | 1 | during/after | kept | code |
| 85 | Open / Few left / Full / Gone seat status | `frontend/src/model/status.mjs:1`, `frontend/src/components/watching.ts:232` | aggregates.py course.left/capacity/section count | Overview, Watching rows | 1 | before/during/after | kept | code |
| 86 | Remove × with accessible Stop watching label and grouped watch count | `frontend/src/components/watching.ts:232` | Watch store mutation | Overview, Watching rows | 0 | before/during/after | kept | 10, 24 |
| 87 | Sortable Watching with sort and focus restoration after refresh | `frontend/src/components/watching.ts:240`, `frontend/src/components/watching.ts:343` | Rendered row values and watch updates | Overview, Watching headers | 1 | before/during/after | kept | 20, 24 |
| 88 | Copy for bot or Copy N for bot and Copied / Copy failed feedback | `frontend/src/components/watching.ts:42` | telegramImport.mjs sorted /import payload | Overview, Watching caption | 1 | before/during/after | kept | 10, 24 |
| 89 | Web-local watches persist and filter to term codes | `frontend/src/model/watchStore.mjs:27` | localStorage courseBookmarks and summary.courses | Overview, Watching | 0 | before/during/after | kept | 14 |
| 90 | Import into Telegram with /import receipt and confirm | `src/seatwatch/subscriptions/interactions.py:185`, `src/seatwatch/subscriptions/interactions.py:775`, `src/seatwatch/subscriptions/interactions.py:824` | Clipboard text and bot watch store | Telegram bot, import flow linked from Watching | 1 | before/during/after | kept | 10, handoff seed |
| 91 | Wrong-term Telegram watches link to active term or explain data unavailable | `frontend/src/components/watching.ts:300` | GET /miniapp/watches active semester | Mini App Overview, Watching | 0 | before/during/after | kept | 10 |

### Courses filters

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 92 | Page title and term tabs in chronological order, selected term in URL | `frontend/src/pages/courses.ts:389`, `frontend/src/pages/courses.ts:562` | templates.py published_semesters and manifest URL | Courses, page head | 0 | before/during/after | kept | 08, 19 |
| 93 | Term switching resets gain sort to code and clears missing department | `frontend/src/model/coursesFilter.mjs:46`, `frontend/src/pages/courses.ts:443` | Query state and summary.departments | Courses, page head | 1 | before/during/after | kept | code |
| 94 | Department filter list with All first, fill and pressed selection | `frontend/src/pages/courses.ts:191` | aggregates.py summary.departments/totals | Courses, left department list | 1 | before/during/after | kept | 08, 24 |
| 95 | Phone Department native select | `src/seatwatch/website/templates/courses.html.jinja:23`, `frontend/src/pages/courses.ts:191` | aggregates.py summary.departments | Courses, filter row | 1 | before/during/after | kept | 08 |
| 96 | Text filter matches code/title/professor, ignores diacritics and case, updates on input | `frontend/src/pages/courses.ts:360`, `frontend/src/model/coursesFilter.mjs:13` | Course index plus summary title | Courses header | 0 | before/during/after | merged into the header search (owner 14 Dec) | 08, rule 36 |
| 97 | Level Any / 100 / 200 / 300 / 400 / 500+ | `frontend/src/pages/courses.ts:184`, `frontend/src/model/coursesFilter.mjs:76` | course_index.py level | Courses, filter row | 1 | before/during/after | kept | 08 |
| 98 | Section-type filter controls | — | course_index.py courses[].sections and summary.sectionTypeNames | Courses, filter row | 1 | before/during/after | dropped (owner 13 Dec: "useless filter") | handoff seed |
| 99 | Counts as program-specific tag choices and Any | `frontend/src/pages/courses.ts:474` | manifest tags and handbookTags.mjs program scope | Courses, filter row | 1 | before/during/after | kept | 31, 32, 33 |
| 100 | Counts as prompts: Set your year and major, No tags for your profile, Other program, Set profile | `frontend/src/pages/courses.ts:473`, `frontend/src/pages/courses.ts:511` | Profile and available handbook categories | Courses, filter row | 1 | before/during/after | kept | 32 |
| 101 | Handbook cohort years, including proposed 2021–24 tables and existing 2025–26 | `frontend/src/model/handbookTags.mjs:3` | Tags blob profileYears/profileMap/programs | Courses, Counts as and Browse another program | 1 | before/during/after | kept | 31, 32, 33 |
| 102 | My slot Any / Open to me / P1 / up to P2 | `src/seatwatch/website/templates/courses.html.jinja:39`, `frontend/src/model/coursesFilter.mjs:61` | priorities.py per-course registration result | Courses, filter row | 1 | before/during | kept | 29 |
| 103 | Likely open at my slot toggle, visible with priorities and forecasts | `frontend/src/pages/courses.ts:434`, `frontend/src/model/coursesFilter.mjs:73` | Course verdict from forecast JSON and priorities | Courses, filter row | 1 | before/during | kept | 30, E03 |
| 104 | With seats toggle filters on seats left | `frontend/src/model/coursesFilter.mjs:77` | summary.courses[].left | Courses, filter row | 1 | before/during/after | kept | 08 |
| 105 | URL round-trip d/q/level/seats/sort/term/slot/likely/tag/tagProgram, defaults omitted and stale values reset | `frontend/src/pages/courses.ts:161`, `frontend/src/model/coursesFilter.mjs:18` | URL query and selected term data | Courses, filters and sort | 1 | before/during/after | kept | 08, 29, 30, 32 |
| 106 | Clear filters resets list filters and refocuses query | `frontend/src/pages/courses.ts:369` | Local filter state | Courses, filter row and empty state | 1 | before/during/after | kept | 08 |
| 107 | Results count, department qualifier and polite count announcement | `frontend/src/pages/courses.ts:316`, `frontend/src/pages/courses.ts:345` | Filtered course list | Courses, results heading | 1 | before/during/after | kept | 08 |
| 108 | Empty results: no course matches query/department, counts as tag, or likely open | `frontend/src/pages/courses.ts:317` | Filtered course list | Courses, table empty state | 1 | before/during/after | kept | 08, 30, 32 |
| 109 | Forecast provenance link and How the forecast works | `frontend/src/pages/courses.ts:436`, `frontend/src/components/registerPanel.ts:42` | forecast build.py builtAt and live.py asOf.snapshotAt | Courses, results caption link | 3 | before/during | kept | 30, E03, E09 |

### Courses table

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 110 | Course code link, muted title and full-name tooltip | `frontend/src/pages/courses.ts:213` | summary.courses and urlSlugs | Courses, table, Course | 1 | before/during/after | dropped (owner 13 Dec, run/d-triage.md) | 08, 24 |
| 111 | Sections seat strip, grouped Lec/Rec/Lab with cell seat tooltip and full fill | `frontend/src/pages/courses.ts:221`, `frontend/src/components/seatStrip.ts:23` | course_index.py sections and summary.sectionTypeNames | Courses, table, Sections | 1 | before/during/after | kept | 04, 08, 10, 14, 19 |
| 112 | Professor list with tooltip, currently wide only | `frontend/src/pages/courses.ts:258` | Course instructors | Courses: professor search match (row 96); full list on Course, Professors | 1 | before/during/after | merged (no Professors column in the CP2–CP3 approved Courses layout, owner 14 Dec) | code |
| 113 | Sparkline: slot points, last-point marker, ticks if six pixels apart, percentages and empty before P1 | `frontend/src/pages/courses.ts:230`, `frontend/src/components/sparkline.ts:1` | course_index.py spark | Courses, table, Seats taken for the viewed term (none in the forecast view; Decision 15, owner 14 Dec) | 1 | before/during/after | moved | 04, 05, 18, 23, 27 |
| 114 | Seats left with limiting type and net capacity deltas | `frontend/src/pages/courses.ts:239` | summary.courses left/limitingType and course_index.py capDeltas | Courses, table, Seats left | 1 | before/during/after | kept | code |
| 115 | Section status Open / Few left / Full | `frontend/src/model/status.mjs:1`, `frontend/src/pages/courses.ts:258` | summary.courses left/capacity | Courses, table, Seats left | 1 | before/during/after | kept | code |
| 116 | Slot badge, actual time, override star, perm / not listed / ? and labels | `frontend/src/components/registerPanel.ts:60`, `frontend/src/pages/courses.ts:483` | priorities.py courses, profile and overrides | Courses, table, At your slot | 0 | before/during | kept | 29 |
| 117 | Forecast verdict with no tag when unavailable; permission or not-listed eligibility remains visible where supplied | `frontend/src/components/registerPanel.ts:35`, `frontend/src/pages/courses.ts:483` | forecast JSON, priorities and live availability | Courses, table, At your slot | 0 | before/during | kept | 30, E03 |
| 118 | Watch or Watching toggle, accessible name with code and Mini App eligibility | `frontend/src/components/watchToggle.ts:1`, `frontend/src/components/miniapp.ts:153` | Watch store | Courses, table, Watch star | 0 | before/during/after | moved | 08, 24 |
| 119 | Live gain since open slot or after-close Full by / never, hidden before | `frontend/src/model/slots.mjs:74`, `frontend/src/pages/courses.ts:247` | aggregates.py course.atSlotStart/fullBy | Courses, table, Seats left or Full by by phase | 1 | before/during/after | kept | 08, 23 |
| 120 | Department grouping when sorted by code without selected department | `frontend/src/pages/courses.ts:275` | summary.departments and active sort | Courses, table groups | 1 | before/during/after | kept | 08 |
| 121 | Department group fill and X/Y sections full | `frontend/src/pages/courses.ts:275` | summary.departments enrolled/capacity/fullSections/sections | Courses, table group caption | 1 | before/during/after | kept | 08 |
| 122 | Column sorts Course, At your slot, Seats left, In {slot}, Sections, Seats taken, Full by, Watch (as shown per phase); missing last and ties by code | `frontend/src/model/coursesFilter.mjs:9`, `frontend/src/pages/courses.ts:286` | Course row sort values | Courses, table headers | 1 | before/during/after | kept (columns as in the approved layout) | 08, 20, 24 |
| 123 | Watch updates re-sort only on Watch sort | `frontend/src/pages/courses.ts:550` | Watch store and active sort | Courses, table, Watch | 1 | before/during/after | kept | code |
| 124 | Show N more in batches of 60, focus first newly visible course | `frontend/src/pages/courses.ts:324`, `frontend/src/pages/courses.ts:375` | Filtered rows | Courses, table footer | 1 | before/during/after | kept | 08 |
| 125 | Phone reflow with visible headers only, slot below seats left and narrow detail handling | `frontend/src/ui/components.css:284`, `frontend/src/ui/pages/courses.css:122` | Viewport and row values | Courses, table, phone | 1 | before/during/after | kept | 24 |
| 126 | Courses KPI count and N with seats, at end if closed | `frontend/src/pages/courses.ts:80` | aggregates.py summary.totals.courses/coursesWithSeats | Courses, results caption | 1 | before/during/after | merged into #107 | 08 |
| 127 | Sections full KPI, at end or added in slot | `frontend/src/pages/courses.ts:83` | summary.totals.fullSections/sections and milestone.fullSectionsAt | Courses, results caption | 1 | before/during/after | merged into #107 | 08 |
| 128 | Seats-left KPI and total capacity | `frontend/src/pages/courses.ts:87` | summary.totals.capacity/enrolled | Courses, results caption | 1 | before/during/after | merged into #107 | 08 |
| 129 | Taken in current slot KPI, dash if unavailable | `frontend/src/pages/courses.ts:92` | milestone.totalsAt.enrolled and summary.totals | Courses, results caption | 1 | during | merged into #107 | 08 |
| 130 | Full before Y1 P1 KPI and explanatory caption | `frontend/src/pages/courses.ts:97` | summary.courses[].fullBy and first Y1 slot | Courses, results caption | 1 | after | dropped (owner 13 Dec, run/d-triage.md) | 08 |

### Course head+verdict

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 131 | Breadcrumb Courses / department follows selected term | `frontend/src/pages/course.ts:739` | summary course department and selected term | Course, head | 1 | before/during/after | kept | 06 |
| 132 | Code and title, Open / Few left / Full, Gone when all sections removed | `frontend/src/pages/course.ts:733` | summary.courses left/capacity and department-detail sections | Course, head | 0 | before/during/after | kept | 06, 19 |
| 133 | Course heading and term/Watch controls aligned on desktop, stacked on phone | `frontend/src/ui/layout.css:23`, `src/seatwatch/website/templates/course.html.jinja:9` | Viewport and title/term controls | Course, head | 1 | before/during/after | kept | 19 |
| 134 | Term switch route term and previous same-season term, pressed state and ?term= | `src/seatwatch/website/templates/course.html.jinja:22`, `frontend/src/pages/course.ts:610` | templates.py previous_term and manifest URL | Course, head | 0 | before/during/after | kept | 06 |
| 135 | Watch / Watching with term-scoped store | `frontend/src/pages/course.ts:741` | Browser or Telegram watch store | Course, head, Watch | 0 | before/during/after | kept | 06, 24 |
| 136 | Counts as tag chips below title when available | `frontend/src/pages/course.ts:647` | Handbook tags for profile/cohort | Course, head | 1 | before/during/after | kept | 32 |
| 137 | Verdict headline Likely open / Risky / Likely full / Permission only / Your slot has opened | `frontend/src/components/registerPanel.ts:84`, `frontend/src/pages/course.ts:701` | forecast sections/probabilities/thresholds and live seats | Course, verdict | 0 | before/during | kept | 30, E03 |
| 138 | Not open to you / Not in the priority list and full now fallback | `frontend/src/components/registerPanel.ts:91`, `frontend/src/model/priority.mjs:1` | Priorities lookup and current seats | Course, verdict | 0 | before/during | kept | 29, 30 |
| 139 | Your slot label, Astana time, countdown, open now or opened date/time | `frontend/src/components/registerPanel.ts:111` | Resolved priority slot and milestones | Course, verdict | 0 | before/during | kept | 29, 30 |
| 140 | Set your year and major to see your slot | `frontend/src/components/registerPanel.ts:112` | Profile absent | Course, verdict, profile link | 0 | before/during | kept | 29 |
| 141 | Spread as X of Y sections at slot, sorted by best verdict | `frontend/src/components/registerPanel.ts:109`, `frontend/src/model/registrationForecast.mjs:29` | Forecasted non-full limiting sections | Course, verdict summary | 1 | before/during | kept | 30 |
| 142 | Usually has seats / often full by your slot / open at your slot then fills / usually fills by X | `frontend/src/components/registerPanel.ts:121`, `frontend/src/model/forecast.mjs:187` | forecast fillsBy threshold and predicted series | Course, verdict summary | 1 | before/during | kept | 30 |
| 143 | Up to three reasons: live fill, prior result or new-course proxy, seats vs last term, prior demand or none, priority change, professor fill history | `frontend/src/components/registerPanel.ts:126`, `frontend/src/model/forecast.mjs:228` | forecast reasons/live/tiersChanged and current capacity | Course, verdict, Why disclosure | 2 | before/during | kept | 30, E09 |
| 144 | Why P1/P2/P3, matched priority tier and source wording | `frontend/src/components/registerPanel.ts:138` | priorities rawTiers/tiers and registration match | Course, verdict, Why disclosure | 2 | before/during | kept | 29 |
| 145 | Not right? Set your round options P1/P2/P3/Permission/Not open | `frontend/src/components/registerPanel.ts:143` | seatwatch.overrides per term and course | Course, verdict, override disclosure | 2 | before/during | kept | 29 |
| 146 | Set by you and Reset, restore focus on change | `frontend/src/components/registerPanel.ts:143`, `frontend/src/components/registerPanel.ts:189` | seatwatch.overrides | Course, verdict, override disclosure | 2 | before/during | kept | 29 |
| 147 | Priorities as of date and Who registers when including eligible tiers for Not open to you | `frontend/src/components/registerPanel.ts:168` | priorities fetchedAt and raw tiers | Course, verdict, priorities disclosure | 3 | before/during | kept | 29 |
| 148 | Forecast from or Updated date opens explanation of labels and freshness | `frontend/src/components/registerPanel.ts:42`, `frontend/src/components/registerPanel.ts:180` | forecast build.py builtAt and live.py asOf.snapshotAt | Course, verdict, forecast disclosure | 3 | before/during | kept | 30, E03, E09 |
| 149 | Priority list updated since forecast and stale demand suppressed | `frontend/src/components/registerPanel.ts:184`, `frontend/src/model/forecast.mjs:202` | forecast tiersChanged from publication digest comparison | Course, verdict | 1 | before/during | kept | 30 |
| 150 | Profile and override redraw verdict, strip, sections predictions and heatmap selection | `frontend/src/pages/course.ts:658`, `frontend/src/pages/course.ts:701` | Profile and per-course priority lookup | Course, verdict and shared controls | 0 | before/during | kept | 29, E06 |
| 151 | Registration UI absent without priorities, or after close | `frontend/src/pages/course.ts:701`, `frontend/src/pages/courses.ts:433` | Manifest priorities and phase | Course, verdict and Courses, filter/table | 0 | before/during/after | kept | 29 |
| 152 | Requisites excluded from priority display | `frontend/src/components/registerPanel.ts:168` | Priority tiers and owner Decision 39 | Course, verdict, priorities disclosure | 3 | before/during/after | kept | 29 |
| 153 | Course Sections strip, N of M open or at end | `frontend/src/pages/course.ts:74` | Department detail sections and summary | Course, Sections by slot caption | 1 | before/during/after | merged into #158 | 06 |
| 154 | Seats left of capacity, at end, limiting type or all sections removed | `frontend/src/pages/course.ts:89` | summary.courses left/capacity/limitingType | Course, Sections by slot caption | 0 | before/during/after | merged into #158 | 06 |
| 155 | Percent taken with current-slot gain caption | `frontend/src/pages/course.ts:110` | summary.courses enrolled/capacity/atSlotStart | Course, Sections by slot caption | 1 | before/during | merged into #158 | 06 |
| 156 | Full by every section after close | `frontend/src/pages/course.ts:99` | summary.courses fullBy | Course, historical comparison caption | 0 | after | merged into #188 | 06 |
| 157 | Changes count with removed and new professor totals | `frontend/src/pages/course.ts:104` | Department payload changes | Course, Changes caption | 1 | after | merged into #201 | 06 |

### Course sections/professors

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 158 | Sections by slot table with Sections now / at end framing | `frontend/src/pages/course.ts:160`, `frontend/src/components/heatmap.ts:29` | Department detail sections, histories and events | Course, Sections by slot | 1 | before/during/after | moved | 06, 07, 24 |
| 159 | Section code and normalized lecture, recitation, lab, other default order | `frontend/src/pages/course.ts:160`, `frontend/src/model/sectionTypes.mjs:1` | detail.s and summary.sectionTypeNames | Course, Sections by slot, Section | 1 | before/during/after | merged into #158 | 06, 19, 24 |
| 160 | Section professor and chips, cap up/down/revert, add/remove, move/replace, type, assignment/replacement/TBA/co-teacher | `frontend/src/pages/course.ts:160`, `frontend/src/model/eventText.mjs:108` | events.py classified changes and detail.s | Course, Sections by slot, Professor | 1 | before/during/after | merged into #158 | 03, 06, 15, 23 |
| 161 | Two section chips then +N more links directly to section changes | `frontend/src/pages/course.ts:160`, `frontend/src/components/chips.ts:17` | Section change list with section anchor | Course, Sections by slot, change link | 1 | before/during/after | merged into #158 | 06, 12, 16 |
| 162 | Per-section taken bar, enrollment/capacity, sparkline and left | `frontend/src/pages/course.ts:160` | detail.s[].ce/cc/h and fill% | Course, Sections by slot, Seats | 1 | before/during/after | part dropped (owner 13 Dec, run/d-triage.md) | 06, 14 |
| 163 | Per-section current gain, full by after close and Open / Few left / Full | `frontend/src/pages/course.ts:160` | detail histories and summary milestone state | Course, Sections by slot, Seats | 1 | during/after | merged into #158 | 06 |
| 164 | Per-section verdict, usually fills by or usually has seats, blank on live full/opened or unlisted | `frontend/src/pages/course.ts:151`, `frontend/src/pages/course.ts:724` | Forecast and profile slot | Course, Sections by slot, forecast mode | 2 | before/during | merged into #158 | 30 |
| 165 | Removed rows last, struck code, Gone, removed date and seats lost | `frontend/src/pages/course.ts:160`, `frontend/src/model/heatmap.mjs:47` | detail.ev and classified removed events | Course, Sections by slot, removed rows | 1 | before/during/after | merged into #158 | 06, 27 |
| 166 | Sections header sort and announcements, preserved after redraw; phone grid and hidden wide labels | `frontend/src/pages/course.ts:160`, `frontend/src/components/table.ts:102`, `frontend/src/ui/pages/course.css:325` | Section values, viewport and sort state | Course, Sections by slot | 1 | before/during/after | merged into #158 | 06, 24 |
| 167 | Professors table, shown when course had prior history and professors exist | `frontend/src/pages/course.ts:529` | Current instructors and previous same-season department detail | Course, Professors, direct disclosure | 2 | before/during/after | kept | 07, 24 |
| 168 | Professor link to filtered Courses results | `frontend/src/pages/course.ts:562` | Normalized instructor name and query q | Course, Professors | 2 | before/during/after | kept | 07 |
| 169 | Professor sections strip and seats left, default sort left then name | `frontend/src/pages/course.ts:529` | detail.s, professor groups including co-teachers | Course, Professors | 2 | before/during/after | part dropped (owner 13 Dec, run/d-triage.md) | 07, 24 |
| 170 | Full by in prior term, never, or dash with Didn't teach it tooltip and caption | `frontend/src/pages/course.ts:529`, `frontend/src/model/heatmap.mjs:135` | Previous term section history and milestones | Course, Professors | 2 | before/during/after | kept | 07, 26 |

### Course heatmap

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 171 | Term tabs one term at a time, previous/current and active state | `frontend/src/components/heatmap.ts:29` | Course and prior same-season department detail | Course, Sections by slot, term/mode tabs | 1 | before/during/after | kept | 07, 27 |
| 172 | Chance full percentage mode paired with observed seats-left mode | — | forecast.courses[].sections[].p/live and section history | Course, Sections by slot, forecast tab | 2 | before/during | kept (mockup mode, absent from current heatmap) | handoff seed |
| 173 | Slot headers including Drop and Close, one line on desktop | `frontend/src/components/heatmap.ts:146`, `frontend/src/model/heatmap.mjs:15` | summary.milestones, deadlines | Course, Sections by slot matrix | 2 | before/during/after | kept | 20, 21, 23, 24 |
| 174 | Click or keyboard-select a column without changing saved slot | `frontend/src/components/heatmap.ts:146` | Local selection, aria-pressed | Course, Sections by slot matrix | 1 | before/during/after | kept | 27 |
| 175 | Default per-course slot, otherwise open slot or first, follows profile and override | `frontend/src/components/heatmap.ts:232`, `frontend/src/model/heatmap.mjs:1`, `frontend/src/pages/course.ts:719` | Resolved priority and milestone state | Course, Sections by slot matrix | 1 | before/during/after | kept | 07, 29, E06 |
| 176 | Seat count and shading for empty/filling/full; muted unavailable, no outline in empty cells | `frontend/src/components/heatmap.ts:173` | detail.s[].h enrollment and capacity | Course, Sections by slot matrix | 2 | before/during/after | kept | 07, 19 |
| 177 | Late addition muted dash with accessible not offered yet | `frontend/src/components/heatmap.ts:177` | detail.s[].h and column data | Course, Sections by slot matrix | 2 | during/after | kept | 18, 19 |
| 178 | Event marks new professor, seats added, seats cut and legend | `frontend/src/components/heatmap.ts:77`, `frontend/src/model/heatmap.mjs:10` | Classified changes and selected kinds | Course, Sections by slot legend | 2 | before/during/after | kept | 07, 23, 27 |
| 179 | Event readout on hover or focus with accessible description | `frontend/src/components/heatmap.ts:185` | Event wording for marked cell | Course, Sections by slot readout | 2 | before/during/after | kept | 07, 27 |
| 180 | At slot answer N of M sections open, total seats, slot not open or deadline not reached | `frontend/src/components/heatmap.ts:100` | heatmap answers from detail history | Course, Sections by slot readout | 2 | before/during/after | kept | 07, 23 |
| 181 | Other term answer, no matching slot or Not offered in prior term | `frontend/src/components/heatmap.ts:117`, `frontend/src/components/heatmap.ts:122` | Prior term answers and matched slot label | Course, Sections by slot readout | 2 | before/during/after | kept | 07, 27 |
| 182 | Removed by slot or before P1, with lost seats; fixed With seats N/total footer | `frontend/src/components/heatmap.ts:207` | detail events, change rows and heatmap history | Course, Sections by slot footer | 2 | before/during/after | kept | 06, 27 |
| 183 | Phone and Mini App give professors a full-width line below section data and keep readouts. Matrix shows sticky Section plus slot columns (owner, 15 Dec 2026) | `frontend/src/components/heatmap.ts:86`, `frontend/src/ui/pages/course.css:325` | Viewport and heatmap state | Course, Sections by slot, phone | 1 | before/during/after | kept | 07, 24 |
| 184 | Heatmap sort survives changes to term, filters and column | `frontend/src/components/heatmap.ts:122`, `frontend/src/components/heatmap.ts:220` | Selected term, column and sort | Course, Sections by slot | 1 | before/during/after | kept | 27 |
| 185 | History answer used a seat-delta grouping line; current answer reports open sections and summed seats | `frontend/src/components/heatmap.ts:100` | Heatmap answers and prior term history | Course, Sections by slot readout | 2 | before/during/after | kept | 07, 27 |

### Course graph

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 186 | Seats taken over registration SVG, hidden without slots and below 600px today | `frontend/src/pages/course.ts:444`, `frontend/src/pages/course.ts:776` | detail.s histories and summary milestones | Course, Seats taken over registration | 1 | before/during/after | kept | 05, 16 |
| 187 | Lec/Rec/Lab type tabs if multiple types, limiting type selected initially | `frontend/src/pages/course.ts:444`, `frontend/src/model/courseSeries.mjs:25` | detail.s types and summary.limitingType | Course, Seats taken over registration | 1 | before/during/after | kept | 16 |
| 188 | Current and previous same-season step lines, capacity-scaled previous series and legend only in header | `frontend/src/pages/course.ts:426`, `frontend/src/pages/course.ts:492`, `frontend/src/components/stepGraph.ts:121` | Current/prior department detail, matched section type and milestones | Course, Seats taken over registration, comparison | 1 | before/during/after | kept | 05, 16, 24 |
| 189 | Historical comparison omitted with no prior, missing type/data, or failed prior load | `frontend/src/pages/course.ts:426`, `frontend/src/pages/course.ts:492` | Previous manifest and series | Course, Seats taken over registration | 1 | before/during/after | kept | 07, 16 |
| 190 | Shared chart milestone columns including Drop/Close, darker round rules and date labels | `frontend/src/components/stepGraph.ts:297` | Visible summary milestones | Overview and Course, graph | 1 | before/during/after | kept | 05, 20, 22 |
| 191 | Open now band, now-line and future band; End after close | `frontend/src/components/stepGraph.ts:285`, `frontend/src/components/stepGraph.ts:360` | Current milestone and termEnd | Overview and Course, graph | 1 | before/during/after | kept | 05, 09 |
| 192 | Capacity N / N seats all taken, N left, Taken N and No seats taken yet | `frontend/src/components/stepGraph.ts:340` | Current history point and live availability | Overview and Course, graph | 1 | before/during/after | kept | 05, 09 |
| 193 | Early minutes stretched, before/+5m/+30m, equal-width milestones and marker footnote | `frontend/src/components/stepGraph.ts:313`, `frontend/src/components/stepGraph.ts:361` | graphScale.mjs milestone time mapping | Overview and Course, graph footnote | 2 | before/during/after | dropped (owner 13 Dec, run/d-triage.md) | 05, 20 |
| 194 | Unavailable band when a required type fills while others have seats | `frontend/src/model/courseSeries.mjs:50`, `frontend/src/model/graphScale.mjs:360` | Current term history by type | Course, Seats taken over registration | 1 | during | kept | 16 |
| 195 | Change markers filtered by kind, dashed, merge within 8px, +N / N changes / N sections | `frontend/src/pages/course.ts:444`, `frontend/src/model/eventText.mjs:254` | Department payload changes and active kinds | Course, graph marker layer | 2 | during/after | kept | 03, 16, 27 |
| 196 | Removed course graph ends at removal observation | `frontend/src/pages/course.ts:469` | Classified removal and timestamps | Course, graph | 1 | after | kept | code |
| 197 | Scrub on pointer or held touch, readout time, slot, seats and prior comparison | `frontend/src/components/stepGraph.ts:438`, `frontend/src/model/graphScale.mjs:345` | Graph point and prior series | Overview and Course, graph readout | 2 | before/during/after | kept | 05, 16 |
| 198 | Graph arrow keys, Home/End, Escape, instructions and status announcement | `frontend/src/components/stepGraph.ts:22`, `frontend/src/components/stepGraph.ts:450` | Focused graph and selected point | Overview and Course, graph readout | 2 | before/during/after | kept | 05, 16 |
| 199 | Graph hover stability and short chart label collision handling | `frontend/src/components/stepGraph.ts:199`, `frontend/src/components/stepGraph.ts:343` | Graph bounds and label positions | Overview and Course, graph | 1 | before/during/after | kept | 07, 19 |
| 200 | Accessible SVG description and table of Time/Taken/Capacity, Astana As of or end context | `frontend/src/components/stepGraph.ts:91`, `frontend/src/components/stepGraph.ts:159` | Graph series and summary.asOf | Overview and Course, graph data link | 3 | before/during/after | kept | 05 |

### Course changes

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 201 | All changes log, initially collapsed, newest first with section and time | `frontend/src/pages/course.ts:349` | Department changes and changeTimestamps from events.py | Course, Changes, direct log disclosure | 3 | before/during/after | kept | 12, 16, 20 |
| 202 | Group by slot or Before P1; short relative minute times then dated observations | `frontend/src/pages/course.ts:349`, `frontend/src/model/eventText.mjs:325` | Events timestamps and milestone clock | Course, Changes log | 3 | before/during/after | kept | 16, 20, 26 |
| 203 | No section changes to show | `frontend/src/pages/course.ts:349` | Filtered changes | Course, Changes | 1 | before/during/after | kept | code |
| 204 | Deep links #changes and section anchors open and focus the log, including back/forward and paired changes | `frontend/src/pages/course.ts:413`, `frontend/src/components/chips.ts:17` | URL fragment and classified related section | Course, Changes log | 3 | before/during/after | kept | 12, 16 |
| 205 | Change-kind chips with counts, persisted; professor assigned off, removals retained | `frontend/src/pages/course.ts:762`, `frontend/src/model/changeFilter.mjs:1` | seatwatch.changeKinds and events.py changes | Course, Changes, shared Show filter | 1 | before/during/after | kept | 27 |
| 206 | Filter updates section chips, heatmap marks, graph and log together | `frontend/src/pages/course.ts:762` | Active change kinds and shared payload | Course, Changes, shared Show filter | 1 | before/during/after | kept | 27 |
| 207 | Normalized short types, U+2212, compact durations and no mid-dot separators | `frontend/src/model/eventText.mjs:108`, `frontend/src/model/format.mjs:57` | Classified change kinds and event timestamps | Shared change text and countdowns | 1 | before/during/after | kept | 15, 19, 20, 26 |

### States

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 208 | Loading skeletons for slot strip, headline totals, table and graph with accessible loading text where provided | `src/seatwatch/website/templates/semester.html.jinja:8`, `src/seatwatch/website/templates/courses.html.jinja:59`, `src/seatwatch/website/templates/course.html.jinja:40` | Page data requests | Each page, loading state | 0 | before/during/after | kept | 14 |
| 209 | Data load error with term, Reload and polite status | `frontend/src/components/slotStrip.ts:146`, `frontend/src/pages/course.ts:783` | Manifest/detail/index load failure or missing asOf | Each page, inline error | 0 | before/during/after | kept | 14 |
| 210 | Dedicated asset-failure state | — | Frontend entry/stylesheet load error | Page shell, asset error | 0 | before/during/after | kept (seed item, no dedicated code state) | handoff seed |
| 211 | Data timestamp and end-of-registration context | `frontend/src/pages/courses.ts:454`, `frontend/src/components/slotStrip.ts:36`, `frontend/src/components/stepGraph.ts:91` | summary.asOf and termEnd | Shared slot strip and section captions | 1 | before/during/after | moved | handoff seed |
| 212 | Standalone site-wide Data as of timestamp outside stale and graph states | — | aggregates.py summary.asOf | Below strip, data timestamp | 1 | before/during/after | kept (seed item, not consistently displayed today) | handoff seed |
| 213 | Archived/wrong semester forces ended view, no countdown or live forecast | `frontend/src/model/slots.mjs:47`, `frontend/src/pages/course.ts:685` | templates.py is_latest and summary.termEnd | Each page, archived context | 0 | after | kept | 09 |
| 214 | Page not found with Overview and Courses links | `src/seatwatch/website/templates/404.html.jinja:1`, `workers/site/wrangler.jsonc:16` | Static Assets 404 and template semester_slug | 404 page | 0 | before/during/after | kept | 09 |
| 215 | Course not offered, Browse Courses, no orphaned panels | `src/seatwatch/website/templates/course.html.jinja:34`, `frontend/src/pages/course.ts:675` | Course membership, course_removed and archive flag | Course, empty state | 0 | before/during/after | kept | 06 |
| 216 | No prior term, new this term or prior course missing | `frontend/src/pages/course.ts:426`, `frontend/src/pages/course.ts:596`, `frontend/src/model/forecast.mjs:228` | Published prior manifests, detail or forecast new-course reason | Course, term tabs and comparison state | 1 | before/during/after | kept | 06, 07 |
| 217 | Missing priorities hides panel, column and My slot; missing forecast hides prediction controls | `frontend/src/pages/courses.ts:433`, `frontend/src/pages/course.ts:701` | Manifest priorities and forecast keys | Courses and Course, relevant sections | 0 | before/during/after | kept | 29, 30 |
| 218 | Tag data load fails or no profile-matched tags | `frontend/src/pages/courses.ts:420`, `frontend/src/pages/courses.ts:473` | Tags request and profile map | Courses, Counts as | 1 | before/during/after | kept | 32 |
| 219 | Live forecast freshness, updated reason and frozen fallback | `frontend/src/manifestData.mjs:801`, `frontend/src/model/forecast.mjs:140`, `frontend/src/model/forecast.mjs:223` | manifest forecastLive, base forecast and live.py asOf snapshot (+30 min) | Courses, Course and Watching verdicts | 1 | during | kept | 30, E09 |

### Mini App

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 220 | Same Overview, Courses and Course routes inside Telegram; web fallback if no launch/session | `frontend/src/components/miniapp.ts:54`, `src/seatwatch/website/templates/base.html.jinja:8` | templates.py miniapp_api_url and launch/session | Mini App frame and shared pages | 0 | before/during/after | kept | 10 |
| 221 | Deep-linked course and same-origin link or GET-form navigation | `frontend/src/components/miniapp.ts:33`, `frontend/src/components/header.ts:83` | Telegram launch and navigation state | Mini App, navigation | 0 | before/during/after | kept | 10, 20 |
| 222 | Signed launch data and session resume across navigation | `frontend/src/model/miniappSession.mjs:32`, `src/seatwatch/subscriptions/miniapp.py:44` | tgWebAppData and sessionStorage seatwatch.miniapp | Mini App, session | 0 | before/during/after | kept | 10 |
| 223 | Telegram SDK load, ready/expand, signed requests still available on SDK failure | `frontend/src/components/miniapp.ts:23`, `frontend/src/components/miniapp.ts:71`, `frontend/src/components/miniapp.ts:98` | Telegram WebApp launch context | Mini App frame | 0 | before/during/after | kept | code |
| 224 | Telegram theme on launch/resume/change; header and background use paper color | `frontend/src/components/miniapp.ts:71`, `src/seatwatch/website/templates/theme-init.js.jinja:4` | Telegram colorScheme and theme events | Mini App frame | 0 | before/during/after | kept | 10 |
| 225 | Site theme switch hidden in Telegram | `src/seatwatch/website/templates/theme-init.js.jinja:4`, `frontend/src/components/header.ts:11` | Telegram session and data-site-theme | Mini App header | 0 | before/during/after | kept | 26 |
| 226 | Native BackButton only after in-app navigation, hidden on direct course open | `frontend/src/components/miniapp.ts:82` | History state seatwatchMiniAppBack | Mini App frame | 0 | before/during/after | kept | 10, 20 |
| 227 | Watch API list/add/delete, active term gating and grouped section watches | `frontend/src/miniappApi.mjs:28`, `frontend/src/model/watchStore.mjs:67`, `src/seatwatch/subscriptions/miniapp.py:99` | GET/POST /miniapp/watches and DELETE by id | Mini App, Watching and Watch controls | 0 | before/during/after | kept | 10, E05 |
| 228 | Watch order consistent with web, serialized sync and refresh on history resume | `frontend/src/model/watchStore.mjs:67`, `frontend/src/components/miniapp.ts:111` | Watch API and sorted codes | Mini App, Watching | 1 | before/during/after | kept | 20 |
| 229 | Watch failure: session expired, update failed, course missing from latest snapshot | `frontend/src/miniappApi.mjs:43` | API status 401/404 or invalid response | Mini App, Watching and Watch controls | 0 | before/during/after | kept | 10 |
| 230 | GET/PUT profile, local write-through and null clear; same slot defaults after sync | `frontend/src/components/miniapp.ts:123`, `frontend/src/miniappApi.mjs:51`, `src/seatwatch/subscriptions/miniapp.py:140` | Bot profile API and seatwatch.profile | Mini App header, profile dialog | 1 | before/during/after | kept | 29, E05, E06 |
| 231 | Profile failure including Could not save your Telegram profile | `frontend/src/components/profileControl.ts:144`, `frontend/src/miniappApi.mjs:43` | Profile API response | Mini App, profile dialog | 1 | before/during/after | kept | E06 |
| 232 | Server verdict live states Full now and Open now, plus slot, reasons and forecast date | `src/seatwatch/subscriptions/forecasts.py:263`, `frontend/src/components/watching.ts:84` | GET /miniapp/watches forecasts | Mini App Overview, Watching | 0 | before/during | kept | E05, E06, E09 |
| 233 | Bot /profile inline year, school, major and Undeclared, typed Y4+ maps to year 4 | `src/seatwatch/subscriptions/interactions.py:218` | Bot profile store | Telegram bot, /profile | 1 | before/during/after | kept | E05 |
| 234 | Bot /watch and /watches verdict lines with up to two reasons | `src/seatwatch/subscriptions/formatting.py:29`, `src/seatwatch/subscriptions/interactions.py:1026` | Python forecast result and bot watch state | Telegram bot, watch confirmation and list | 1 | before/during/after | kept | E05 |

### Worker previews

| # | feature | today (file:line) | data source | new home (page, section) | depth | phase(s) | status | source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 235 | Hashed semester and course share URLs, GET/HEAD PNG, immutable and cached | `workers/site/src/model.ts:79`, `workers/site/src/handler.ts:46`, `src/seatwatch/website/templates.py:172` | preview.py state keyed by hash | Share previews | 0 | before/during/after | kept | 11 |
| 236 | Preview error variants: Not found; state not found, invalid, route mismatch, too large or unavailable; rendering failed | `workers/site/src/handler.ts:52` | Preview route, preview state and rendering response | Share previews, error response | 0 | before/during/after | kept | code |
| 237 | Light card layout, course/semester header and enrollment subtitle, no milestone color | `workers/site/src/card.ts:338` | preview.py course/semester state | Share previews, card head | 0 | before/during/after | kept | 11 |
| 238 | Updated Astana timestamp or recently, registration closed final update | `workers/site/src/card.ts:182`, `workers/site/src/card.ts:378` | preview.py updated and archived | Share previews, footer | 1 | before/during/after | kept | 11 |
| 239 | Semester compact priority state, Open now, Eligible and Next | `workers/site/src/card.ts:195`, `workers/site/src/card.ts:349` | preview.py priority current/next/eligible/compact | Semester preview, timetable | 0 | before/during | kept | 11 |
| 240 | Course current/archived/removed context and Gone / Full / Few left / Open | `workers/site/src/card.ts:268`, `workers/site/src/card.ts:339` | preview.py status and availability | Course preview, head | 0 | before/during/after | kept | 11 |
| 241 | Availability seats or places, enrollment / % full, per-type breakdown, unavailable or no capacity | `workers/site/src/card.ts:300` | preview.py availability calculation | Course preview, readout | 1 | before/during/after | kept | 11 |
| 242 | Section summary singular/plural with open/full by type | `workers/site/src/card.ts:235` | preview.py course.sections and availability | Course preview, sections | 1 | before/during/after | kept | 11 |
| 243 | Next milestone or Final timestamp/final state | `workers/site/src/card.ts:349`, `workers/site/src/card.ts:230` | preview.py priority.next and lastChanged | Course preview, timetable | 0 | before/during/after | kept | 11 |
| 244 | Typed accessible seat strip, hidden when removed | `workers/site/src/card.ts:279` | preview.py sections[].currentEnrollment/currentCapacity | Course preview, sections | 1 | before/during/after | kept | 11 |
| 245 | Milestone step graph, single section/type/course-average legend and omission without data | `workers/site/src/card.ts:69` | preview.py timestamps, milestones and section/average histories | Course preview, graph | 1 | before/during/after | kept | 11 |
| 246 | Capacity marker deltas, latest observation, priority labels and anchored endpoints | `workers/site/src/card.ts:69`, `workers/site/src/previewChart.ts:237` | preview.py course.events and milestones | Course preview, graph | 1 | before/during/after | kept | 11 |
| 247 | Light/dark inline S favicon and root icon | `src/seatwatch/website/templates/base.html.jinja:11`, `src/seatwatch/website/templates.py:357` | Inline SVG | Site shell, icons | 0 | before/during/after | kept | 11 |
| 248 | Root share card /previews/root.png | `src/seatwatch/website/templates.py:349` | Generated root preview image | Root share preview | 0 | before/during/after | kept | 11 |

## Copy trace (A4)

Each row covers a distinct copy template or labelled value, including tooltip and live-region text. Braces identify values filled at render time. “All” includes Telegram when the same component is rendered there. The demo and worst-case modes use the same templates. The mockup switcher, registrar codes, and profile/filter controls are listed where they show numbers or term names.

| screen, state | copy template (fields in {braces}) | read-model field(s) | ledger row # |
| --- | --- | --- | --- |
| Header, all | {term} | Template semester / manifest `semester` | 4, 30 |
| Overview, all | {term} overview | Template semester / manifest `semester` | 42 |
| Courses, Course, term controls | {term} (term-tab label) | Template `published_semesters` / `previous_term` | 92, 134, 171 |
| Header, profile summary, Course priority explanation | Year {year}{+ if 5} | Profile `year` and selectable year buckets | 35, 36, 144, 230, 233 |
| Header, profile summary | {programme} | Profile major / priority `programs` | 35, 37, 230 |
| Header, profile summary, no profile | No profile selected. | Empty profile storage or API result | 35, 230 |
| Profile dialog | Year {year}{+ if 5}, {programme} | Priority `programs`, accepted year buckets and profile selection | 36–40, 230, 233 |
| Strip, before | {Your slot/First slot} {date and time} in {duration} | `summary.milestones[].time`, profile/tier/override and clock | 21, 24, 29, 32 |
| Strip, during | {slot} open now, closes {next milestone time} | `summary.openSlotIndex`, next visible milestone | 24, 28, 29 |
| Strip, after | Registration closed {close date and time} | `summary.termEnd`, closing milestone | 22, 30, 211 |
| Strip, all; chart, graph data; heatmap, headers/readout; recap; change log, slot groups; verdict/override; filter chips | {round}, {year group}, {slot}, {date}, {time} | `summary.milestones[].round/group/label/time`, resolved slot, profile `year` | 21, 22, 24, 51, 53, 102, 116, 139, 145, 173, 190, 197, 200, 202 |
| Strip, all | Data from {weekday date time}, Astana time | `summary.asOf` formatted in registrar wall time | 30, 34, 211, 212 |
| Course, Courses, Watching, Mini App, registration verdict | {Likely open/Risky/Likely full} | Limiting type, eligible forecast sections, `sections[].p/live.p`, `thresholds` and resolved slot | 80, 81, 103, 117, 137, 141, 232 |
| Course, Courses, Watching, Mini App, no estimate | Forecast unavailable | No matching non-full section probability for resolved slot | 80, 81, 117, 137, 217, 232 |
| Course, Courses, Watching, Mini App, eligibility | {Permission only/Not in the priority list/Not open to you} | Course permission, priorities lookup, profile and override | 80, 81, 116, 117, 138, 145, 232 |
| Course and list status, before/during/after | {Open/Few left/Full/Gone/Open now/Full now} | Section or limiting-type `left/capacity`, section count, removed status | 85, 114, 115, 132, 137, 153, 163, 165 |
| Course, course rows and change descriptions | {section type: }{Only }{n} left | Limiting type, section count, `left/capacity` or event observation | 79, 85, 114, 154, 163, 201 |
| Course, Courses, Watching, Mini App, mixed forecast | {n} of {total} {best verdict} at your slot. | Matching best-band predictions / all eligible forecasted sections of limiting type | 80, 81, 117, 141, 232 |
| Course, Courses and Watching phone detail, Mini App | Usually fills by {slot}. | Latest predicted `fillsBy` among eligible limiting-type sections, if all have one | 80, 81, 142, 232 |
| Course, Courses, Watching, Mini App, forecast provenance | Forecast {from/updated/frozen on} {date}{.} | `forecast.asOf.snapshotAt` / `builtAt`, current versus frozen forecast | 82, 83, 109, 148, 219, 232 |
| Course, forecast disclosure | Showing the published forecast until a live update is available. | Base forecast present, live forecast absent | 148, 219 |
| Course, forecast disclosure | Forecasts use past seat movement and current capacity. | Forecast observed history and section capacity inputs | 143, 148 |
| Course, Courses and Watching, forecast disclosure | Priority {round number} uses {open cutoff percent} for Likely open{ and {full cutoff percent} for Likely full}. | `forecast.thresholds[round]` | 83, 109, 137, 148 |
| Course, verdict | At your slot, {slot}, {date and time}{ in {duration}}. | Profile/priority/override result, milestone instant and clock | 139, 150 |
| Course, permission-only and Why | Instructor permission is required. | `priorities.courses[code].permission` | 137, 138, 144 |
| Course, not on priority list and Why | The registrar’s priority list has no slot for your profile. | Priority match status `notListed` | 138, 144 |
| Course, Why | {profile} matches the {slot} tier in the registrar’s priority list. | Profile year/major, matched `tiers` entry and milestone | 144, 147 |
| Course, Why | No earlier tier matches {profile} in the registrar’s priority list. | Profile year/major and resolved priority tier | 144 |
| Course, Why | {slot} is open to all years. | Matched tier with no year restriction | 144, 147 |
| Course, Why | Priorities as of {date}. | Priorities publication `fetchedAt` | 147 |
| Course, Why | Who registers when: {round programme, Year n / round all years list}. | Priorities raw/normalized tiers and milestone round | 144, 147, 152 |
| Course, set round | Set by you. | Course override exists | 145, 146 |
| Course, priority change | The priority list was updated since this forecast. | `forecast.courses[code].tiersChanged` | 143, 149 |
| Course and Mini App Watching, Why, observed | {n} of {capacity} seats in {this course/section type} were taken at the latest update. | Section observations at `summary.asOf` or resolved slot; limiting type | 82, 143, 232 |
| Course and Mini App Watching, Why, history | {Professor’s sections/Sections of this course} filled by {slot} in {prior term}. | Forecast history match, prior-term sections, instructor, and observed full slot | 82, 143, 232 |
| Course and Mini App Watching, Why, history at opening | {prior term} had {n} of {capacity} seats left when {slot} opened. | Prior-term section observations at matched milestone | 82, 143, 232 |
| Course and Mini App Watching, Why, new course | With no course history, the forecast uses {department} {level}-level courses. | Forecast reason `code/dept/level` | 82, 143, 216, 232 |
| Course and Mini App Watching, Why, capacity | {n} seats in this section, {up/down} from {prior n} in {prior term}. | Forecast reason `code` and matched section capacity in both terms | 82, 143, 232 |
| Course and Mini App Watching, Why, professor demand | {percent} of observed students picked this professor when alternatives had seats. | Forecast reason `share` | 82, 143, 232 |
| Course and Mini App Watching, Why | {n} seats across {n} {section/sections}. | Forecast publication course sections and capacity | 82, 143, 153, 232 |
| Courses, no profile | Set your year and major to see your slot. | Missing profile | 35, 100, 140 |
| Courses, filter options and chips | {Level }{100/200/300/400/500+}, My slot {round}, Counts as {tag} | Course index `level`, priority round, handbook program tags | 97, 99–102, 105 |
| Courses, filter summary | {Filters/More filters}, {n} on | Active filter selections, including the header query in Filters | 5, 105, 106 |
| Courses, filters | Professor and capacity changes compare {term} with {prior term}. | Selected term and prior same-season year; instructor and capacity comparison | 92, 96, 114, 170 |
| Courses, results heading/status | {n} {course/courses}{ in {department}} | Filtered course index and selected department | 107, 126 |
| Header, search placeholder | Course, title or professor / Filter courses by code, title or professor (Courses) | Active route | 5–7, 96 |
| Courses, first active chip | Search: {query} × | Header query `q` | 5, 96, 105 |
| Courses, active search caption and status | {n} {course matches/courses match} “{query}” | Filtered course index and header query `q` | 5–7, 96, 105, 107 |
| Courses, empty filters | No courses match “{query}” / No courses match these filters. | Empty filtered index and optional header query `q` | 108 |
| Courses, empty-results commands | Clear search / Clear filters | Clear search shown for an active query. Clear filters resets the query and all filters. | 105, 106, 108 |
| Courses, results caption | {n} with seats{ at close}. | Filtered limiting-type availability and term phase | 104, 126 |
| Overview, Courses, Course, numeric captions | {left} of {capacity} seats left{ ({percent} taken)} | `summary.totals` / filtered index or detail sections and period | 44, 128, 154, 155, 192 |
| Overview, Courses, Course, numeric captions | {n} of {total} {section/sections} {open/full} | `summary.totals.fullSections/sections` or sections aggregated from filtered list/detail | 45, 127, 153 |
| Overview, Courses, Course, live captions | {signed n} {seat/seats} left in {slot} | End/last observation minus previous slot availability | 44, 129, 155 |
| Overview, Departments activity and Courses, department capacity list | {department}, {capacity}, {percent taken}, {full sections}, {seats left}, {signed change} | `summary.departments` or `summary.totals`, current vs slot start | 62–65, 94, 95 |
| Courses, department capacity heading and legend | Total section capacity. / Bar shows share of seats taken. | `summary.departments[].capacity/enrolled` | 94, 95 |
| Courses, department group | {department}, {n} {course/courses} | Course-index membership by department | 120, 121 |
| Courses, department group, during/after | {department}, {n} of {total} courses full | Courses per department and limiting-type availability | 120, 121 |
| Courses, paging | Show {n} more | Remaining filtered rows and page size | 124 |
| Courses, paging status | Showing {n} more courses. | Newly shown row count | 16, 124 |
| Courses, Course, sorted | Sorted by {column}, {direction}. | Sort column and direction | 16, 17, 122, 166 |
| Course rows and heading, Changes, Watching | {course code} {course title} | Course index and summary course metadata | 57, 75, 110, 131, 132 |
| Courses, professor match | Taught by {matched professors} | Section instructor names and active query | 96, 112 |
| Courses, Watching, section bars | Seats taken across {n} {section/sections} | Course index section count and current enrollment | 76, 111 |
| Courses, Watching, section bar tooltip | {section}: {n} {seat/seats} left | Course index section `capacity/enrollment` | 76, 111 |
| Courses, Watching, Sections by slot | {n} of {total} open | Section counts and current or selected-slot availability | 76, 111, 153, 180 |
| Courses, Watching, section bar legend | Each bar fills as seats are taken in a section. | Course index section `capacity/enrollment` | 76, 111 |
| Courses, Watching, Seats taken header and sparklines (viewed term); Course, history tab/column; graphs, history legend/table | Seats taken (lists); {prior term}, {percent} taken at close (Course). | Prior same-season term and observed section series | 48, 78, 113, 134, 167, 170, 171, 188, 200 |
| Courses, Seats taken legend | Seats taken lines tick each registration slot; the dot marks {the latest update/the last slot}. | Viewed-term course series, milestone positions and last observation | 113 |
| Courses, history legend | Yellow marks your slot. | Resolved priority or override | 113, 116 |
| Watching, Seats taken legend | Seats taken lines mark your slot in yellow. / Lines show seats taken by slot. | Viewed-term spark values and resolved slot, where available | 78, 80 |
| Courses, Watching, no sparkline | Dash means no seat history. | Missing viewed-term course series | 78, 113, 216 |
| Courses, Watching, slot override legend/marker | ★ marks a slot you set. / Slot set by you | Override present for course | 80, 116, 146 |
| Courses, Watching, during | {signed n} {seat/seats} left in {current slot}; column header In {current slot} | Current section totals versus start of slot | 84, 119 |
| Courses, Watching, Course professors, after/prior | {Full by }{slot} / Never full / Didn’t teach it / No history | Course/section history `fullBy` and prior instructor assignment | 84, 119, 156, 163, 170 |
| Watching, all | {n} {course/courses}, {n} {section/sections} watched. | Term-filtered course/section watch store | 70, 89, 227 |
| Watching, empty | Star a course on Courses to watch it here. | No watches for the active term | 71, 89, 227 |
| Watching, web import | Copy your watch list, paste it into the SeatWatch bot, then select Confirm import in Telegram. | Term-scoped bookmark codes and import command/confirmation workflow | 88–90 |
| Watching, web import feedback | Copied / Copy failed | Clipboard write result | 16, 88 |
| Watching, grouped | {Watching/Sections} {section code list} | Watch store keys `course/section` | 75, 227 |
| Course, Courses, Watching, watch controls | Watch {code}{ section} / Stop watching {code}{ ({n} watches)} | Watch target, count and current state | 86, 118, 135, 227 |
| Overview, Slots so far, before | Starts {opening date and time}. | First published slot milestone | 54 |
| Overview, Slots so far, during | Since registration opened on {weekday date}. | First published slot milestone | 50, 54 |
| Overview, Slots so far, during/after | {signed n}{ so far}; {n} sections filled | `summary.slotRecap`, active milestone and captured section history | 50–53 |
| Overview, Slots so far, after | Registration closed. | `summary.termEnd`, closed phase | 52, 211 |
| Overview, Slots so far, after | No seat counts were recorded at {deadline}. | Deadline milestone and missing seat observation | 52, 54 |
| Overview, wrong semester | Archived semester. / Showing {term} at close. | Template `is_latest`, `summary.semester/termEnd` | 211, 213 |
| Overview, Section changes today, before | No changes since the timetable was published on {weekday date}. | Initial timetable observation and no later section changes | 55, 60 |
| Overview, Section changes today, empty | No section changes recorded today. | `dayWindow` and empty recent section changes | 55, 60 |
| Overview, Course, changes | Seat changes are totalled per slot, so a drop and a re-add in the same slot cancel out. | Section changes `seatsLeftDelta` netted by slot and section | 56, 59, 201, 207 |
| Overview, Course, changes, rows | {time/weekday date time/duration ago}, {course and section}, {kind}, {signed seats left change} | Department events/timestamps, course and section keys, slot observation delta | 56–58, 201, 202, 207 |
| Overview, Course, changes | {n} more {at {time}/in {slot or before first round}} | Net change rows beyond the visible five, grouped by observation/slot | 59, 201, 202 |
| Course, changes heading and caption | Before {first round}; {n} {section changed/sections changed} {window}. / No changes {window}. | Milestone windows and section changes grouped by slot | 157, 201–203 |
| Course, changes, chip selector | {kind} ({n}) | Count of real fixture or derived section changes for kind | 205, 206 |
| Course, changes, empty | No section changes to show | Empty filtered change log | 203, 206 |
| Course, section change link | Changes for {section} | Section-change anchor and section key | 204 |
| Course, Counts as, demo/worst | {tag} | Handbook program/category labels and course tag indexes | 99, 136 |
| Course, 33-sections state | {n} sections. | Timetable course section count | 153, 158 |
| Course, Sections by slot, caption | {term}{ forecast}{, after {slot}/ at close}. | Selected timetable, forecast or historic term and phase/slot | 158, 171, 211 |
| Course, Sections by slot, capacity delta | {n} {more/fewer} {seat/seats} than {prior term}. | Current and prior course total capacity | 154, 155 |
| Course, Sections by slot, slot status | {slot/Timetable/At your slot/At close}: {eligibility/open count/Slot not open yet} | Resolved slot, state and observed available sections | 150, 153, 158, 175, 180 |
| Course, Sections by slot, numeric cells | {section}, {professor/Instructor pending}, {taken}/{cap}, {signed change in seats left, column In {current slot}} | Department detail section code, instructor, history and capacity | 159–163 |
| Course, Sections by slot, unavailable/timing statuses | {Slot ahead/No seat count recorded/Not expected/Never full} | Future time, absent observation, forecast fillsBy or historical section series | 163, 164, 176, 180 |
| Course, Sections by slot, compact table | {n} more {section type} | Section group count beyond disclosure cutoff | 158, 159, 166 |
| Course, Sections by slot, bars | Bars show seats taken out of capacity{ at publication}. / In {current slot} shows how seats left changed since that slot opened. | Section enrollment/capacity and slot change | 162, 163 |
| Course, Sections by slot, colour key | Darker = more likely full / Stronger shading = fewer seats left | Forecast probability or section availability, normalized by capacity | 172, 176 |
| Course, Sections by slot, colour key | Yellow: your slot, {slot} | Resolved slot | 174, 175 |
| Course, Sections by slot, empty cells legend | A dash means no count or estimate is available for that slot. | Missing probability or observation, phase and eligibility | 164, 172, 176, 177, 180 |
| Course, Every slot/history | {percent full chance/seats left/dash} and {n}/{observed sections} with seats | Forecast probabilities and section history; slot and access | 172, 176, 180, 182 |
| Course, Every slot/history, readout | {slot}: {n} of {observed sections} {likely open/open, {seats} seats} | Eligible forecast section bands or observed positive remaining count and sum | 172, 174, 180, 185 |
| Course, Every slot/history, readout | {slot}: {forecast or seats left; dash explained in readout} (owner, 15 Dec 2026) | Selected milestone versus access and snapshot, missing observation | 175–177, 180, 181 |
| Course, Every slot, removal | Removed {before {first round}/in {slot}}: {section}{ ({signed n} seat(s))} | Removed event, prior capacity/enrollment, event timestamp and slot | 165, 182 |
| Course, history empty | No {prior term} section history for this course. | Missing course in prior-term department detail | 181, 216 |
| Course, Professors, summary | The {prior term} column shows the first slot when all sections taught by that professor were full. | Prior-term section history grouped by normalized instructor | 167, 170 |
| Course, Professors, numeric cells | {professor}, {n} sections, {n} seats left | Current sections, assignment, and enrollment/capacity | 169 |
| Overview/Course, graph axes and table | {seat count}, {percent}, {taken/capacity}, {prior count} ({prior percent}), or dash | Observed series and formatted seat/share scale | 43, 47, 186, 188, 192, 200 |
| Overview/Course, graph legend | {term} | `summary.semester` of the current series | 47, 188 |
| Course, graph missing-history state | No {prior term} seat history for this course. | Prior term membership and observed series | 189, 216 |
| Course graph, after | Every section full by {slot}. | First slot where all course detail sections are full | 156, 192 |
| Course, graph unavailable band | Registration unavailable: a required section type is full / Registration unavailable. | Course detail per-type availability at selected slot | 194, 197 |
| Overview/Course, graph legend | Yellow band: your slot, {slot} | Profile and course priority result | 191 |
| Overview/Course, graph controls | Hover or touch and drag to inspect a slot. / Use the arrow keys to move, Home or End to jump, and Escape to clear. / Times are in Astana. | Graph interaction, milestone timestamps and registrar time zone | 197, 198, 200 |
| Overview/Course, graph data | A dash means no seat count is available. | Missing point in observed history | 189, 200 |
| Overview/Course, graph readout | {slot} {time} · {taken}/{cap} taken ({percent}), {prior term}{ prior value} | Current and prior matched slot history and graph unit | 197, 200 |
| Overview/Course, graph readout, unavailable point | No seat count yet / {prior term} no seat count recorded | Future or unobserved slot in current/prior series | 189, 197, 200 |
| Overview/Course, deadline graph readout | {milestone} {date/time} · Scheduled / No seat count recorded | Deadline milestone clock and missing point | 190, 197, 200 |
| Courses, loading | Loading courses. | Course-index pending request | 208 |
| Overview, data or asset error | Registration data could not load. | Failed summary request or graph asset load | 209, 210 |
| 404 | There is no page at this address. | Route miss / static asset 404 | 214 |
| Mockup switcher, 33-sections scenario | {n} sections | Timetable fixture course sections | 153, 158 |

## Verdict

Use estimator Decision 24(3) on every surface. Resolve the reader’s slot and assess forecasted, non-full sections of the course’s limiting type. Show the best section verdict and, when the results differ, the count at that verdict out of the eligible forecasted sections. Live section probabilities take precedence where present, and live availability takes precedence once the slot opens or a section fills. Keep permission and unlisted eligibility states distinct from forecast bands. Read round cutoffs and the fills-by threshold from the forecast file’s `thresholds`. Lean v8 publishes round 1 below 15% for Likely open with no Likely full band, and rounds 2–3 below 20% for Likely open and at least 70% for Likely full. Other probabilities are Risky. The fills-by threshold is 50%, and the first opening slot has a Likely open rule. The browser twins are `frontend/src/model/forecast.mjs:167` and `frontend/src/model/registrationForecast.mjs:29`. Courses, Course and web Watching use them today, including Courses and Course when rendered inside Telegram. Mini App Watching renders server-side Python verdicts from `src/seatwatch/forecast/read.py:300` and `src/seatwatch/subscriptions/forecasts.py:230`, also used by the bot. Python currently selects the lowest-probability eligible section per watch and supplies live states. The mockup shares the same course rule and reads the bundled forecast publication’s thresholds.

## Gaps and questions for the owner

- Confirm keyboard results in header search.
- Confirm the new strip controls: a visible You label, an All slots disclosure on phone, and where to show a routine data timestamp. The current strip has a profile outline, a four-cell phone window, and an as-of notice when stale. Courses already shows an as-of line.
- Choose the dedicated asset-failure message and recovery action. The current Reload message handles data failure.
- Confirm whether Courses needs a section-type filter and how it should match courses with multiple types. Today it shows type labels and the limiting type.
- Confirm where Overview’s department detail opens and whether to restore “Departments, % of seats taken” and “at close”. Today the table says “Departments”, uses an accessibility caption, and is hidden before opening.
- Confirm folding Overview, Courses, and Course KPI bands into captions. The captions carry the existing counts, phase labels, and slot deltas.
- Confirm combining the Course sections table and heatmap. Keep seats, sorting, forecasts, removed rows, and direct change links, with one action for either forecast or historical detail.
- Confirm the phase rules for current versus last-spring sparklines, narrow-screen graphs and readouts, and the before-opening historical recap. The approved mockup shows only the before-opening layout.
- Confirm restoring `/dev/gallery.html`, which issue 14 records and this checkout lacks, and retiring the condensed and serif faces under the one-family rule.
- Confirm the unavailable and comparison cases: historical Before P1 and deadline labels, direct access to forecast evidence, and consistent live and eligibility labels in Telegram and on the web.
- Confirm the 2021–24 handbook categories after their owner review. The current tag reader already accepts year-scoped data.

Coverage counts the six compound Step 1 handoff entries, with each named feature checked against the tables. The ticket count is one per in-scope scout checklist bullet, including visible behavior later superseded. It excludes test and deployment notes, backend-only work, and the estimator CLI. Older handbook-year work counts through its visible Counts as behavior.

Rows: 248. Seed items covered: 6/6. Done-when items covered: 140/140.

## Checkpoint 1 decisions (owner approved 13 Dec 2026)

1. Search: one field or both was an A2 variant. The owner chose one header field on 14 Dec (rule 36).
2. Add a "You" text marker, a phone "All slots" disclosure and a data timestamp in the strip.
3. Asset failure uses the data-failure message and Reload.
4. No section-type filter (not a current feature; no new scope).
5. Departments: a disclosure on Overview during and after; the 8 Dec heading and "at close" caption are not restored (superseded by 24 and 27).
6. Phone sparklines and the before-opening historical recap are A2 variants.
7. No dev gallery; the mockup and audit replace it.
8. One label set across web and Telegram (Before P1, deadlines, live states, eligibility).
9. 2021–24 handbook tags stay with R33.
