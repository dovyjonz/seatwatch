# 31: Handbook category tables: rule engine and entry years 2026 and 2025

Status: resolved
Blocked by: 28 (`priorities/aliases.toml` canonical majors)
Size: subtle
Touches: new `src/seatwatch/handbooks/` (`2026.csv`, `2025.csv`, `plans/2026.csv`, `plans/2025.csv`, `shared.csv`, `equivalents.csv`, `programs.toml`, `loader.py`, `resolve.py`), `src/seatwatch/main.py` (a `handbooks` subcommand; hot), `tests/handbooks/`. No frontend.
Milestone: R3-A (starts), owner review in R3-C

## Work

Evidence: `evidence/round3.md` "Handbooks". Owner, 2026-12-09: a student follows the
handbook of their entry year, and category contents differ significantly between years.
Decision 36: one-time agent extraction, owner review, committed tables; rules resolved
against the live course list at build time.

Scope: the engine plus the 2026 (Y1) and 2025 (Y2) handbooks, which cover the new and the
old framework. Ticket 33 adds 2021–2024 with the same format and no code changes.

1. **Extract** each handbook (`~/Documents/Codex/2026-12-06/referenced-chatgpt-conversation-this-is-an/outputs/NU Academic Handbook <year>*.pdf`;
   2021 and 2022 text via pdfplumber, the 2023–2026 Canva captures via tesseract at 2×,
   reading the page image where a grid is garbled). One row per (program, category, item):
   `handbook_year, program, school, category, tag, kind, item, source_page`, where
   - `kind` is `list` (item = a course code, cross-lists as written), `rule` (item in the
     small rule language below) or `shared` (item = a `shared.csv` list id);
   - `tag` is the short filter label (`Major req`, `Tech elective`, `NatSci elective`,
     `SocSci elective`, `Hum elective`, `Kazakh`, `Ethics`, `Writing core`, `ASC 200`,
     `AI literacy`, `Sustainability`, `Open Box`, track names such as `BBA: Finance`);
   - general, open and free electives are not extracted (they match almost everything).
   Title-only lists (ECE electives) are mapped to codes with the term's catalog titles; an
   unmatched title stays a row with `item` empty and goes on the review list.
2. **Rule language** (`resolve.py`): `dept:PHYS,CHEM,BIOL,GEOL level>=100`,
   `dept:CSCI level>=200 !required`, `!code:HST 100`, combinable with spaces; `!required`
   excludes the same program's `Major req` items. Cross-listed courses match on any code;
   old codes map to new through `handbooks/equivalents.csv` (old code, new code), seeded
   with the WCS → ASC rows of `src/seatwatch/forecast/equivalents.py` / estimator spec §3.2.1
   (`WCS 300`→`ASC 300`, `WCS 301`→`ASC 301`, `WCS 200`→`ASC 201`, `WCS 240`→`ASC 202`). Keep
   in sync with `forecast/equivalents.py`.
