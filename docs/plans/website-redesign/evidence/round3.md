# Round 3 evidence (2026-12-09)

Read at jj change `vsuxytom` (git `4f5ac731`). Research by scout agents; scratch scripts in
the session scratchpad are not kept. Numbers below are what tickets rely on.

## Code facts (UI inventory)

- **First 5 min**: computed in `src/seatwatch/website/aggregates.py:129-165` (`_slot_recap`,
  `takenFirst5m`, null when no snapshot in the window), published as `summary.slotRecap`
  (`:358`), validated at `static_manifest.py:686-694` and `manifestData.mjs:261-262`. Shown in
  `components/slotRecap.ts:35-75` (Slots so far column "First 5 min") and the Courses KPI
  caption "N in the first 5 min" (`pages/courses.ts:91`). Tests: `manifestData.test.mjs:350`,
  `browser-smoke.spec.mjs:1268, 1403, 1468`.
- **Full by / "new"**: Professors table (`pages/course.ts:515-558`, caption
  `"{prev}: full by"` at `:526`) takes cell text from `model/heatmap.mjs:139-166`: a slot name,
  `never`, or `new` when the professor's normalised name is not among the previous term's
  instructors. "new" reads like the heatmap's "new professor" mark (`heatmap.mjs:12, 66-67`)
  and also appears on a name-normalisation miss.
- **Reopened**: `reopened` (`events.py:235-249`), replaced in the site build by
  `net_seat_changes` (`events.py:257-322`; `static_manifest.py:1145` drops the classified
  ones and appends the net list); `reopenedByCap` (`events.py:105-107, 194-196`);
  `reopenSummary` (`events.py:323-356`). Shown in: Course KPI caption (`course.ts:97`),
  Overview sentence (`components/sectionChanges.ts:76-84`, `overview.ts:53`), heatmap mark
  (`heatmap.mjs:12`), chips and grouping (`eventText.mjs:85-98, 219-234, 260-334, 373-374`),
  chip priority (`course_index.py:21`), graph markers (`eventText.mjs:305-320`,
  `course.ts:451`), All changes (`course.ts:342+`). Telegram reports have their own logic
  (`reporting/report_formatter.py:22-40`) and are untouched.
- **Title rows**: `templates/course.html.jinja:16-31`, `templates/courses.html.jinja:5-8`;
  CSS `frontend/src/ui/layout.css:24-44` (`align-items: center`, `text-box: trim-both cap
  alphabetic`). Geometry test `browser-smoke.spec.mjs:1182-1226` with `expectCentred`
  (`:392-395`, box centres within 2 px). It passes, yet the owner's shot of Courses
  ("All courses" / "Fall 2026, end of registration", 1440 px dark) still looks off: the box
  test compares cap-trimmed boxes, while an all-lowercase serif title reads centred on its
  x-height. The test is measuring the wrong thing.
- **Your slot**: `model/slots.mjs:7-8, 109-116` (`seatwatch.slot`), control in
  `components/slotStrip.ts:46-62` (native select). No year picker exists.
- **Course page order**: strip, breadcrumb + title row, unavailable notice, KPIs
  (`course.ts:67-113`), graph (`:434-500`), Sections + Professors (`:144`, `:515`), All changes
  (`:342`), heatmap (`components/heatmap.ts`, `course.ts:663`; answer panel `heatmap.ts:57-69,
  182-187`, values `heatmap.mjs:104-112`).
- **Courses table columns** (`templates/courses.html.jinja:48-55`): Course, Sections,
  sparkline, Professors, Left, slot gain / Full by, Status, Watch.
- **Old elective filter** (removed in `ef5d5f97`, Decision 6): hard-coded department sets in
  `electiveFilters.mjs`. Round 3 replaces it with handbook data, not with that code.

## Priority PDF ("Course Requirements and Registration Priorities")

- **Endpoint** (owner, 2026-12-09):
  `https://registrar.nu.edu.kz/registrar_downloads/json?method=printDocument&name=course_requirements&termid=<id>&academiclevel=1`
  — same host and `termid` as each semester's `registrar_url` in `settings.toml`.
