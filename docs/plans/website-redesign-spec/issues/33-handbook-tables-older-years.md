# 33: Handbook category tables: entry years 2021–2024

Status: ready-for-human
Blocked by: 31 (format and engine)
Size: pattern
Touches: `src/seatwatch/handbooks/2021.csv`…`2024.csv`, `src/seatwatch/handbooks/plans/2021.csv`…`2024.csv`, `programs.toml`, `shared.csv` (old-framework shared lists), `equivalents.csv`, `tests/handbooks/`.
Milestone: R3-A (starts), owner review in R3-C

## Work

Same method and format as 31, for entry years 2024 (Y3), 2023 (Y4), 2022 and 2021 (Y5+ /
historical backtest cohorts under `Fall X -> Spring X+1 -> Summer X+1`).
2021 and 2022 extract cleanly with pdfplumber (`NU Academic Handbook 2021.pdf`,
`… 2022.pdf`, not the 2022 Canva copy); 2023 and 2024 need OCR. Programs and schools
differ (SEDS and SMG; Anthropology, History, WLLC).

In the **same pass**, emit `src/seatwatch/handbooks/plans/2021.csv`…`2024.csv` in ticket 31's
study-plan schema (`handbook_year, program, study_year, term, course, source_page`) where cheap
(saved for post-Spring-2027 estimator testing — **off v8's critical path**, estimator Decision 23):
- `plans/2021.csv` and `plans/2022.csv`: extract cleanly from native text (reference parser:
  `output/estimator/bt/handbook.py`, read-only).
- `plans/2024.csv`: seed from `output/estimator/bt/plans2024.csv` (read-only).
- `plans/2023.csv`: capture during the 2023 OCR pass if cheap, or defer if grids slow down tags.

No code changes: if the engine needs one, note it in Comments and make it in a follow-up to 31's files.

## Done when

- Four category CSVs (`2021.csv`…`2024.csv`) exist (plus `plans/*.csv` for any study plans
  captured in the same pass, at least native-text `2021`/`2022` and seeded `2024`)
  with `source_page` on every row; `uv run pytest tests/handbooks` passes
  with spot checks: 2021 CS Tech elective has MATH 351/407/417, PHYS 270, ROBT 310/407;
  2024 adds MATH 322 and ROBT 205/305/414; 2023 has `Writing core`; `load_study_plans()` loads
  present plan files cleanly and every program maps through `programs.toml`.
- `seatwatch handbooks review --year <y>` for each year prints no unexplained unmatched rows.
- Ends `ready-for-human` until the owner signs off each year in Comments.
- `make check-fast`.

## Comments

### 2026-12-15 Inferred codes

Physics and Medical Sciences use the same year’s Anthropology Ethics options as `choice:list` rows. Each row cites the page that states the programme’s own requirement.

The Medical Sciences “Any SSH course” rule replaces the humanities-or-social-science proxy for that slot. The separate Social Science elective still uses its shared list. The SSH rule excludes required courses and follows the school outlines (2021 p. 11, 2022 p. 5, 2023 p. 6 and 2024 p. 8). Chemistry and Physics are in SSH in all four outlines. The Turkic Studies prefix follows the 2021 department listing (p. 71) and the course list effective Fall 2021 (2023 p. 82 and 2024 p. 90). Biological Sciences, Economics and Mathematics are in SSH for 2021 and 2022.

Computing accepts any CSCI course or `ENG 101 Programming for Engineers`, the non-CSCI engineering programming course identified in the handbook schedules and historical enrollment records.

| Year | Requirement page | SSH rule |
| --- | --- | --- |
| 2021 | 69 | `dept:ANT,BIOL,CHEM,ECON,FRE,HST,KAZ,KFL,LING,MATH,PHIL,PHYS,PLS,REL,SOC,SPA,TUR,WCS,WLL !required` |
| 2022 | 76 | `dept:ANT,BIOL,CHEM,ECON,FRE,HST,KAZ,KFL,LING,MATH,PHIL,PHYS,PLS,REL,SOC,SPA,TUR,WCS,WLL !required` |
| 2023 | 71 | `dept:ANT,CHEM,FRE,HST,KAZ,KFL,LING,PHIL,PHYS,PLS,REL,SOC,SPA,TUR,WCS,WLL !required` |
| 2024 | 81 | `dept:ANT,CHEM,FRE,HST,KAZ,KFL,LING,PHIL,PHYS,PLS,REL,SOC,SPA,TUR,WCS,WLL !required` |

| Year | Programme | Title or requirement | Code | Match source |
| --- | --- | --- | --- | --- |
| 2021 | Electrical and Computer Engineering | Database Systems | `CSCI 341` | 2021 handbook p. 56 |
| 2021 | Electrical and Computer Engineering | Digital Signal Processing | `ELCE 307` | 2021 handbook p. 47 |
| 2021 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2021 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2021 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2021 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2021 handbook p. 59 |
| 2021 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2021 handbook p. 59 |
| 2021 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2021 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2021 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2021 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2021 | Electrical and Computer Engineering | Software Engineering | `CSCI 361` | 2021 handbook p. 56 |
| 2021 | Electrical and Computer Engineering | Solid State Devices | `ELCE 204` | 2021 handbook p. 47 |
| 2021 | Geology | Exploration Geology & Geophysics | `GEOL 407` | 2024 handbook p. 60 |
| 2021 | Mechanical and Aerospace Engineering | Advanced Topics in Computational Fluid Dynamics | `MAE 460` | Spring 2025 enrollment database |
| 2021 | Mechanical and Aerospace Engineering | Heating Ventilating & Air-Conditioning | `MAE 467` | Fall 2025 enrollment database |
| 2021 | Mechanical and Aerospace Engineering | Materials and Manufacturing II | `MAE 456` | Spring 2025 enrollment database |
| 2021 | Mechanical and Aerospace Engineering | Structural Mechanics II | `MAE 350` | Spring 2025 enrollment database |
| 2021 | Mechanical and Aerospace Engineering | Vehicle Propulsion Systems | `MAE 351` | Spring 2025 enrollment database |
| 2021 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 210` | 2021 handbook p. 15 (Anthropology) |
| 2021 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 211` | 2021 handbook p. 15 (Anthropology) |
| 2021 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 212` | 2021 handbook p. 15 (Anthropology) |
| 2021 | Medical Sciences | Programming for Engineers | `ENG 101` | 2021 handbook p. 43 (engineering schedule) |
| 2021 | Petroleum Engineering | Advanced Technologies in Drilling | `PETE 421` | 2025 handbook p. 68 |
| 2021 | Petroleum Engineering | Surface Facilities | `PETE 409` | 2025 handbook p. 68 |
| 2021 | Physics | School applied ethics course | `PHIL 210` | 2021 handbook p. 15 (Anthropology) |
| 2021 | Physics | School applied ethics course | `PHIL 211` | 2021 handbook p. 15 (Anthropology) |
| 2021 | Physics | School applied ethics course | `PHIL 212` | 2021 handbook p. 15 (Anthropology) |
| 2022 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2022 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2022 | Electrical and Computer Engineering | Database Systems | `CSCI 341` | 2022 handbook p. 60 |
| 2022 | Electrical and Computer Engineering | Design of Application Specific Electronic Circuits | `ELCE 459` | Spring 2025 enrollment database |
| 2022 | Electrical and Computer Engineering | Digital Signal Processing | `ELCE 307` | 2022 handbook p. 53 |
| 2022 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2022 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2022 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2022 handbook p. 64 |
| 2022 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2022 handbook p. 64 |
| 2022 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2022 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2022 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2022 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2022 | Electrical and Computer Engineering | Renewable Energy and Electric Vehicles | `ELCE 452` | Fall 2026 enrollment database |
| 2022 | Electrical and Computer Engineering | Software Engineering | `CSCI 361` | 2022 handbook p. 60 |
| 2022 | Electrical and Computer Engineering | Solid State Devices | `ELCE 204` | 2022 handbook p. 53 |
| 2022 | Geology | Exploration Geology & Geophysics | `GEOL 407` | 2024 handbook p. 60 |
| 2022 | Mechanical and Aerospace Engineering | Additive Manufacturing | `MAE 450` | Fall 2025 enrollment database |
| 2022 | Mechanical and Aerospace Engineering | Advanced Topics in Computational Fluid Dynamics | `MAE 460` | Spring 2025 enrollment database |
| 2022 | Mechanical and Aerospace Engineering | Heating Ventilating & Air-Conditioning | `MAE 467` | Fall 2025 enrollment database |
| 2022 | Mechanical and Aerospace Engineering | Materials and Manufacturing II | `MAE 456` | Spring 2025 enrollment database |
| 2022 | Mechanical and Aerospace Engineering | Structural Mechanics II | `MAE 350` | Spring 2025 enrollment database |
| 2022 | Mechanical and Aerospace Engineering | Vehicle Propulsion Systems | `MAE 351` | Spring 2025 enrollment database |
| 2022 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 210` | 2022 handbook p. 11 (Anthropology) |
| 2022 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 211` | 2022 handbook p. 11 (Anthropology) |
| 2022 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 212` | 2022 handbook p. 11 (Anthropology) |
| 2022 | Medical Sciences | Programming for Engineers | `ENG 101` | 2022 handbook p. 46 (engineering schedule) |
| 2022 | Petroleum Engineering | Advanced Technologies in Drilling | `PETE 421` | 2025 handbook p. 68 |
| 2022 | Petroleum Engineering | Introduction to Data Science and Machine Learning | `PETE 410` | 2025 handbook p. 68 |
| 2022 | Petroleum Engineering | Surface Facilities | `PETE 409` | 2025 handbook p. 68 |
| 2022 | Physics | School applied ethics course | `PHIL 210` | 2022 handbook p. 11 (Anthropology) |
| 2022 | Physics | School applied ethics course | `PHIL 211` | 2022 handbook p. 11 (Anthropology) |
| 2022 | Physics | School applied ethics course | `PHIL 212` | 2022 handbook p. 11 (Anthropology) |
| 2023 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2023 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2023 | Electrical and Computer Engineering | Database Systems | `CSCI 341` | 2023 handbook p. 60 |
| 2023 | Electrical and Computer Engineering | Design of Application Specific Electronic Circuits | `ELCE 459` | Spring 2025 enrollment database |
| 2023 | Electrical and Computer Engineering | Digital Signal Processing | `ELCE 307` | 2023 handbook p. 43 |
| 2023 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2023 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2023 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2023 handbook p. 64 |
| 2023 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2023 handbook p. 64 |
| 2023 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2023 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2023 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2023 | Electrical and Computer Engineering | Renewable Energy and Electric Vehicles | `ELCE 452` | Fall 2026 enrollment database |
| 2023 | Electrical and Computer Engineering | Software Engineering | `CSCI 361` | 2023 handbook p. 60 |
| 2023 | Electrical and Computer Engineering | Solid State Devices | `ELCE 204` | 2023 handbook p. 43 |
| 2023 | Geology | Exploration Geology & Geophysics | `GEOL 407` | 2024 handbook p. 60 |
| 2023 | Mechanical and Aerospace Engineering | Additive Manufacturing | `MAE 450` | Fall 2025 enrollment database |
| 2023 | Mechanical and Aerospace Engineering | Advanced Topics in Computational Fluid Dynamics | `MAE 460` | Spring 2025 enrollment database |
| 2023 | Mechanical and Aerospace Engineering | Heating Ventilating & Air-Conditioning | `MAE 467` | Fall 2025 enrollment database |
| 2023 | Mechanical and Aerospace Engineering | Materials and Manufacturing II | `MAE 456` | Spring 2025 enrollment database |
| 2023 | Mechanical and Aerospace Engineering | Structural Mechanics II | `MAE 350` | Spring 2025 enrollment database |
| 2023 | Mechanical and Aerospace Engineering | Vehicle Propulsion Systems | `MAE 351` | Spring 2025 enrollment database |
| 2023 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 210` | 2023 handbook p. 14 (Anthropology) |
| 2023 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 211` | 2023 handbook p. 14 (Anthropology) |
| 2023 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 212` | 2023 handbook p. 14 (Anthropology) |
| 2023 | Medical Sciences | Programming for Engineers | `ENG 101` | 2023 handbook p. 61 (engineering schedule) |
| 2023 | Petroleum Engineering | Advanced Technologies in Drilling | `PETE 421` | 2025 handbook p. 68 |
| 2023 | Petroleum Engineering | Introduction to Data Science and Machine Learning | `PETE 410` | 2025 handbook p. 68 |
| 2023 | Petroleum Engineering | Surface Facilities | `PETE 409` | 2025 handbook p. 68 |
| 2023 | Physics | School applied ethics course | `PHIL 210` | 2023 handbook p. 14 (Anthropology) |
| 2023 | Physics | School applied ethics course | `PHIL 211` | 2023 handbook p. 14 (Anthropology) |
| 2023 | Physics | School applied ethics course | `PHIL 212` | 2023 handbook p. 14 (Anthropology) |
| 2024 | Business Administration | Capstone | `BBA 499` | 2025 handbook p. 15 |
| 2024 | Business Administration | Data Analytics for Business | `BBA 208` | 2026 handbook p. 9 |
| 2024 | Business Administration | Entrepreneurship | `BBA 230` | 2025 handbook p. 14 |
| 2024 | Business Administration | Fundamentals of Marketing | `BBA 210` | 2025 handbook p. 14 |
| 2024 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2024 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2024 | Electrical and Computer Engineering | Database Systems | `CSCI 341` | 2024 handbook p. 69 |
| 2024 | Electrical and Computer Engineering | Design of Application Specific Electronic Circuits | `ELCE 459` | Spring 2025 enrollment database |
| 2024 | Electrical and Computer Engineering | Digital Signal Processing | `ELCE 307` | 2024 handbook p. 52 |
| 2024 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2024 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2024 handbook p. 52 |
| 2024 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2024 handbook p. 73 |
| 2024 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2024 handbook p. 73 |
| 2024 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2024 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2024 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2024 | Electrical and Computer Engineering | Renewable Energy and Electric Vehicles | `ELCE 452` | Fall 2026 enrollment database |
| 2024 | Electrical and Computer Engineering | Software Engineering | `CSCI 361` | 2024 handbook p. 69 |
| 2024 | Electrical and Computer Engineering | Solid State Devices | `ELCE 204` | 2024 handbook p. 52 |
| 2024 | Mechanical and Aerospace Engineering | Additive Manufacturing | `MAE 450` | Fall 2025 enrollment database |
| 2024 | Mechanical and Aerospace Engineering | Advanced Topics in Computational Fluid Dynamics | `MAE 460` | Spring 2025 enrollment database |
| 2024 | Mechanical and Aerospace Engineering | Heating Ventilating & Air-Conditioning | `MAE 467` | Fall 2025 enrollment database |
| 2024 | Mechanical and Aerospace Engineering | Materials and Manufacturing II | `MAE 456` | Spring 2025 enrollment database |
| 2024 | Mechanical and Aerospace Engineering | Structural Mechanics II | `MAE 350` | Spring 2025 enrollment database |
| 2024 | Mechanical and Aerospace Engineering | Vehicle Propulsion Systems | `MAE 351` | Spring 2025 enrollment database |
| 2024 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 210` | 2024 handbook p. 22 (Anthropology) |
| 2024 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 211` | 2024 handbook p. 22 (Anthropology) |
| 2024 | Medical Sciences | Ethics Core Curriculum Course | `PHIL 212` | 2024 handbook p. 22 (Anthropology) |
| 2024 | Medical Sciences | Programming for Engineers | `ENG 101` | 2024 handbook p. 45 (engineering schedule) |
| 2024 | Petroleum Engineering | Advanced Technologies in Drilling | `PETE 421` | 2025 handbook p. 68 |
| 2024 | Petroleum Engineering | Introduction to Data Science and Machine Learning | `PETE 410` | 2025 handbook p. 68 |
| 2024 | Petroleum Engineering | Surface Facilities | `PETE 409` | 2025 handbook p. 68 |
| 2024 | Physics | School applied ethics course | `PHIL 210` | 2024 handbook p. 22 (Anthropology) |
| 2024 | Physics | School applied ethics course | `PHIL 211` | 2024 handbook p. 22 (Anthropology) |
| 2024 | Physics | School applied ethics course | `PHIL 212` | 2024 handbook p. 22 (Anthropology) |
| 2025 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2025 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2025 | Electrical and Computer Engineering | Database Systems | `CSCI 341` | 2025 handbook p. 71 |
| 2025 | Electrical and Computer Engineering | Design of Application Specific Electronic Circuits | `ELCE 459` | Spring 2025 enrollment database |
| 2025 | Electrical and Computer Engineering | Digital Signal Processing | `ELCE 307` | 2025 handbook p. 54 |
| 2025 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2025 handbook p. 54 |
| 2025 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2025 handbook p. 54 |
| 2025 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2025 handbook p. 76 |
| 2025 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2025 handbook p. 76 |
| 2025 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2025 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2025 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2025 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2025 | Electrical and Computer Engineering | Renewable Energy and Electric Vehicles | `ELCE 452` | Fall 2026 enrollment database |
| 2025 | Electrical and Computer Engineering | Software Engineering | `CSCI 361` | 2025 handbook p. 71 |
| 2025 | Electrical and Computer Engineering | Solid State Devices | `ELCE 204` | 2025 handbook p. 54 |
| 2025 | Mechanical and Aerospace Engineering | Additive Manufacturing | `MAE 450` | Fall 2025 enrollment database |
| 2025 | Mechanical and Aerospace Engineering | Advanced Topics in Computational Fluid Dynamics | `MAE 460` | Spring 2025 enrollment database |
| 2025 | Mechanical and Aerospace Engineering | Heating Ventilating & Air-Conditioning | `MAE 467` | Fall 2025 enrollment database |
| 2025 | Mechanical and Aerospace Engineering | Materials and Manufacturing II | `MAE 456` | Spring 2025 enrollment database |
| 2025 | Mechanical and Aerospace Engineering | Structural Mechanics II | `MAE 350` | Spring 2025 enrollment database |
| 2025 | Mechanical and Aerospace Engineering | Vehicle Propulsion Systems | `MAE 351` | Spring 2025 enrollment database |
| 2026 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2026 | Electrical and Computer Engineering | Computer Networks Laboratory | `ELCE 304L` | Fall 2025 enrollment database |
| 2026 | Electrical and Computer Engineering | Database Systems | `CSCI 341` | 2026 handbook p. 40 |
| 2026 | Electrical and Computer Engineering | Design of Application Specific Electronic Circuits | `ELCE 459` | Spring 2025 enrollment database |
| 2026 | Electrical and Computer Engineering | Digital Signal Processing | `ELCE 307` | 2026 handbook p. 29 |
| 2026 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2026 handbook p. 29 |
| 2026 | Electrical and Computer Engineering | Electromagnetics | `ELCE 350` | 2026 handbook p. 29 |
| 2026 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2026 handbook p. 43 |
| 2026 | Electrical and Computer Engineering | Embedded Systems | `ROBT 305` | 2026 handbook p. 43 |
| 2026 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2026 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2026 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2026 | Electrical and Computer Engineering | Machine Learning with Python | `ELCE 455` | Spring 2025 enrollment database |
| 2026 | Electrical and Computer Engineering | Renewable Energy and Electric Vehicles | `ELCE 452` | Fall 2026 enrollment database |
| 2026 | Electrical and Computer Engineering | Software Engineering | `CSCI 361` | 2026 handbook p. 40 |
| 2026 | Electrical and Computer Engineering | Solid State Devices | `ELCE 204` | 2026 handbook p. 29 |
| 2026 | Mechanical and Aerospace Engineering | Additive Manufacturing | `MAE 450` | Fall 2025 enrollment database |
| 2026 | Mechanical and Aerospace Engineering | Advanced Topics in Computational Fluid Dynamics | `MAE 460` | Spring 2025 enrollment database |
| 2026 | Mechanical and Aerospace Engineering | Heating Ventilating & Air-Conditioning | `MAE 467` | Fall 2025 enrollment database |
| 2026 | Mechanical and Aerospace Engineering | Materials and Manufacturing II | `MAE 456` | Spring 2025 enrollment database |
| 2026 | Mechanical and Aerospace Engineering | Structural Mechanics II | `MAE 350` | Spring 2025 enrollment database |
| 2026 | Mechanical and Aerospace Engineering | Vehicle Propulsion Systems | `MAE 351` | Spring 2025 enrollment database |
| 2026 | Petroleum Engineering | Advanced Technologies in Drilling | `PETE 421` | 2025 handbook p. 68 |
| 2026 | Petroleum Engineering | Introduction to Data Science and Machine Learning | `PETE 410` | 2025 handbook p. 68 |
| 2026 | Petroleum Engineering | Surface Facilities | `PETE 409` | 2025 handbook p. 68 |

Owner questions for the remaining titles

- Does “Advanced Digital Signal Processing” refer to `ELCE 307` (Digital Signal Processing)?
- Does “Advanced Heat Transfer” refer to `MAE 400` (Heat Transfer)?
- Does “Communications Systems” refer to `ELCE 308` (Communication Systems)?
- Does “Computer Aided Geometric Design” refer to `MAE 201` (Computer Aided Design)?
- Does “Digital Image Processing” refer to `ROBT 310` (Image Processing)?
- Does “Fundamentals of Photonics” refer to `ELCE 486` (Photonics for Engineering)?
- Does “Interdisciplinary Project (IDP)” refer to `ELCE 311` (Interdisciplinary Design Project)?
- Does “Introduction to Image Processing and Computer Vision” refer to `ROBT 310` (Image Processing)?
- Does “Linear Control Systems” refer to `MAE 303` (Control Systems)?
- Does “Micro-Electro-Mechanical Systems (MEMS) and Microsystems Technology” refer to `MAE 463` (Micro-Electro-Mechanical Systems and Microsystems Technology)?
- Does “Modern Control Theory” refer to `ELCE 306` (Linear Control Theory)?
- Does “Naturally Fractures Reservoirs” refer to “Naturally Fractured Reservoirs”?
- Does “Numerical Optimization Techniques for Engineers” refer to `ELCE 458` (Numerical Optimization Techniques and Computer Applications)?
- Does “Power Systems Operation and Control” refer to `ELCE 303` (Power System Analysis)?
- Does “Probability and Geostatistics” refer to `ENG 201` (Applied Probability and Statistics)?
- Does “RF and Microwave Circuit Design” refer to `ELCE 466` (RF and Microwave Circuits)?
- Does “Renewable Energy and Storage Systems” refer to `ELCE 452` (Renewable Energy and Electric Vehicles)?
- Does “Wireless Sensor Networks” refer to `ELCE 462` (Wireless Networks)?

Open electives, approved lists and the duplicate-code exclusions remain in the year findings.

### 2026-12-15 Gemini fixes

Pages refer to `source_page` in the tables. For 2021, this is the 1-based PDF
index, one less than the printed page number. The 2022–2024 citations use the
printed page number, which matches the 1-based PDF index.

- **2021:** PDF p. 48 prints the ECE elective headings and title lists and omits
  the optional internship. Removed `ELCE 399`. P. 69 prints any Physics course,
  any BIOL course including a core course, and any SSH course. Added the
  Physics and Biology rules. P. 70 prints an uncoded Ethics Core Curriculum
  Course (6 ECTS). Added an empty Ethics row. Robotics p. 59 prints Kazakh
  Language in both Year 3 terms. Moved the citation from p. 58.
- **2022:** P. 50 prints standalone `CHME 352 Research Practice` in Year 3 Spring.
  Marked it required. P. 67 prints `GEOL 401` for Petroleum Geology and
  Geochemistry and Geology of Ore Deposits. Kept the first coded entry and
  flagged the second as an unresolved duplicate. Pp. 76–77 print any BIOL
  course including a core course, any SSH course, and uncoded Ethics. Added
  the Biology rule and Ethics row. Pp. 78–79 print `BUS 101` as an alternative
  to writing or other core courses. Retained one Business choice citing p. 78.
  P. 82 prints `WCS 150` and `WCS 200` through `WCS 260` by tens.
  Removed `WCS 270` from the shared choice list. Robotics p. 63 prints
  Kazakh Language in both Year 3 terms. Moved the citation from p. 62.
- **2023:** P. 18 explicitly excludes `PLS 495` from PSIR electives. Added
  the exclusion to both rules. Chemistry p. 27 and Robotics p. 63 print the
  Kazakh requirements. Corrected citations from pp. 28 and 62. P. 40 prints
  standalone `CHME 352 Research Practice`. Marked it required. On p. 45
  Machine Learning with Python appears in Computer Engineering and the
  corresponding Signal Processing and Communications Systems cell is blank.
  Removed the extra row and deficiency entry. P. 47 prints standalone
  `MAE 300` and `MAE 305 OR MAE 454`. Marked the first required and the
  other two as alternatives. Added `GEOL 406 Geodynamics` from p. 50 and
  `PETE 407 Capstone Design Project II` from p. 56 as required. P. 55 prints
  `CEE 200 (SMG 210)` in one 6-ECTS cell. Marked it as one choice. Pp. 71–72
  print any BIOL course at 300 level or above including a core course, any
  SSH course, and uncoded Ethics. Added the Biology rule and Ethics row.
  Pp. 73–74 print `BUS 101` as an alternative to writing or other core
  courses. Retained one Business choice citing p. 73.
- **2024:** P. 24 prints `HST 498 Senior Colloquium`. Added it as required.
  Chemistry p. 36 and Robotics p. 72 print the Kazakh requirements. Corrected
  citations from pp. 37 and 71. P. 49 prints standalone `CHME 352 Research
  Practice`. Marked it required. P. 54 prints Machine Learning with Python
  in Computer Engineering and leaves the corresponding Signal Processing
  cell blank. Removed the extra row and deficiency entry. P. 56 prints
  standalone `MAE 300` and `MAE 305 OR MAE 454`. Marked the first required
  and the other two as alternatives. P. 64 prints `CEE 200 / SMG 210` in one
  6-ECTS cell. Marked it as one choice. Pp. 81–82 print any BIOL course at 300
  level or above including a core course, any SSH course, and uncoded Ethics.
  Added the Biology rule and Ethics row.

**Deficiencies and decisions**

- Civil and Environmental Engineering prints `EE 456 Membrane Separation
  Processes` on 2021 PDF p. 45 (printed p. 46) and 2022 p. 48. `CEE 456` is
  a suspected correction with no corroborating occurrence in either handbook.
  The course code is unresolved.
- The category tables can mark candidates for the Petroleum and Mechanical
  Engineering choices. Study-plan rows identify individual scheduled codes and
  cannot enforce one-of choices. The Nursing tags identify `BUS 101` as a choice,
  while the remaining graduation-core alternatives depend on the student's
  record. The loader resolves `CHME 352` by code and cannot distinguish
  required Research Practice from the other course with the same printed code.
- Cross-year checks rejected carrying the MAE and Petroleum changes back to
  2021/2022. MAE PDF pp. 54 and 57 print standalone `MAE 300` and `MAE 305`.
  Petroleum pp. 62 and 72 print standalone `CEE 200`. 2021 CHME PDF p. 51
  does not print Research Practice. 2021 ECE PDF p. 49 and 2022 p. 55 both
  explicitly list Machine Learning with Python under Signal Processing and
  Communications Systems. History already had `HST 498` in the three older
  years. The 2023 p. 16 and 2024 p. 24 grids print the required
  `HST 498` colloquium separately from the `HST 499` or 400-level elective
  capstone choice. Both alternate-elective rules now exclude required
  courses. PSIR p. 21 (2021) and p. 26 (2024) omit the `PLS 495` exception.
  P. 17 (2022) prints the exception and its rules already exclude it.
- Retained the documented 2024 catalog title matches for the uncoded BBA
  core (p. 13), ECE lab and electives (pp. 52–54), MAE electives (p. 57)
  and Petroleum Engineering Economics (p. 66). The pages identify those
  courses by title. The existing open-elective findings identify slots with
  no qualifying code list. The already flagged duplicate Geology and Robotics
  codes remain unresolved.

- 2026-12-10: extended to emit `plans/2021.csv`…`2024.csv` in the same pass (2021/2022 native text via `handbook.py` pattern, 2024 seeded from `plans2024.csv`, 2023 alongside OCR) so estimator v8 (ticket 10) gets full cohort coverage for Fall 2025 / Spring 2026 backtests and Spring 2027 Y3–Y4 without a second OCR pass.
- 2026-12-10 (Claude review fix): took study-plan extraction off v8's critical path (estimator Decision 23 dropped `D` from v8 for Spring 2027); keep as cheap optional output without delaying category tags.

- 2026-12-15 verification: all category, shared and study-plan rows have source pages.
  The handbook tests passed (37), including the 2021 and 2024 CS technical elective lists,
  2023 Writing core, programme mappings and the three study-plan files. All four
  `seatwatch handbooks review --year` runs completed against the local November 30
  Spring 2027 snapshot (416 courses). The findings below account for the review messages.
  `make check-fast` passed with Ruff, ty and pytest (882 passed, 5 skipped).
- 2026-12-15 extraction: 2021 and 2022 use native text, and 2023 and 2024 use the Canva
  page images. The second pass compared each code with fresh reads of its cited image
  using two OCR segmentation modes, then checked competing reads, shorthand and
  apparent omissions against page crops. Title-only rows were compared with Spring 2027
  titles and the same course on other pages. The 2021 and 2022 study plans come from
  native grids. The 2024 plan seed was checked for code presence on the cited page.
  Semester placement and multi-course alternatives in the study plans remain provisional.
  Kept the confirmed entry and omitted the schedule slot with an unresolved duplicate
  for the 2021 and 2022 Robotics second capstone, 2022 Environmental Geochemistry,
  and 2024 Sedimentary Petrology.
  The 2023 plan grids are deferred.
- 2026-12-15 source corrections: added the omitted `CHEM 410` at 2021 p. 33,
  2023 p. 27 and 2024 p. 36. The 2023 image confirms `CHME 460` (OCR `4,60`,
  p. 41), `ROBT 304` (OCR `30/`, p. 63), `CEE 463` (p. 38), `BIOL 492`
  (split across lines, p. 78), and `KFL 202` (OCR `KEL 202`, p. 84).
  The 2024 image confirms `GEOL 411` (OCR `GEOLA411`, p. 60), `CHEM 101/101L`
  (OCR joined the prefix and digits, p. 35), and `KFL 202` (OCR `KEL 202`,
  p. 92). These image checks preserved the first pass's normalized spellings.
  Moved the `HST 100` citations to the schedules that print the code for
  Chemistry, Physics, Mathematics and Biological Sciences (2023 pp. 29, 33, 67, 77
  and 2024 pp. 38, 42, 77, 88). The 2024 Chemistry schedule spells out
  `CSCI 115` and `CSCI 151` on p. 38.
- 2026-12-15 categories: the BA tables have separate humanities and social-science
  requirements. The shared either list covers courses explicitly eligible in both
  groups and adds no credit requirement. Science and technical programmes use the
  natural-science, writing, ethics and elective requirements printed in their core
  or schedules. General and Open Elective slots supply no qualifying code lists.
  The older contents list no Humanities and Digital Technologies degree.
  CS and Robotics natural-science rules exclude courses already
  required by those programmes. The catalog lacks a non-science-major designation.
  The 2022–2024 Kazakh tables put `KAZ 211/212` in the upper-intermediate BSc path
  and `KFL 202` in the BA path with no prior Kazakh. The common KAZ rules describe
  placement candidates, with the handbook specifying course combinations by level.
- Owner review: confirm historical code reuse and title changes, the duplicated
  Robotics Capstone II code, the 2024 Nursing listing, and eligibility for uncoded
  school ethics, adviser-approved electives, and foreign-language options.
  The older writing lists follow the printed WCS courses and existing registrar
  aliases. The older pages reviewed here specify WCS 150 and a second writing course
  and supply no evidence to apply the later ASC 100 IELTS condition to these cohorts.
  Where a programme prints WCS 210 as the named second course, the marker handoff
  records it as required. The branch adding optional prefixes to `kind` owns the
  marker change. The report has the rows that need explicit prefixes.

Across cohorts, `WCS 150/ASC 100` is Advanced English for Academic Purposes in
Spring 2027, and the older writing lists call `WCS 150` Rhetoric and Composition.
`WCS 210/ASC 200` is Academic Writing, Science Communication, and Media Literacy
in Spring 2027, and the older writing lists call `WCS 210` Technical and
Professional Writing. The 2023 and 2024 shared elective pages also print the newer
ASC titles. `BUS 101` says Core Course in Business in the older schedules and
Innovation, Entrepreneurship & Creative Problem Solving in Spring 2027. Printed
codes are preserved for owner review.

<details>
<summary>2021 Spring 2027 review findings (726 program-row messages)</summary>

240 distinct listed items below had no Spring 2027 catalog match after
cross-list and renumbering resolution. These include legacy course codes, other-term
offerings and electives absent from the snapshot.

`ANT 101`, `ANT 160`, `ANT 175`, `ANT 181`, `ANT 240`, `ANT 275`, `ANT 306`, `ANT 385`, `ANT
385/WLL 385`, `ANT 498`, `BIOL 105`, `BIOL 120L`, `BIOL 420/PHIL 215`, `BIOL 456`, `CEE 200`,
`CEE 201`, `CEE 204`, `CEE 300`, `CEE 302`, `CEE 304`, `CEE 306`, `CEE 351`, `CEE 401`, `CEE
450`, `CEE 451`, `CEE 452`, `CEE 453`, `CEE 457`, `CEE 459`, `CEE 460`, `CEE 461`, `CEE 462`,
`CEE 463`, `CEE 464`, `CHEM 090`, `CHEM 091`, `CHEM 220`, `CHEM 331`, `CHEM 331L`, `CHEM 341`,
`CHEM 350`, `CHEM 350L`, `CHEM 399`, `CHEM 410`, `CHEM 412`, `CHEM 432`, `CHEM 442`, `CHEM 471`,
`CHEM 493`, `CHEM 494`, `CHME 200`, `CHME 201`, `CHME 222`, `CHME 300`, `CHME 301`, `CHME 302`,
`CHME 305`, `CHME 351`, `CHME 353`, `CHME 400`, `CHME 401`, `CHME 402`, `CHME 450`, `CHME 451`,
`CHME 452`, `CHME 453`, `CHME 455`, `CHME 456`, `CHME 457`, `CHME 458`, `CHME 460`, `CSCI 231`,
`CSCI 235`, `CSCI 341`, `CSCI 361`, `CSCI 390`, `CSCI 408`, `ELCE 200`, `ELCE 203`, `ELCE 203L`,
`ELCE 204`, `ELCE 205`, `ELCE 301`, `ELCE 304`, `ELCE 306`, `ELCE 307`, `ELCE 399`, `ENG 100`,
`ENG 200`, `ENG 300`, `ENG 301`, `GEOL 201`, `GEOL 202`, `GEOL 203`, `GEOL 206`, `GEOL 302`,
`GEOL 303`, `GEOL 305`, `GEOL 308`, `GEOL 310`, `GEOL 401`, `GEOL 402`, `GEOL 404`, `HST 497`,
`HST 498`, `KAZ 150`, `KAZ 211`, `KAZ 212`, `LING 274`, `MAE 200`, `MAE 201`, `MAE 300`, `MAE
301`, `MAE 303`, `MAE 307`, `MAE 400`, `MAE 401`, `MATH 417`, `MATH 496`, `MATH 497`, `MATH
498`, `MINE 301`, `MINE 302`, `MINE 308`, `MINE 309`, `MINE 310`, `MINE 401`, `MINE 402`, `MINE
405`, `MINE 406`, `MINE 407`, `MINE 480`, `MINE 489`, `NUR 101L`, `NUR 102L`, `NUR 103`, `NUR
112`, `NUR 121`, `NUR 122`, `NUR 201`, `NUR 202`, `NUR 203`, `NUR 204`, `NUR 205`, `NUR 211L`,
`NUR 212L`, `NUR 213C`, `NUR 221`, `NUR 311C`, `NUR 312C`, `NUR 313C`, `NUR 314C`, `NUR 315`,
`NUR 321`, `NUR 322`, `NUR 411C`, `NUR 412`, `NUR 413C`, `NUR 421`, `NUSM 101`, `NUSM 302`,
`NUSM 401`, `NUSM 402`, `NUSM 403`, `NUSM 405`, `NUSM 408`, `PETE 201`, `PETE 205`, `PETE 301`,
`PETE 302`, `PETE 303`, `PETE 304`, `PETE 308`, `PETE 400`, `PETE 401`, `PETE 403`, `PETE 408`,
`PHIL 211`, `PHIL 212`, `PHYS 201`, `PHYS 221`, `PHYS 261`, `PHYS 291`, `PHYS 299`, `PHYS 315`,
`PHYS 361`, `PHYS 395`, `PHYS 399`, `PHYS 411`, `PHYS 433`, `PHYS 443`, `PHYS 452`, `PHYS 453`,
`PHYS 463`, `PHYS 465`, `PHYS 470`, `PHYS 473`, `PHYS 476`, `PHYS 495`, `PLS 102`, `PLS 120`,
`PLS 210`, `PLS 211`, `PLS 325`, `PLS 326`, `PLS 329`, `PLS 422`, `PLS 426`, `ROBT 201`, `ROBT
203`, `ROBT 205`, `ROBT 301`, `ROBT 303`, `ROBT 305`, `ROBT 307`, `ROBT 310`, `ROBT 402`, `ROBT
403`, `ROBT 407`, `ROBT 414`, `ROBT 491`, `SMG 100`, `SMG 200`, `SOC 325`, `SOC 498`, `WCS 101`,
`WCS 203`, `WCS 204`, `WCS 205`, `WCS 206`, `WCS 220`, `WCS 230`, `WCS 250`, `WCS 302`, `WCS
360/WLL 360`, `WCS 361`, `WCS 390`, `WCS 391`, `WCS 392`, `WLL 498`.

Rules with no eligible catalog entry:

- None.

Empty rows in the review output:

- p. 47, Electrical and Computer Engineering, Uncoded specialization laboratories and interdisciplinary
  project. The grouped options lack a complete coded list.
- p. 48, Electrical and Computer Engineering, Power Electronics. ROBT 307 and ELCE 354 have the same
  title, with no documented cross-list or renumbering.
- p. 48, Electrical and Computer Engineering, titles without a unique exact match — Analog Circuit
  Design; Electric Drives and Motion Control Systems; Fundamentals of Biomedical Engineering and
  Biophysics; Fundamentals of Photonics; High Voltage, AC/DC, FACTS Devices; Linear Control Systems;
  Modern Characterizations for Semiconductor Industry; Modern Control Theory; Numerical Optimization
  Techniques for Engineers; Power Systems Operation and Control; Power Transmission and Distribution
  Systems; RF and Microwave Circuit Design; Reconfigurable Computing and FPGAs; Renewable Energy and
  Storage Systems.
- p. 49, Electrical and Computer Engineering, Selected BSc in Computer Science courses. The handbook does
  not identify the approved courses.
- p. 49, Electrical and Computer Engineering, titles without a unique exact match — Advanced Digital
  Signal Processing; Antennas and Microwave; Communications Systems; Computer Architecture; Digital Image
  Processing; Fundamentals of Photonics; Numerical Optimization Techniques for Engineers; Reconfigurable
  Computing and FPGAs; Wireless Sensor Networks.
- p. 65, Geology, titles without a unique exact match — Acid Gas Injection & CO2 Sequestration;
  Geochemical Modeling of Water-Rock Systems; Petroleum Systems and Basin Modelling.
- p. 55, Mechanical and Aerospace Engineering, titles without a unique exact match — Advanced Control
  Systems and Industrial Automation; Advanced Heat Transfer; Computer Aided Geometric Design; Fire
  Engineering; Flight Mechanics; Fundamentals of Multi-Body Dynamics; Oscillations of Mechanical Systems.
- p. 63, Petroleum Engineering, Production Enhancement. PETE 401 names Production Enhancement (2025 p.
  68) and Reservoir Simulation (2021 p. 63).
- p. 63, Petroleum Engineering, titles without a unique exact match — Heavy Oil Resources and Recovery;
  Naturally Fractures Reservoirs; Probability and Geostatistics; Reservoir Management.
- p. 59, Robotics Engineering, Advisor-approved 200-level technical electives. Adviser approval is
  required.
- p. 59, Robotics Engineering, Capstone Project II. The 2024 handbook (p. 72) suggests ROBT 492. The
  duplicate ROBT 491 second slot remains open by owner decision.
- p. 25, World Languages, Literature and Culture, Foreign-language elective eligibility. Eligibility
  depends on language and level. The handbook supplies no exhaustive list.

- Named degree coverage includes SSH, SEDS, SMG and SOM. The SMG minor pathways
  (p. 66) and the minor versions of mapped degrees have no separate profile mapping.
  No undergraduate degree heading is missing a mapping.
- p. 71, Kazakh course eligibility is based on placement. The BA requirements
  allow KAZ 211/212 if offered and still require a 300-level course.
- p. 59 prints `ROBT 491` for both capstones. The intended code for Project II is
  unconfirmed. The 2024 schedule prints `ROBT 492` for Project II on p. 72.
- Catalog title audit: `BIOL 492` is Directed Study in Biology on pp. 28 and 31
  and Research Experience in Biology in Spring 2027. `PHYS 270` is Computational
  Physics (pp. 39, 41, 57) and Introduction to Scientific Computing and Data
  Analysis in Spring 2027. `CHME 352` is Process Design for Environmental
  Applications (p. 52) and Research Practice in Spring 2027. `MAE 205` is
  Materials and Manufacturing I (p. 53) and Manufacturing Processes in Spring
  2027. p. 61 uses `MINE 402` for Coal Mining, while `MINE 403` is Mine
  Management and Risk, consistent with the Spring title Mine Risk Management.
  `GEOL 403` is Water Resource Management on p. 65 and Geostatistics in Spring 2027.
  `MINE 402` and `MAE 307` have no Spring match. The `WCS 150`, `WCS 210`
  and `BUS 101` title differences are described for all cohorts.

- p. 69, Medical Sciences, any SSH course and the SEDS programming alternative have no code list. The loader cannot match these school-specific rules.
- PDF p. 45 (printed p. 46), Civil and Environmental Engineering prints `EE 456 Membrane Separation Processes`. `CEE 456` is a suspected typo correction with no same-handbook corroboration.

</details>

<details>
<summary>2022 Spring 2027 review findings (756 program-row messages)</summary>

223 distinct listed items below had no Spring 2027 catalog match after
cross-list and renumbering resolution. These include legacy course codes, other-term
offerings and electives absent from the snapshot.

`ANT 101`, `ANT 160`, `ANT 175`, `ANT 240`, `ANT 275`, `ANT 306`, `ANT 385`, `ANT 385/WLL 385`,
`ANT 498`, `BIOL 105`, `BIOL 120L`, `BIOL 456`, `CEE 200`, `CEE 201`, `CEE 204`, `CEE 300`, `CEE
302`, `CEE 304`, `CEE 306`, `CEE 351`, `CEE 401`, `CEE 450`, `CEE 451`, `CEE 452`, `CEE 453`,
`CEE 457`, `CEE 459`, `CEE 460`, `CEE 461`, `CEE 462`, `CEE 463`, `CEE 464`, `CHEM 090`, `CHEM
091`, `CHEM 220`, `CHEM 331`, `CHEM 331L`, `CHEM 341`, `CHEM 350`, `CHEM 350L`, `CHEM 399`,
`CHEM 410`, `CHEM 412`, `CHEM 432`, `CHEM 442`, `CHEM 471`, `CHEM 493`, `CHEM 494`, `CHME 200`,
`CHME 201`, `CHME 222`, `CHME 300`, `CHME 301`, `CHME 302`, `CHME 305`, `CHME 351`, `CHME 353`,
`CHME 400`, `CHME 401`, `CHME 402`, `CHME 450`, `CHME 451`, `CHME 452`, `CHME 453`, `CHME 455`,
`CHME 456`, `CHME 457`, `CHME 458`, `CHME 460`, `CSCI 231`, `CSCI 235`, `CSCI 341`, `CSCI 361`,
`CSCI 390`, `CSCI 408`, `ELCE 200`, `ELCE 203`, `ELCE 203L`, `ELCE 204`, `ELCE 205`, `ELCE 301`,
`ELCE 304`, `ELCE 306`, `ELCE 307`, `ELCE 309`, `ELCE 310L`, `ELCE 399`, `ENG 100`, `ENG 200`,
`ENG 300`, `GEOL 201`, `GEOL 202`, `GEOL 203`, `GEOL 206`, `GEOL 302`, `GEOL 303`, `GEOL 305`,
`GEOL 310`, `GEOL 401`, `GEOL 404`, `GEOL 406`, `HST 497`, `HST 498`, `KAZ 150`, `KAZ 211`, `KAZ
212`, `KFL 101`, `KFL 201`, `MAE 200`, `MAE 201`, `MAE 300`, `MAE 301`, `MAE 303`, `MAE 307`,
`MAE 400`, `MAE 401`, `MATH 417`, `MATH 496`, `MATH 497`, `MATH 498`, `MINE 200`, `MINE 302`,
`MINE 309`, `MINE 401`, `MINE 402`, `MINE 404L`, `MINE 405`, `MINE 406`, `MINE 407`, `MINE 479`,
`MINE 480`, `NUR 101L`, `NUR 102L`, `NUR 103`, `NUR 112`, `NUR 121`, `NUR 122`, `NUR 201`, `NUR
202`, `NUR 203`, `NUR 204`, `NUR 205`, `NUR 211L`, `NUR 212L`, `NUR 213C`, `NUR 221`, `NUR
311C`, `NUR 312C`, `NUR 313C`, `NUR 314C`, `NUR 321`, `NUR 322`, `NUR 411C`, `NUR 412`, `NUR
413C`, `NUR 421`, `NUSM 101`, `NUSM 302`, `NUSM 401`, `NUSM 402`, `NUSM 403`, `NUSM 405`, `NUSM
408`, `PETE 201`, `PETE 301`, `PETE 302`, `PETE 303`, `PETE 304`, `PETE 400`, `PETE 408`, `PHIL
211`, `PHIL 212`, `PHYS 221`, `PHYS 261`, `PHYS 315`, `PHYS 361`, `PHYS 395`, `PHYS 399`, `PHYS
452`, `PHYS 465`, `PHYS 498`, `PLS 102`, `PLS 120`, `PLS 210`, `PLS 211`, `PLS 325`, `PLS 326`,
`PLS 329`, `PLS 422`, `PLS 426`, `ROBT 201`, `ROBT 203`, `ROBT 205`, `ROBT 301`, `ROBT 303`,
`ROBT 310`, `ROBT 402`, `ROBT 403`, `ROBT 407`, `ROBT 491`, `SMG 100`, `SMG 200`, `SMG 410`,
`SOC 325`, `SOC 498`, `WCS 101`, `WCS 203`, `WCS 204`, `WCS 205`, `WCS 206`, `WCS 220`, `WCS
230`, `WCS 250`, `WCS 270`, `WCS 302`, `WCS 360/WLL 360`, `WCS 361`, `WCS 365`, `WCS 390`, `WCS
391`, `WCS 392`, `WCS 462`, `WLL 498`.

Rules with no eligible catalog entry:

- None.

Empty rows in the review output:

- p. 53, Electrical and Computer Engineering, Uncoded specialization laboratories and interdisciplinary
  project. The grouped options lack a complete coded list.
- p. 54, Electrical and Computer Engineering, Power Electronics. ROBT 307 and ELCE 354 have the same
  title, with no documented cross-list or renumbering.
- p. 54, Electrical and Computer Engineering, titles without a unique exact match — Analog Circuit
  Design; Electric Drives and Motion Control Systems; Fundamentals of Biomedical Engineering and
  Biophysics; Fundamentals of Photonics; High Voltage, AC/DC, FACTS Devices; Linear Control Systems;
  Modern Characterizations for Semiconductor Industry; Modern Control Theory; Numerical Optimization
  Techniques for Engineers; Power Transmission and Distribution Systems; Reconfigurable Computing and
  FPGAs.
- p. 55, Electrical and Computer Engineering, titles without a unique exact match — Advanced Digital
  Signal Processing; Antennas and Microwave; Communications Systems; Fundamentals of Photonics; Internet
  of Things; Introduction to Computer Architecture; Introduction to Image Processing and Computer Vision;
  Numerical Optimization Techniques for Engineers; Reconfigurable Computing and FPGAs; Wireless Sensor
  Networks.
- p. 67, Geology, Environmental Geochemistry. 2023 p. 50 prints GEOL 309 and 2024 p. 60 prints GEOL 308.
  The duplicate GEOL 309 second title remains open by owner decision.
- p. 67, Geology, Geology of Ore Deposits. 2021 p. 65 and 2024 p. 59 suggest GEOL 305. The duplicate GEOL
  401 second title remains open by owner decision.
- p. 68, Geology, titles without a unique exact match — Acid Gas Injection & CO2 Sequestration;
  Geochemical Modeling of Water-Rock Systems; Petroleum Systems and Basin Modelling.
- p. 58, Mechanical and Aerospace Engineering, titles without a unique exact match — Advanced Control
  Systems and Industrial Automation; Advanced Heat Transfer; Computer Aided Geometric Design; Fire
  Engineering; Flight Mechanics; Fundamentals of Multi-Body Dynamics; Interdisciplinary Project (IDP).
- p. 74, Petroleum Engineering, Production Enhancement. PETE 401 names Production Enhancement (2025 p.
  68) and Reservoir Simulation (2021 p. 63).
- p. 74, Petroleum Engineering, titles without a unique exact match — Heavy Oil Resources and Recovery;
  Naturally Fractured Reservoirs; Probability and Geostatistics; Reservoir Management.
- p. 63, Robotics Engineering, Capstone Project II. The 2024 handbook (p. 72) suggests ROBT 492. The
  duplicate ROBT 491 second slot remains open by owner decision.
- p. 63, Robotics Engineering, Technical electives link with no major course list. The handbook points to
  a separate list.
- p. 21, World Languages, Literature and Culture, Foreign-language elective eligibility. Eligibility
  depends on language and level. The handbook supplies no exhaustive list.

- Named degree coverage includes SSH, SEDS, SMG and SOM. French and Francophone
  Studies (p. 23) is a minor-only programme with no profile mapping. Other
  minor pathways use their parent degree heading. No undergraduate degree heading
  is missing a mapping.
- p. 81 specifies Kazakh placement and the BA/BSc no-prior-Kazakh paths.
- p. 67 prints `GEOL 309` for both Environmental Geochemistry and Hydrogeology.
  The code for Environmental Geochemistry is unresolved. p. 67 also prints
  `GEOL 306` Introduction to Geostatistics Data Analysis and `GEOL 403`
  Water Resource Management. Spring 2027 calls these Geodynamics and Geostatistics.
- p. 63 prints `ROBT 491` for both capstones. The intended code for Project II is
  unconfirmed. The 2024 schedule prints `ROBT 492` for Project II on p. 72.
- Catalog title audit: `BIOL 492` is Directed Study in Biology on pp. 26 and 30
  and Research Experience in Biology in Spring 2027. `PHYS 270` is Computational
  Physics on pp. 41 and 61 and Introduction to Scientific Computing and Data
  Analysis in Spring 2027. `CHME 352` is Process Design for Environmental
  Applications (p. 51) and Research Practice in Spring 2027. `MAE 205` is
  Materials and Manufacturing I (p. 56) and Manufacturing Processes in Spring
  2027. pp. 70–71 print `MINE 402` Mine Planning and `MINE 403` Coal Mining.
  The catalog has no `MINE 402` and calls `MINE 403` Mine Risk Management.
  `MAE 307` Engineering Dynamics II (p. 57) has no Spring entry.
  The `WCS 150`, `WCS 210` and `BUS 101` title differences are described for all cohorts.

- p. 76, Medical Sciences, any SSH course and the SEDS programming alternative have no code list. The loader cannot match these school-specific rules.
- p. 48, Civil and Environmental Engineering prints `EE 456 Membrane Separation Processes`. `CEE 456` is a suspected typo correction with no same-handbook corroboration.

</details>

<details>
<summary>2023 Spring 2027 review findings (943 program-row messages)</summary>

255 distinct listed items below had no Spring 2027 catalog match after
cross-list and renumbering resolution. These include legacy course codes, other-term
offerings and electives absent from the snapshot.

`ANT 101`, `ANT 160`, `ANT 175`, `ANT 240`, `ANT 275`, `ANT 306`, `ANT 340`, `ANT 385`, `ANT
385/WLL 385`, `ANT 498`, `BIOL 105`, `BIOL 120L`, `BIOL 456`, `BIOL 490`, `CEE 200`, `CEE 201`,
`CEE 204`, `CEE 300`, `CEE 302`, `CEE 304`, `CEE 306`, `CEE 351`, `CEE 401`, `CEE 450`, `CEE
451`, `CEE 452`, `CEE 453`, `CEE 456`, `CEE 457`, `CEE 459`, `CEE 460`, `CEE 461`, `CEE 462`,
`CEE 463`, `CEE 464`, `CEE 465`, `CEE 467`, `CEE 468`, `CHEM 090`, `CHEM 091`, `CHEM 220`, `CHEM
331`, `CHEM 331L`, `CHEM 341`, `CHEM 350`, `CHEM 350L`, `CHEM 399`, `CHEM 410`, `CHEM 412`,
`CHEM 432`, `CHEM 442`, `CHEM 471`, `CHEM 493`, `CHEM 494`, `CHME 200`, `CHME 201`, `CHME 222`,
`CHME 300`, `CHME 301`, `CHME 302`, `CHME 305`, `CHME 351`, `CHME 353`, `CHME 400`, `CHME 401`,
`CHME 402`, `CHME 450`, `CHME 451`, `CHME 452`, `CHME 453`, `CHME 455`, `CHME 456`, `CHME 457`,
`CHME 458`, `CHME 460`, `CSCI 231`, `CSCI 235`, `CSCI 341`, `CSCI 361`, `CSCI 390`, `CSCI 408`,
`ELCE 200`, `ELCE 203`, `ELCE 203L`, `ELCE 204`, `ELCE 205`, `ELCE 301`, `ELCE 304`, `ELCE 306`,
`ELCE 307`, `ELCE 309`, `ELCE 310L`, `ELCE 399`, `ENG 100`, `ENG 200`, `ENG 300`, `GEOL 201`,
`GEOL 202`, `GEOL 203`, `GEOL 206`, `GEOL 207`, `GEOL 302`, `GEOL 303`, `GEOL 305`, `GEOL 308`,
`GEOL 310`, `GEOL 401`, `GEOL 402`, `GEOL 404`, `HST 498`, `KAZ 150`, `KAZ 211`, `KAZ 212`, `KFL
101`, `KFL 201`, `MAE 200`, `MAE 201`, `MAE 300`, `MAE 301`, `MAE 303`, `MAE 307`, `MAE 400`,
`MAE 401`, `MATH 417`, `MATH 441`, `MATH 446`, `MATH 449`, `MATH 477`, `MINE 200`, `MINE 301`,
`MINE 302`, `MINE 309`, `MINE 401`, `MINE 402`, `MINE 405`, `MINE 407`, `MINE 411`, `MINE 412`,
`MINE 413`, `MINE 479`, `MINE 480`, `NUR 101L`, `NUR 102L`, `NUR 103`, `NUR 112`, `NUR 121`,
`NUR 122`, `NUR 201`, `NUR 202`, `NUR 203`, `NUR 204`, `NUR 205`, `NUR 211L`, `NUR 212L`, `NUR
213C`, `NUR 221`, `NUR 311C`, `NUR 312C`, `NUR 313C`, `NUR 314C`, `NUR 321`, `NUR 322`, `NUR
411C`, `NUR 412`, `NUR 413C`, `NUR 421`, `NUSM 101`, `NUSM 302`, `NUSM 401`, `NUSM 402`, `NUSM
403`, `NUSM 405`, `NUSM 408`, `PETE 201`, `PETE 301`, `PETE 302`, `PETE 303`, `PETE 304`, `PETE
400`, `PETE 408`, `PHIL 211`, `PHIL 212`, `PHYS 221`, `PHYS 261`, `PHYS 315`, `PHYS 361`, `PHYS
395`, `PHYS 399`, `PHYS 452`, `PHYS 465`, `PHYS 470`, `PHYS 473`, `PHYS 498`, `PLS 102`, `PLS
120`, `PLS 210`, `PLS 211`, `PLS 325`, `PLS 326`, `PLS 329`, `PLS 422`, `PLS 426`, `ROBT 201`,
`ROBT 203`, `ROBT 205`, `ROBT 301`, `ROBT 303`, `ROBT 305`, `ROBT 310`, `ROBT 402`, `ROBT 403`,
`ROBT 407`, `ROBT 414`, `ROBT 491`, `SMG 100`, `SMG 200`, `SMG 210`, `SOC 325`, `SOC 498`, `TUR
230`, `TUR 231`, `TUR 271/HST 271`, `TUR 375`, `TUR 411`, `TUR 454`, `TUR 455`, `TUR 480/LING
480`, `TUR 555`, `WCS 101`, `WCS 135`, `WCS 160`, `WCS 201`, `WCS 203`, `WCS 204`, `WCS 205`,
`WCS 206`, `WCS 220`, `WCS 230`, `WCS 250`, `WCS 270`, `WCS 302`, `WCS 304`, `WCS 305`, `WCS
360/WLL 360`, `WCS 361`, `WCS 362`, `WCS 363`, `WCS 390`, `WCS 391`, `WCS 392`, `WCS 393`, `WCS
394`, `WCS 462`, `WCS 465`, `WLL 498`.

Rules with no eligible catalog entry:

- None.

Empty rows in the review output:

- p. 43, Electrical and Computer Engineering, Uncoded specialization laboratories and interdisciplinary
  project. The grouped options lack a complete coded list.
- p. 44, Electrical and Computer Engineering, Power Electronics. ROBT 307 and ELCE 354 have the same
  title, with no documented cross-list or renumbering.
- p. 44, Electrical and Computer Engineering, titles without a unique exact match — Analog Circuit
  Design; Electric Drives and Motion Control Systems; Fundamentals of Biomedical Engineering and
  Biophysics; Fundamentals of Photonics; High Voltage, AC/DC, FACTS Devices; Linear Control Systems;
  Modern Characterizations for Semiconductor Industry; Modern Control Theory; Numerical Optimization
  Techniques for Engineers; Power Transmission and Distribution Systems; Reconfigurable Computing and
  FPGAs.
- p. 45, Electrical and Computer Engineering, titles without a unique exact match — Advanced Digital
  Signal Processing; Antennas and Microwave; Communications Systems; Fundamentals of Photonics; Internet
  of Things; Introduction to Computer Architecture; Introduction to Image Processing and Computer Vision;
  Numerical Optimization Techniques for Engineers; Reconfigurable Computing and FPGAs; Wireless Sensor
  Networks.
- p. 51, Geology, titles without a unique exact match — Acid Gas Injection & CO2 Sequestration;
  Geochemical Modeling of Water-Rock Systems; Petroleum Systems and Basin Modelling.
- p. 48, Mechanical and Aerospace Engineering, Multiphase Systems. CHME 453 and MAE 462 have the same
  title, with no documented cross-list or renumbering.
- p. 48, Mechanical and Aerospace Engineering, titles without a unique exact match — Advanced Control
  Systems and Industrial Automation; Advanced Heat Transfer; Computer Aided Geometric Design; Fire
  Engineering; Flight Mechanics; Fundamentals of Multi-Body Dynamics; Interdisciplinary Project (IDP);
  Micro-Electro-Mechanical Systems (MEMS) and Microsystems Technology.
- p. 57, Petroleum Engineering, Gas Engineering. PETE 408 names Gas Engineering (2025 p. 68) and Enhanced
  Oil Recovery (2022 p. 73 and 2023 p. 56).
- p. 57, Petroleum Engineering, Production Enhancement. PETE 401 names Production Enhancement (2025 p.
  68) and Reservoir Simulation (2021 p. 63).
- p. 57, Petroleum Engineering, titles without a unique exact match — Heavy Oil Resources and Recovery;
  Naturally Fractured Reservoirs; Probability and Geostatistics; Reservoir Management.
- p. 63, Robotics Engineering, Capstone Project II. The 2024 handbook (p. 72) suggests ROBT 492. The
  duplicate ROBT 491 second slot remains open by owner decision.
- p. 22, World Languages, Literature and Culture, Foreign-language elective eligibility. Eligibility
  depends on language and level. The handbook supplies no exhaustive list.

- Named degree coverage includes GSB, SSH, SOE, SCAI and SOM. SEDS and SMG
  remain in the programme prose and have canonical school mappings. French
  and Francophone Studies (p. 24) and Philosophy and Religious Studies (p. 25)
  are minor-only programmes without profile mappings. No undergraduate degree
  heading is missing a mapping.
- p. 63 prints `ROBT 491` for both capstones. The intended code for Project II
  is unconfirmed. The 2024 schedule prints `ROBT 492` for Project II on p. 72.
- pp. 44–45 and 48 list titles for most ECE and MAE electives. The coded rows
  `ELCE 302/302L` (separate lecture/lab), `ELCE 303`, `ROBT 308`,
  `CSCI 332`, `CSCI 333`, `ELCE 305`, `CHME 454`, `MAE 451`,
  `MAE 454` and `MAE 457` match named titles. The p. 57 Engineering
  Economics elective matches `SMG 400`. These are catalog identifications.
  Nursing lab and clinical suffixes are printed as `/L` and `/C` on pp. 73–74.
- Catalog title audit: `PHYS 270` is Computational Physics (pp. 31 and 61)
  and Introduction to Scientific Computing and Data Analysis in Spring 2027.
  `CHME 352` is Process Design for Environmental Applications (p. 41) and
  Research Practice (p. 40 and in Spring 2027). `MAE 205` is Materials and Manufacturing I
  (p. 46) and Manufacturing Processes in Spring 2027. `MINE 403` is Coal
  Mining (p. 53) and Mine Risk Management in Spring 2027. `BIOL 492` is
  Directed Study in Biology (p. 78) and Research Experience in Biology in
  Spring 2027. `PLS 421` is Theories of Political Obligations (p. 83) and
  Advanced Politics and Governance of Contemporary China in Spring 2027.
  p. 50 prints `GEOL 308` Hydrogeology and `GEOL 309` Environmental Geochemistry.
  Spring 2027 uses `GEOL 309` for Hydrogeology. The same page also prints
  `GEOL 301` Sedimentary Petrology, `GEOL 306` Introduction to Geostatistics
  Data Analysis and `GEOL 403` Water Resource Management. Spring 2027 calls
  these Igneous and metamorphic petrology, Geodynamics and Geostatistics.
  The listed codes require a cohort-specific mapping decision.
  The `WCS 150`, `WCS 210` and `BUS 101` title differences are described for all cohorts.

- p. 71, Medical Sciences, any SSH course and the SEDS programming alternative have no code list. The loader cannot match these school-specific rules.

</details>

<details>
<summary>2024 Spring 2027 review findings (972 program-row messages)</summary>

231 distinct listed items below had no Spring 2027 catalog match after
cross-list and renumbering resolution. These include legacy course codes, other-term
offerings and electives absent from the snapshot.

`ANT 101`, `ANT 160`, `ANT 175`, `ANT 240`, `ANT 275`, `ANT 306`, `ANT 385`, `ANT 385/WLL 385`,
`ANT 498`, `BIOL 105`, `BIOL 120L`, `BIOL 456`, `BIOL 490`, `CEE 200`, `CEE 201`, `CEE 204`,
`CEE 300`, `CEE 302`, `CEE 304`, `CEE 306`, `CEE 351`, `CEE 401`, `CEE 450`, `CEE 451`, `CEE
452`, `CEE 453`, `CEE 456`, `CEE 457`, `CEE 459`, `CEE 460`, `CEE 461`, `CEE 462`, `CEE 463`,
`CEE 464`, `CEE 465`, `CEE 467`, `CEE 468`, `CHEM 220`, `CHEM 331`, `CHEM 331L`, `CHEM 341`,
`CHEM 350`, `CHEM 350L`, `CHEM 399`, `CHEM 410`, `CHEM 412`, `CHEM 432`, `CHEM 442`, `CHEM 471`,
`CHEM 493`, `CHEM 494`, `CHME 200`, `CHME 201`, `CHME 222`, `CHME 300`, `CHME 301`, `CHME 302`,
`CHME 305`, `CHME 351`, `CHME 353`, `CHME 400`, `CHME 401`, `CHME 402`, `CHME 450`, `CHME 451`,
`CHME 452`, `CHME 453`, `CHME 455`, `CHME 456`, `CHME 457`, `CHME 458`, `CHME 460`, `CSCI 231`,
`CSCI 235`, `CSCI 341`, `CSCI 361`, `CSCI 390`, `CSCI 408`, `ELCE 200`, `ELCE 203`, `ELCE 203L`,
`ELCE 204`, `ELCE 205`, `ELCE 301`, `ELCE 304`, `ELCE 306`, `ELCE 307`, `ELCE 309`, `ELCE 350`,
`ELCE 399`, `ENG 100`, `ENG 200`, `ENG 300`, `GEOL 201`, `GEOL 202`, `GEOL 206`, `GEOL 207`,
`GEOL 302`, `GEOL 303`, `GEOL 305`, `GEOL 308`, `GEOL 310`, `GEOL 401`, `GEOL 402`, `GEOL 404`,
`GEOL 407`, `GEOL 410`, `KAZ 150`, `KAZ 211`, `KAZ 212`, `KFL 101`, `KFL 201`, `MAE 200`, `MAE
201`, `MAE 202`, `MAE 300`, `MAE 301`, `MAE 303`, `MAE 307`, `MAE 353`, `MAE 400`, `MAE 401`,
`MAE 466`, `MATH 417`, `MATH 441`, `MATH 446`, `MATH 449`, `MATH 477`, `MINE 200`, `MINE 301`,
`MINE 302`, `MINE 401`, `MINE 402`, `MINE 405`, `MINE 406`, `MINE 407`, `MINE 408`, `MINE 411`,
`MINE 412`, `MINE 413`, `MINE 489`, `NUSM 101`, `NUSM 302`, `NUSM 401`, `NUSM 402`, `NUSM 403`,
`NUSM 405`, `NUSM 408`, `PETE 201`, `PETE 301`, `PETE 302`, `PETE 303`, `PETE 304`, `PETE 400`,
`PETE 405`, `PHIL 211`, `PHIL 212`, `PHYS 221`, `PHYS 261`, `PHYS 315`, `PHYS 361`, `PHYS 395`,
`PHYS 399`, `PHYS 452`, `PHYS 465`, `PHYS 470`, `PHYS 473`, `PHYS 498`, `PLS 102`, `PLS 120`,
`PLS 210`, `PLS 211`, `PLS 325`, `PLS 326`, `PLS 329`, `PLS 422`, `PLS 426`, `ROBT 201`, `ROBT
203`, `ROBT 205`, `ROBT 301`, `ROBT 303`, `ROBT 305`, `ROBT 307`, `ROBT 310`, `ROBT 402`, `ROBT
403`, `ROBT 407`, `ROBT 414`, `ROBT 491`, `SMG 100`, `SMG 200`, `SMG 210`, `SOC 325`, `SOC 498`,
`TUR 230`, `TUR 231`, `TUR 271/HST 271`, `TUR 375`, `TUR 411`, `TUR 454`, `TUR 455`, `TUR
480/LING 480`, `TUR 555`, `WCS 101`, `WCS 135`, `WCS 160`, `WCS 201`, `WCS 203`, `WCS 204`, `WCS
205`, `WCS 206`, `WCS 220`, `WCS 230`, `WCS 250`, `WCS 270`, `WCS 302`, `WCS 304`, `WCS 305`,
`WCS 360/WLL 360`, `WCS 361`, `WCS 362`, `WCS 363`, `WCS 390`, `WCS 391`, `WCS 392`, `WCS 393`,
`WCS 394`, `WCS 462`, `WCS 465`, `WLL 498`.

Rules with no eligible catalog entry:

- None.

Empty rows in the review output:

- p. 13, Business Administration, Business Communication. BBA 202 names Business Communication (2026 p.
  11) and Data Analysis (2025 p. 14).
- p. 14, Business Administration, Business elective examples without a qualifying code list. The handbook
  gives examples without a definitive approved list.
- p. 52, Electrical and Computer Engineering, Uncoded specialization laboratories and interdisciplinary
  project. The grouped options lack a complete coded list.
- p. 53, Electrical and Computer Engineering, Power Electronics. ROBT 307 and ELCE 354 have the same
  title, with no documented cross-list or renumbering.
- p. 53, Electrical and Computer Engineering, titles without a unique exact match — Analog Circuit
  Design; Electric Drives and Motion Control Systems; Fundamentals of Biomedical Engineering and
  Biophysics; Fundamentals of Photonics; High Voltage, AC/DC, FACTS Devices; Linear Control Systems;
  Modern Characterizations for Semiconductor Industry; Modern Control Theory; Numerical Optimization
  Techniques for Engineers; Power Transmission and Distribution Systems; Reconfigurable Computing and
  FPGAs.
- p. 54, Electrical and Computer Engineering, titles without a unique exact match — Advanced Digital
  Signal Processing; Antennas and Microwave; Communications Systems; Fundamentals of Photonics; Internet
  of Things; Introduction to Computer Architecture; Introduction to Image Processing and Computer Vision;
  Numerical Optimization Techniques for Engineers; Reconfigurable Computing and FPGAs; Wireless Sensor
  Networks.
- p. 59, Geology, Sedimentary Petrology. 2021 p. 64 and 2025 p. 61 suggest GEOL 203. The duplicate GEOL
  301 second title remains open by owner decision.
- p. 57, Mechanical and Aerospace Engineering, Multiphase Systems. CHME 453 and MAE 462 have the same
  title, with no documented cross-list or renumbering.
- p. 57, Mechanical and Aerospace Engineering, titles without a unique exact match — Advanced Control
  Systems and Industrial Automation; Advanced Heat Transfer; Computer Aided Geometric Design; Fire
  Engineering; Flight Mechanics; Fundamentals of Multi-Body Dynamics; Interdisciplinary Project (IDP);
  Micro-Electro-Mechanical Systems (MEMS) and Microsystems Technology.
- p. 66, Petroleum Engineering, Gas Engineering. PETE 408 names Gas Engineering (2025 p. 68) and Enhanced
  Oil Recovery (2022 p. 73 and 2023 p. 56).
- p. 66, Petroleum Engineering, Production Enhancement. PETE 401 names Production Enhancement (2025 p.
  68) and Reservoir Simulation (2021 p. 63).
- p. 66, Petroleum Engineering, titles without a unique exact match — Heavy Oil Resources and Recovery;
  Naturally Fractured Reservoirs; Probability and Geostatistics; Reservoir Management.
- p. 30, World Languages, Literature and Culture, Foreign-language elective eligibility. Eligibility
  depends on language and level. The handbook supplies no exhaustive list.

- Named degree coverage includes GSB, SSH, SOE, SCAI and SOM. SOM lists BSc in
  Nursing on p. 80 and supplies no Nursing degree or schedule pages in this
  capture. The owner should confirm the source before adding a Nursing table.
  Quantitative Finance (pp. 12 and 79), French and Francophone Studies and
  Spanish and Hispanic Studies (p. 32), Philosophy and Religious Studies
  (p. 33), and Social Data Science (p. 34) are minor-only programmes without
  profile mappings.
- p. 13 gives BBA core titles without codes. Catalog title matches supplied
  `BBA 201`, `BBA 203`, `BBA 209`, `BBA 240`, and `BBA 260`.
  The p. 14 elective list is illustrative. `BUS 420` is the printed code.
- pp. 52–54 and 57 use titles for most ECE/MAE electives. Catalog titles
  identify `ELCE 352`, `ELCE 302/302L` (separate lecture/lab), `ELCE 303`,
  `ROBT 308`, `CSCI 332`, `CSCI 333`, `ELCE 305`, `CHME 454`,
  `MAE 451`, `MAE 457`, and the p. 66 Engineering Economics elective
  `SMG 400`. The p. 72 image supplies a distinct `ROBT 492` for Project II.
- Catalog title audit: `PHYS 270` is Computational Physics (pp. 40 and 70)
  and Introduction to Scientific Computing and Data Analysis in Spring 2027.
  `CHME 352` is Process Design for Environmental Applications (p. 50) and
  Research Practice (p. 49 and in Spring 2027). `MAE 205` is Materials and Manufacturing I
  (p. 55) and Manufacturing Processes in Spring 2027. `MINE 403` is Coal
  Mining (p. 62) and Mine Risk Management in Spring 2027. `BIOL 492` is
  Directed Study in Biology (pp. 84 and 89) and Research Experience in Biology
  in Spring 2027. `PLS 421` is Theories of Political Obligations (p. 91) and
  Advanced Politics and Governance of Contemporary China in Spring 2027.
  pp. 58–59 print `GEOL 301` for both Igneous and Metamorphic Petrology and
  Sedimentary Petrology. The catalog title confirms the former. The code for
  Sedimentary Petrology is unresolved. pp. 59–60 distinguish `GEOL 309`
  Hydrogeology and `GEOL 308` Environmental Geochemistry. The latter has no
  Spring match. The `WCS 150`, `WCS 210`
  and `BUS 101` title differences are described for all cohorts.

- p. 81, Medical Sciences, any SSH course and the SEDS programming alternative have no code list. The loader cannot match these school-specific rules.

</details>