3. **Program map** (`programs.toml`): per handbook year, program name → (school, the
   priority list's canonical major from `priorities/aliases.toml`), so a profile's major
   and year pick one program table. Academic year runs **`Fall X -> Spring X+1 -> Summer X+1`**
   (`acad_year_start = year if season == "Fall" else year - 1`). Entry year =
   `acad_year_start - (year of study - 1)`: for Fall 2026 and Spring 2027 (`acad_year_start = 2026`),
   Y1 = 2026, Y2 = 2025, Y3 = 2024, Y4 = 2023, Y5+ = 2022 (with 2021 also loadable).
4. **Recommended study plans in the same pass (optional for cutover, off v8's critical path)**
   (`plans/2026.csv`, `plans/2025.csv`, and `load_study_plans()` in `loader.py`, plain Python —
   no pandas/sklearn): while reading each program's pages for category tags, also capture its
   semester-by-semester recommended 4-year schedule if cheap (saved for post-Spring-2027 estimator
   testing — estimator v8 no longer depends on handbooks, Decision 23). Schema:
   `handbook_year, program, study_year, term, course, source_page` (`study_year` integer `1..6`,
   `term` in `Fall|Spring`, program name matching `programs.toml`). Seed `plans/2026.csv` from
   `output/estimator/bt/plans2026.csv` (read-only); capture `plans/2025.csv` during the 2025
   handbook pass (or defer `plans/2025.csv` if schedule grids slow down tag extraction).
5. **Review gate**: `seatwatch handbooks review --year <y>` prints, per program, each
   category with its resolved course count for Spring 2027, every empty or unmatched
   row, and the recommended study-plan row count per program/year/term. The ticket ends
   `ready-for-human` until the owner signs off each year in Comments.

## Done when

- `2026.csv`, `2025.csv` and `shared.csv` exist (plus `plans/*.csv` for any study plans captured
  in the same pass), every row has a `source_page`, and
  `uv run pytest tests/handbooks` passes: the rule language (5+ cases), cross-list and
  WCS→ASC matching, entry-year mapping (`Fall X -> Spring X+1 -> Summer X+1`), `load_study_plans()`
  when plan files are present, and spot checks against the evidence (2026 CS
  Tech elective includes `PHYS 421` and all 18 named courses; 2021 CS Tech elective has the
  6 named courses (only if 33 has landed; else skip); 2026 core has `SCAI 101` as `AI literacy`; 2025 has `Writing core`).
- `seatwatch handbooks review --year 2026` prints no unmatched rows other than those
  listed in Comments with a reason.
- `make check-fast`.

## Comments

- 2026-12-15: The CSV `kind` field accepts an optional requirement prefix, as in
  `choice:list` for alternatives and `conditional:list` for a placement-dependent
  requirement such as ASC 100. Use `required:` for unconditional requirements
  and `elective:` for electives when an explicit override is needed. Plain
  `list` defaults to required for Major requirements and Core Curriculum tags.
  Plain `rule` and `shared` default to choice in those groups. Other tags
  default to elective. Mark literal alternatives even if only one course is
  offered. Put a shared list's prefix on the programme row that references it.

- 2026-12-10: unified handbook study-plan extraction (`plans/2026.csv`, `plans/2025.csv`, `load_study_plans()`) into this ticket's single pass so estimator v8 (ticket 10) shares the same parsed tables without OCR-ing the PDFs twice; clarified academic year `Fall X -> Spring X+1 -> Summer X+1` and updated stale `forecast/equivalents.py` note (`c05ff204`).
- 2026-12-10 (Claude review fix): took study-plan extraction off v8's critical path (estimator Decision 23 dropped `D` from v8 for Spring 2027); keep study plans as cheap extra output for post-Spring-2027 testing, never blocking site tags.

- 2026-12-11: 2026 and 2025 category tables cover 20 and 21 programs respectively. Both
  reviews used the latest local Spring 2027 snapshot (416 course entries). The 2025 table of
  contents and program headings use SOE and SCAI, even where the body still refers to SEDS
  and SMG. Eurasian Business and Humanities and Digital Technologies use their handbook names
  pending priority-list aliases. Check the 2025 School of Medicine label against the
  six-year schedule on pp. 84–87.
- 2026 owner review first: confirm Open Box eligibility (the handbook names the requirement
  without an approved code list), the Eurasian Business approved list and Russian language
  prefix on p. 11, Chemistry's duplicate printed lecture/lab codes on p. 18, and
  Biological Sciences' p. 49 research course (`BIOL 356` there, `BIOL 355` on p. 50 and in
  the catalog). The p. 41 CS image confirms all 18 named courses and prints `ELCE 307`.
  Then check the engineering schedule grids on pp. 25–38 and the six-year medical grids on
  pp. 47–48.
- 2025 owner review first: verify engineering grids on pp. 47–68, especially the unnamed
  title codes on pp. 55–56 and 59. Check how the registrar's repurposed `WCS 150/ASC 100`
  and `WCS 210/ASC 200` should count for the old writing core. The engine follows printed
  aliases and applies the four explicitly requested WCS-to-ASC renumberings.
- Both years: the available catalog has course codes and titles but no non-science-major
  designation for the CS/Robotics natural-science rules or approval lists for
  advisor-dependent electives. The tags express course-level candidates. Confirm these
  exclusions, non-major electives that appear in the shared “either” list, and
  school-wide technical elective coverage with advising before sign-off.
- The 2026 study-plan seed supplied 486 corroborated rows after reconciling its page
  indices with the Canva capture. Fourteen distinct program-page-course entries lacked independent
  verification of the code on the corresponding page and were left out. The seed
  omitted Humanities and Digital Technologies. Treat its semester placements as
  provisional. 2025 study plans are deferred because the schedule grids required
  separate extraction.
- 2026-12-11 verification: all category and study-plan rows have source pages.
  `uv run pytest tests/handbooks` passed (19 passed, 2021 skipped until ticket 33).
  Both `seatwatch handbooks review` commands completed. The findings below account
  for the unmatched rows. `make check-fast` hit the sandbox's loopback bind
  restriction in the subscription runtime test. With that test deselected, Ruff,
  ty, and pytest passed (723 passed, 9 skipped).

- 2026-12-11 (second OCR pass, each fix checked on the page image): fixed misread or missing
  codes. 2026: `MATH 273` and `MATH 361` (were 278, 362), `BIOL 355` (was 356, so p. 49 and
  p. 50 agree), removed `BIOL 472` and `MINE 206` (not printed), added `ROBT 304`, `GEOL 305`,
  `MINE 404` and `MSRB 621`. 2025: `GEOL 303` (was 308, p. 61), `PETE 203` (208), `CHME 452`
  (482), `MOSP 745` (748), `MSRG 810` (610), added `CEE 305`, `MATH 310` (Mining), `NUSM 304`,
  `MOSP 642`, `MPSY 850` and `MSCP 720` (p. 87). The unmatched lists below predate these fixes.
  Some codes now name another course in the catalog: `MINE 402`/`MINE 403` "Coal Mining",
  `CHME 352`, `MAE 205`, `MAE 307`.
- The owner reviews and signs off at https://claude.ai/artifact/Aw2tAjYfXdJCLsGP6G5eCz (private);
  answers are in its `reviews` collection (`status` ok or fix, `choice`, `note`, `label`).

- 2026-12-11 (owner review): every 2025 category is accepted, and every flagged 2026 category
  is answered. Unanswered: 55 unflagged 2026 categories. Decisions: count both
  `WCS 150/ASC 100` and `WCS 210/ASC 200` for the 2025 writing core; tag all 100-level and
  above science courses as natural science electives; medicine stays under SOM; the Eurasian
  Business approved list stays empty; Open Box is one special course with no printed code, so
  its row stays empty; `SSH 111` is the only Sustainability course.
- 2026-12-11 (sign-off): the owner accepted the 55 unflagged categories too. 2026 and 2025 are
  signed off.
- 2026-12-11 (corrections): Chemistry uses `CHEM 331L` and `CHEM 341` where p. 18 prints
  duplicate codes (p. 20 prints both correctly). Physics gains `PHYS 395`, which the p. 21
  table omits and the p. 23 schedule requires. `KFL 202` is already tagged for the BA
  programs; p. 62 does not require it for the others.

<details>
<summary>2026 Spring 2027 review findings (656 program-row messages)</summary>

341 distinct listed items below had no Spring 2027 catalog match after cross-list and
renumbering resolution. Examples include inactive electives, seasonal KAZ/KFL courses, and
legacy medical codes.

`ANT 275`, `ANT 306`, `ANT 385/WLL 385`, `BBA 202`, `BBA 208`, `BBA 210`, `BBA 230`, `BBA 331`,
`BBA 333`, `BBA 335`, `BBA 341`, `BBA 343`, `BBA 345`, `BBA 351`, `BBA 399`, `BBA 431`, `BBA
433`, `BBA 441`, `BBA 451`, `BBA 453`, `BBA 499`, `BIOL 105`, `BIOL 120L`, `BIOL 320`, `BIOL
331L`, `BIOL 333`, `BIOL 340`, `BIOL 352`, `BIOL 356`, `BIOL 363`, `BIOL 378`, `BIOL 380`, `BIOL
385`, `BIOL 418`, `BIOL 444`, `BIOL 450L`, `BIOL 455`, `BIOL 456`, `BIOL 460`, `BIOL 468`, `BIOL
470`, `BIOL 472`, `BIOL 480`, `BIOL 488`, `BIOL 490`, `CEE 200`, `CEE 201`, `CEE 204`, `CEE
300`, `CEE 302`, `CEE 304`, `CEE 306`, `CEE 351`, `CEE 401`, `CEE 450`, `CEE 451`, `CEE 452`,
`CEE 453`, `CEE 456`, `CEE 457`, `CEE 459`, `CEE 460`, `CEE 461`, `CEE 462`, `CEE 463`, `CEE
464`, `CEE 465`, `CEE 467`, `CEE 468`, `CHEM 189C`, `CHEM 220`, `CHEM 331`, `CHEM 350`, `CHEM
350L`, `CHEM 410`, `CHEM 432`, `CHEM 440`, `CHEM 442`, `CHEM 471`, `CHEM 488`, `CHEM 493`, `CHEM
494`, `CHME 200`, `CHME 201`, `CHME 222`, `CHME 300`, `CHME 301`, `CHME 302`, `CHME 305`, `CHME
351`, `CHME 353`, `CHME 354`, `CHME 400`, `CHME 401`, `CHME 402`, `CHME 450`, `CHME 451`, `CHME
452`, `CHME 453`, `CHME 455`, `CHME 456`, `CHME 457`, `CHME 458`, `CHME 460`, `CSCI 231`, `CSCI
235`, `CSCI 341`, `CSCI 361`, `CSCI 390`, `CSCI 408`, `ELCE 200`, `ELCE 203`, `ELCE 203L`, `ELCE
204`, `ELCE 301`, `ELCE 304`, `ELCE 306`, `ELCE 307`, `ELCE 350`, `ELCE 399`, `ELCE 461`, `ELCE
462`, `ELCE 465`, `ENG 100`, `ENG 200`, `GEOL 201`, `GEOL 202`, `GEOL 203`, `GEOL 206`, `GEOL
207`, `GEOL 302`, `GEOL 303`, `GEOL 305`, `GEOL 310`, `GEOL 401`, `GEOL 402`, `GEOL 404`, `GEOL
407`, `GEOL 408`, `GEOL 410`, `HST 121`, `HST 205`, `HST 210`, `HST 223`, `HST 336`, `HST 424`,
`HUM 498`, `HUM 499`, `KAZ 150`, `KFL 101`, `KFL 201`, `LING 261`, `LING 270`, `LING 277`, `LING
346`, `LING 378`, `LING 431`, `MAC 960`, `MAC 961`, `MAC 962`, `MAC 963`, `MAE 201`, `MAE 202`,
`MAE 300`, `MAE 301`, `MAE 303`, `MAE 307`, `MAE 353`, `MAE 400`, `MAE 401`, `MAE 466`, `MANS
811`, `MATH 278`, `MATH 362`, `MATH 417`, `MATH 441`, `MATH 446`, `MATH 449`, `MATH 477`, `MBSB
611`, `MBSB 612`, `MBSB 613`, `MBSB 614`, `MBSB 615`, `MBSB 616`, `MBSB 617`, `MCPC 933`, `MFAM
860`, `MICE 932`, `MILS 401`, `MINE 206`, `MINE 301`, `MINE 302`, `MINE 310`, `MINE 401`, `MINE
402`, `MINE 405`, `MINE 406`, `MINE 407`, `MINE 408`, `MINE 411`, `MINE 412`, `MINE 413`, `MINE
489`, `MMED 820`, `MOBG 830`, `MOSP 641`, `MOSP 642`, `MOSP 731`, `MOSP 732`, `MOSP 733`, `MOSP
734`, `MOSP 735`, `MOSP 736`, `MOSP 743`, `MOSP 744`, `MOSP 745`, `MPCB 601`, `MPCB 602`, `MPCB
603`, `MPCB 605`, `MPCB 701`, `MPCB 703`, `MPCB 704`, `MPCL 800`, `MPED 832`, `MPPS 631`, `MPPS
632`, `MPPS 633`, `MPPS 733`, `MPSY 850`, `MSCP 720`, `MSRB 622`, `MSRB 712`, `MSRG 810`, `NUSM
101`, `NUSM 102`, `PETE 201`, `PETE 301`, `PETE 302`, `PETE 303`, `PETE 304`, `PETE 400`, `PETE
405`, `PHIL 211`, `PHIL 212`, `PHIL 320`, `PHIL 330`, `PHIL 360`, `PHIL 363`, `PHIL 380`, `PHYS
201`, `PHYS 221`, `PHYS 261`, `PHYS 291`, `PHYS 299`, `PHYS 315`, `PHYS 361`, `PHYS 399`, `PHYS
411`, `PHYS 421`, `PHYS 433`, `PHYS 443`, `PHYS 452`, `PHYS 453`, `PHYS 463`, `PHYS 465`, `PHYS
470`, `PHYS 473`, `PHYS 476`, `PHYS 495`, `PHYS 498`, `PLS 102`, `PLS 120`, `PLS 210`, `PLS
211`, `PLS 325`, `PLS 326`, `PLS 329`, `PLS 422`, `PLS 426`, `ROBT 201`, `ROBT 203`, `ROBT 205`,
`ROBT 301`, `ROBT 303`, `ROBT 305`, `ROBT 307`, `ROBT 310`, `ROBT 402`, `ROBT 403`, `ROBT 407`,
`ROBT 414`, `ROBT 491`, `SMG 100`, `SMG 210`, `SOC 325`, `SOC 498`, `TUR 230`, `TUR 231`, `TUR
271/HST 271`, `TUR 375`, `TUR 411`, `TUR 454`, `TUR 455`, `TUR 480/LING 480`, `TUR 555`, `WCS
101`, `WCS 135`, `WCS 160`, `WCS 201`, `WCS 203`, `WCS 204`, `WCS 205`, `WCS 206`, `WCS 220`,
`WCS 230`, `WCS 250`, `WCS 270`, `WCS 302`, `WCS 304`, `WCS 305`, `WCS 360/WLL 360`, `WCS 361`,
`WCS 362`, `WCS 363`, `WCS 390`, `WCS 391`, `WCS 392`, `WCS 393`, `WCS 394`, `WCS 462`, `WCS
465`, `WLL 121`, `WLL 201`, `WLL 209`, `WLL 237`, `WLL 241`, `WLL 300`, `WLL 301`, `WLL 457`.

Rules with no eligible catalog entry:

- p. 11, Kazakh or Russian language (`dept:RFL`) has no Spring 2027 entry.

Empty rows in the review output:

- p. 11, Approved business elective list — the handbook refers to a separate approved list.
- p. 18, Biochemistry I lecture (duplicate printed code) — the page repeats a code for distinct
  courses.
- p. 18, Physical Chemistry I laboratory (duplicate printed code) — the page repeats a code for
  distinct courses.
- p. 30, Computer engineering titles without an unambiguous Spring 2027 catalog match — Computer
  Networks, Computer Networks Laboratory, Introduction to Computer Architecture, Reconfigurable
  Computing and FPGAs, Embedded Systems, Software Engineering, Operating Systems, Database
  Systems, Introduction to Image Processing and Computer Vision, Wireless Sensor Networks,
  Numerical Optimization Techniques for Engineers, Machine Learning with Python.
- p. 30, Devices and circuits titles without an unambiguous Spring 2027 catalog match — Solid
  State Devices, Modern Characterizations for Semiconductor Industry, Fundamentals of Photonics,
  Electromagnetics, Analog Circuit Design, Design of Application Specific Electronic Circuits,
  Reconfigurable Computing and FPGAs, Embedded Systems, Fundamentals of Biomedical Engineering
  and Biophysics, Numerical Optimization Techniques for Engineers, Machine Learning with Python.
- p. 30, Power engineering and control systems titles without an unambiguous Spring 2027 catalog
  match — Linear Control Systems, Renewable Energy and Electric Vehicles, Power Transmission and
  Distribution Systems, High Voltage, AC/DC, FACTS Devices, Industrial Automation, Electric
  Drives and Motion Control Systems, Power Electronics, Modern Control Theory, Numerical
  Optimization Techniques for Engineers, Machine Learning with Python.
- p. 30, Signal processing and communications systems titles without an unambiguous Spring 2027
  catalog match — Digital Signal Processing, Computer Networks, Computer Networks Laboratory,
  Internet of Things, Electromagnetics, Fundamentals of Photonics, Introduction to Image
  Processing and Computer Vision, Wireless Sensor Networks, Antennas and Microwave, Advanced
  Digital Signal Processing, Numerical Optimization Techniques for Engineers, Machine Learning
  with Python.
- p. 32, Aerospace engineering titles without an unambiguous Spring 2027 catalog match — Vehicle
  Propulsion Systems, Flight Mechanics, Introduction to Aerospace Propulsion.
- p. 32, Design and analysis titles without an unambiguous Spring 2027 catalog match — Computer
  Aided Geometric Design, Advanced Topics in Computational Fluid Dynamics, Interdisciplinary
  Project - IDP.
- p. 32, Materials and manufacturing titles without an unambiguous Spring 2027 catalog match —
  Structural Mechanics II, Materials and Manufacturing II, Additive Manufacturing, Micro-
  Electro-Mechanical Systems (MEMS) and Microsystems technology.
- p. 32, System dynamics and control titles without an unambiguous Spring 2027 catalog match —
  Fundamentals of Multi-Body Dynamics, Advanced Control Systems and Industrial Automation.
- p. 32, Thermofluids and energy applications titles without an unambiguous Spring 2027 catalog
  match — Heating Ventilating & Air-Conditioning, Fire Engineering, Advanced Heat Transfer,
  Transport Phenomena and Operations, Multiphase Systems.
- p. 38, Petroleum engineering electives titles without an unambiguous Spring 2027 catalog match
  — Advanced Technologies in Drilling, Heavy Oil Resources and Recovery, Naturally Fractured
  Reservoirs, Production Enhancement, Reservoir Management, Surface Facilities, Probability and
  Geostatistics, Introduction to Data Science and Machine Learning, Gas Engineering.
- Open Box on pp. 9, 12, 14, 15, 16, 18, 21, 25, 27, 29, 31, 33, 35, 37, 40, 42, 44, 47, 49 —
  the pages specify no qualifying codes.

</details>

<details>
<summary>2025 Spring 2027 review findings (1182 program-row messages)</summary>

290 distinct listed items below had no Spring 2027 catalog match after cross-list and
renumbering resolution. Examples include inactive electives, seasonal KAZ/KFL courses, and
legacy medical codes.

`ANT 101`, `ANT 160`, `ANT 175`, `ANT 240`, `ANT 275`, `ANT 306`, `ANT 385`, `ANT 385/WLL 385`,
`ANT 498`, `BBA 202`, `BBA 210`, `BBA 230`, `BBA 331`, `BBA 333`, `BBA 335`, `BBA 341`, `BBA
343`, `BBA 345`, `BBA 351`, `BBA 399`, `BBA 431`, `BBA 433`, `BBA 441`, `BBA 451`, `BBA 453`,
`BBA 499`, `BIOL 105`, `BIOL 120L`, `BIOL 456`, `BIOL 490`, `CEE 200`, `CEE 201`, `CEE 204`,
`CEE 300`, `CEE 302`, `CEE 304`, `CEE 306`, `CEE 351`, `CEE 401`, `CEE 450`, `CEE 451`, `CEE
452`, `CEE 453`, `CEE 456`, `CEE 457`, `CEE 459`, `CEE 460`, `CEE 461`, `CEE 462`, `CEE 463`,
`CEE 464`, `CEE 465`, `CEE 467`, `CEE 468`, `CHEM 220`, `CHEM 331`, `CHEM 331L`, `CHEM 341`,
`CHEM 350`, `CHEM 350L`, `CHEM 410`, `CHEM 412`, `CHEM 432`, `CHEM 442`, `CHEM 471`, `CHEM 488`,
`CHEM 493`, `CHEM 494`, `CHME 200`, `CHME 201`, `CHME 222`, `CHME 300`, `CHME 301`, `CHME 302`,
`CHME 305`, `CHME 351`, `CHME 353`, `CHME 354`, `CHME 400`, `CHME 401`, `CHME 402`, `CHME 450`,
`CHME 451`, `CHME 453`, `CHME 455`, `CHME 456`, `CHME 457`, `CHME 458`, `CHME 460`, `CHME 482`,
`CSCI 231`, `CSCI 235`, `CSCI 341`, `CSCI 361`, `CSCI 390`, `CSCI 408`, `ELCE 200`, `ELCE 203`,
`ELCE 203L`, `ELCE 204`, `ELCE 301`, `ELCE 304`, `ELCE 306`, `ELCE 307`, `ELCE 309`, `ELCE 350`,
`ELCE 399`, `ELCE 461`, `ELCE 462`, `ELCE 465`, `ENG 100`, `ENG 200`, `ENG 300`, `GEOL 201`,
`GEOL 202`, `GEOL 203`, `GEOL 206`, `GEOL 207`, `GEOL 302`, `GEOL 305`, `GEOL 308`, `GEOL 310`,
`GEOL 401`, `GEOL 402`, `GEOL 404`, `GEOL 407`, `GEOL 410`, `HST 498`, `KAZ 150`, `KFL 101`,
`KFL 201`, `MAC 960`, `MAC 961`, `MAC 962`, `MAC 963`, `MAE 200`, `MAE 201`, `MAE 202`, `MAE
300`, `MAE 301`, `MAE 303`, `MAE 307`, `MAE 353`, `MAE 400`, `MAE 401`, `MAE 466`, `MANS 811`,
`MATH 417`, `MATH 441`, `MATH 446`, `MATH 449`, `MATH 477`, `MBSB 611`, `MBSB 612`, `MBSB 613`,
`MBSB 614`, `MBSB 615`, `MBSB 616`, `MBSB 617`, `MCPC 933`, `MFAM 860`, `MICE 932`, `MILS 401`,
`MINE 301`, `MINE 302`, `MINE 401`, `MINE 402`, `MINE 405`, `MINE 406`, `MINE 407`, `MINE 408`,
`MINE 489`, `MMED 820`, `MOBG 830`, `MOSP 641`, `MOSP 731`, `MOSP 732`, `MOSP 733`, `MOSP 734`,
`MOSP 735`, `MOSP 736`, `MOSP 743`, `MOSP 744`, `MOSP 748`, `MPCB 601`, `MPCB 602`, `MPCB 603`,
`MPCB 605`, `MPCB 701`, `MPCB 703`, `MPCB 704`, `MPCL 800`, `MPED 832`, `MPPS 631`, `MPPS 632`,
`MPPS 633`, `MPPS 733`, `MSCP 720`, `MSRB 621`, `MSRB 622`, `MSRB 712`, `MSRG 610`, `NUSM 101`,
`NUSM 102`, `PETE 201`, `PETE 208`, `PETE 301`, `PETE 302`, `PETE 303`, `PETE 304`, `PETE 400`,
`PETE 401`, `PETE 405`, `PETE 408`, `PETE 409`, `PETE 410`, `PETE 421`, `PHIL 211`, `PHIL 212`,
`PHYS 221`, `PHYS 261`, `PHYS 315`, `PHYS 361`, `PHYS 395`, `PHYS 399`, `PHYS 452`, `PHYS 465`,
`PHYS 470`, `PHYS 473`, `PLS 102`, `PLS 120`, `PLS 210`, `PLS 211`, `PLS 325`, `PLS 326`, `PLS
329`, `PLS 422`, `PLS 426`, `ROBT 201`, `ROBT 203`, `ROBT 205`, `ROBT 301`, `ROBT 303`, `ROBT
305`, `ROBT 307`, `ROBT 310`, `ROBT 402`, `ROBT 403`, `ROBT 407`, `ROBT 414`, `ROBT 491`, `SMG
100`, `SMG 200`, `SMG 210`, `SOC 325`, `SOC 498`, `TUR 230`, `TUR 231`, `TUR 271/HST 271`, `TUR
375`, `TUR 411`, `TUR 454`, `TUR 455`, `TUR 480/LING 480`, `TUR 555`, `WCS 101`, `WCS 135`, `WCS
160`, `WCS 201`, `WCS 203`, `WCS 204`, `WCS 205`, `WCS 206`, `WCS 220`, `WCS 230`, `WCS 250`,
`WCS 270`, `WCS 302`, `WCS 304`, `WCS 305`, `WCS 360/WLL 360`, `WCS 361`, `WCS 362`, `WCS 363`,
`WCS 390`, `WCS 391`, `WCS 392`, `WCS 462`, `WCS 465`, `WLL 498`.

Empty rows in the review output:

- p. 55, Devices and circuits titles without an unambiguous Spring 2027 catalog match — Solid
  State Devices, Modern Characterizations for Semiconductor Industry, Fundamentals of Photonics,
  Electromagnetics, Analog Circuit Design, Design of Application Specific Electronic Circuits,
  Reconfigurable Computing and FPGAs, Embedded Systems, Fundamentals of Biomedical Engineering
  and Biophysics, Numerical Optimization Techniques for Engineers, Machine Learning with Python.
- p. 55, Power engineering and control systems titles without an unambiguous Spring 2027 catalog
  match — Linear Control Systems, Renewable Energy and Electric Vehicles, Power Transmission and
  Distribution Systems, High Voltage, AC/DC, FACTS Devices, Industrial Automation, Electric
  Drives and Motion Control Systems, Power Electronics, Modern Control Theory, Numerical
  Optimization Techniques for Engineers, Machine Learning with Python.
- p. 56, Computer engineering titles without an unambiguous Spring 2027 catalog match — Computer
  Networks, Computer Networks Laboratory, Introduction to Computer Architecture, Reconfigurable
  Computing and FPGAs, Embedded Systems, Software Engineering, Operating Systems, Database
  Systems, Introduction to Image Processing and Computer Vision, Wireless Sensor Networks,
  Numerical Optimization Techniques for Engineers, Machine Learning with Python.
- p. 56, Signal processing and communications systems titles without an unambiguous Spring 2027
  catalog match — Digital Signal Processing, Computer Networks, Computer Networks Laboratory,
  Internet of Things, Electromagnetics, Fundamentals of Photonics, Introduction to Image
  Processing and Computer Vision, Wireless Sensor Networks, Antennas and Microwave, Advanced
  Digital Signal Processing, Numerical Optimization Techniques for Engineers, Machine Learning
  with Python.
- p. 59, Aerospace engineering titles without an unambiguous Spring 2027 catalog match — Vehicle
  Propulsion Systems, Flight Mechanics, Introduction to Aerospace Propulsion.
- p. 59, Design and analysis titles without an unambiguous Spring 2027 catalog match — Computer
  Aided Geometric Design, Advanced Topics in Computational Fluid Dynamics, Interdisciplinary
  Project - IDP.
- p. 59, Materials and manufacturing titles without an unambiguous Spring 2027 catalog match —
  Structural Mechanics II, Materials and Manufacturing II, Additive Manufacturing, Micro-
  Electro-Mechanical Systems (MEMS) and Microsystems technology.
- p. 59, System dynamics and control titles without an unambiguous Spring 2027 catalog match —
  Fundamentals of Multi-Body Dynamics, Advanced Control Systems and Industrial Automation.
- p. 59, Thermofluids and energy applications titles without an unambiguous Spring 2027 catalog
  match — Heating Ventilating & Air-Conditioning, Fire Engineering, Advanced Heat Transfer,
  Transport Phenomena and Operations, Multiphase Systems.

</details>