- Generated on demand by mPDF; `CreationDate` is the download time.
- **Columns (12)**: `#`, `Abbr`, `Title`, `Cr(US)`, `Cr(ECTS)`, `PreRequisite`,
  `CoRequisite`, `AntiRequisite`, `1st`…`4th priority registration`. Rows with only column 0
  are school/department headings (39 in sp27). `pdfplumber.extract_tables()`: 470 rows, 430
  courses (`output/estimator/prio/sp27.pdf`, 34 pages). Cross-lists are one row
  (`WCS 150/ASC 100`).
- **Priority cell vocabulary** (sp27, 157 distinct items): bare school codes (`SSH`, `SoE`,
  `SoM`, `GSB`, `SCAI`, mixed case); 128 year forms `<n> year UG <SCHOOL> [(pending
  graduation)] [(ND-CC)] [Major]`, n = 1–7, "(pending graduation)" sometimes after the major;
  ~20 bare majors (`Mathematics`, `Chemistry`, `Electrical Engineering`…); `Undeclared
  SoM|SSH|SoE|SCAI` and `1 year UG SSH Undeclared`; one permission string
  (`Instructor's Permission Required. Registration through Add Course form only!`, 31 cells).
- **Name variants** needing an alias table: `Political Sciences and International
  Relations` vs `Political Science and International Relations`; `Linguistics and World
  Literature` vs `World Languages, Literature and Culture`; `A Six-Year Medical Program` vs
  `Medical Program (Six-Year)`; Fall 2026 copies still use `SEDS`/`SMG`.
- **Year + major is enough** for declared majors: in Fall 2026 each of 25 declared majors
  belongs to exactly one school. `Undeclared` exists in SCAI, SSH, SoE and SoM, so it needs a
  school. The major→school map changed across 2024–2026 (SEDS → SoE/SCAI, SMG → SoE), so it is
  per term; it can be read from the PDF's own year forms (`<n> year UG <SCHOOL> <Major>`).
- **Requisites**: 283 courses with prereqs, 26 with coreqs, 19 with antireqs. Plain text of
  `CODE NNN Title (catalog id) (grade and above)` joined by `AND`/`OR` with no grouping; 20
  mix both, so precedence is ambiguous. Codes always match `[A-Z]{2,5} \d{3}[A-Z]?`. Show
  as text with codes linked; do not parse the logic. Examples:
  - `MATH 162 Calculus II (170) (C and above)`
  - `CHEM 211 Organic Chemistry I (154) (C and above) OR CHEM 191 Chemistry I for Engineers (1908) (C and above)`
  - `ECON 211 Economic Statistics (2280) (D and above)` (coreq of ECON 305)
- **Changes during registration** (Fall 2026, P1 5 Aug 09:00, P2 13 Aug, P3 14 Aug):

  | Copy | Courses | Courses with tier changes vs previous copy |
  | --- | --- | --- |
  | 14 Jul | 407 | baseline |
  | 27 Jul | 412 | 163 |
  | 28 Jul | 407 | 22 |
  | 3 Aug | 411 | 160 |
  | 4 Aug 15:22 | 413 | 10 |
  | 4 Aug 20:04 | 414 | 56 |
  | 5 Aug 10:35 (after P1) | 414 | 18 |
  | 9 Aug | 418 | 18 |
  | 10 Aug | 422 | 1 |
  | 13 Aug | 419 | 4 |

  Kinds: majors or years added to or moved between tiers, permission added or removed,
  school renames. Spring 2027: 16 tier changes between 30 Nov and 6 Dec. Requisite text
  changes far less (0–9 courses per copy).
- **Cost**: parsing sp27 takes ~3.2 s CPU and peaks at ~310–360 MB RSS. pdfplumber with
  pdfminer.six, pypdfium2, pillow and cryptography is ~42 MB installed.

## Handbooks (elective categories)

- Files: `~/Documents/Codex/2026-12-06/referenced-chatgpt-conversation-this-is-an/outputs/NU
  Academic Handbook {2019,2020,2021,2022}.pdf` and `… 2022/2023/2024/2025/2026 (Canva
  capture).pdf`. The Canva captures are **images**: pdfplumber returns no text. Tesseract
  (`/opt/homebrew/bin/tesseract`, 2× scale) reads prose and lists well, two-column schedule
  grids poorly.
- A student follows the handbook of their entry year (2025 cover: "for students admitted
  in 2025"; owner, 2026-12-09: "year of enrollment determines what handbook you follow, and
  the courses in categories can differ significantly").
- 2026 programs (p.6): GSB BBA Business Administration, BBA Eurasian Business, BA Economics;
  SSH BA Sociology, BA PSIR, BA Humanities & Digital Technologies, BSc Chemistry, BSc Physics;
  SoE BEng CEE, CME, ECE, MAE, BSc Geology, Mining, Petroleum; SCAI BSc Computer Science,
  Robotics Engineering, Mathematics; SoM Six-year Medical, BSc Biological Sciences. 2025 also
  has Anthropology, History and WLLC, and lacks Eurasian Business and HDT.
- Categories are written three ways: explicit lists (Economics' Elementary/Intermediate,
  Ethics PHIL 210/211/212), rules (CS Technical Elective: any non-required CS 200+ plus 18
  named courses; CS Natural Science Elective: any PHYS/CHEM/BIOL/GEOL 100+ not for
  non-science majors; Economics "four 300-level ECON"), and shared lists (2026 p.61: Social
  Science list, Humanities list, and a "counts as either" list; p.62 Kazakh paths). ECE's
  elective list is printed by title only.
- 2026 core framework (HST 100, Kazakh ×2, Ethics, ASC 200, SCAI 101, Sustainability, BUS 101,
  Open Box, ASC 100 if IELTS < 6.5) differs from 2025's (Writing and Communication core from
  a WCS list, BUS 101, separate Social Science elective; no Open Box, AI Literacy or
  Sustainability).
- Pitfalls: level rules and exclusions; cross-listed aliases (`WCS 260/WLL 235`,
  `TUR 271/HST 271`, `BIOL 341/CHEM 341`); WCS → ASC renumbering (the estimator spec's §3.2.1
  table); courses in two shared lists; OCR misreads (l/1, I/1, `B8A` for `BBA`). General or
  open electives match almost everything and are not useful as tags.
- About 4–7 program tags plus 7–9 shared tags per program and entry year.

### Per entry year (second pass, 2021–2026)

| Entry year | Pages | Text | Core framework |
| --- | --- | --- | --- |
| 2021 | 75 | pdfplumber, clean (`NU Academic Handbook 2021.pdf`) | old |
| 2022 | 83 | pdfplumber, clean (`… 2022.pdf`; the Canva copy is images) | old |
| 2023 | 86 | images, OCR | old |
| 2024 | 94 | images, OCR | old |
| 2025 | 99 | images, OCR | old |
| 2026 | 63 | images, OCR | new |

- Every cover says "for students admitted in <year>". Spring 2027: Y1 = 2026, Y2 = 2025,
  Y3 = 2024, Y4 = 2023; Y5+ and students on leave use 2022 or 2021. Medicine spans 2021–2026.
  Open: whether NUFYP students' "admitted" year is the UG entry year (assumed yes).
- Old framework (2021–2025): WCS 150 + one 200-level WCS from a list, BUS 101, Ethics, one
  Natural Science elective, Social Science and Humanities electives, 2 KAZ. New (2026): see
  above. SEDS/SMG (2021–2025) became SoE/SCAI (2026).
- Example drift, CS technical electives (rule unchanged, named outside courses grow): 2021
  p.57 and 2022 p.61: 6 (MATH 351/407/417, PHYS 270, ROBT 310/407); 2023 p.61 and 2024 p.70:
  10 (+MATH 322, ROBT 205/305/414); 2025: +ELCE 202/203/307/308/461/462/465; 2026 p.41: 18
  (+PHYS 421; ELCE 207 where 2025 had 307 — check the page).
- Size: ~6 handbooks × ~20 programs × 10–14 categories ≈ 1,200–1,700 rows, mostly rules.
  ~1.5–2 agent-hours and ~1 owner-hour of review per handbook.
