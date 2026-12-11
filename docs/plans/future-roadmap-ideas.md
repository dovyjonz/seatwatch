---
status: exploratory
updated: 2026-12-10
scope: post-Spring 2027 roadmap, Nuspace collaboration, holistic analytics, metrics catalog, rejected ideas
---

# SeatWatch Long-Term Vision, Ideas & Metrics Catalog

Companion doc: [spring-2027-immediate-spec.md](spring-2027-immediate-spec.md) covers what can be implemented immediately ahead of Spring 2027 (Dec 22, 2026).

---

## 1. Strategic Positioning

Nazarbayev University already has **Nuspace** (`nuspace.kz` / `github.com/ulanpy/nuspace`) serving thousands of students with NU SSO, a general Schedule Builder, Degree Audit, Live GPA tracking, and Course Stats.

SeatWatch should **not** compete as another campus superapp. Its unique moat is:
1. **Longitudinal, high-frequency enrollment history** (`Summer 2025` onward, minute-level during bursts) + checkpointed SQLite/DuckDB analytics.
2. **Real-time Telegram alerting & Mini App** operating reliably on a **~$10/year static + single `e2-micro` VM architecture** ([docs/operations.md](../operations.md)).

**North Star:** Position SeatWatch as **NU's Registration Intelligence & Survival Engine**—owning supply/demand history, forensic registration analytics, electives survival discovery, and live alerts—while collaborating cleanly with Nuspace via decoupled static data contracts.

---

## 2. SeatWatch ↔ Nuspace Collaboration Model

Split cleanly along **user state vs. registrar intelligence** with **zero runtime database or auth coupling**:

- **Nuspace owns:** NU SSO, completed courses/transcripts, degree audit, general timetable UX, campus superapp features.
- **SeatWatch owns:** High-frequency polling, longitudinal SQLite history, Telegram channel/bot/Mini App, holistic registration analytics, and versioned static JSON feeds.
- **Concrete integration points:**
  1. **Versioned Public Static Intelligence Feed (SeatWatch → Nuspace):** Serve small, stable, CORS-enabled JSON under `seatwatch.fyi/data/<semester>/insights.v1.json`. Because `workers/site` sets `run_worker_first: ["/preview/*"]`, `/data/*` is served purely by Cloudflare Workers Static Assets (free, unlimited, zero VM egress). Define an explicit **schema version**, **deprecation/removal notice window**, and **data license**. Nuspace's Schedule Builder can render SeatWatch badges (`Live: 28/30`, `Usually full by P1 · Y3`, bucketed watch demand) and 1-click **"Watch in Telegram"** deep links (`t.me/<bot>?start=watch_...`).
  2. **Shared Open NU Academic Data / Parser Repo (Joint):** Maintain one tested open-source parser suite for NU's official public documents (`xls_school_schedule_by_term`, `course_requirements` PDFs, verified public grade distribution reports) so neither project duplicates fragile scrapers.
  3. **Cross-Linking:** SeatWatch's starred courses link to Nuspace for degree audit; Nuspace can export completed course codes to SeatWatch's client-side Electives Finder (or consume SeatWatch's eligibility/survival feed directly).

---

## 3. Long-Term Product Tracks

### Track A — Holistic Registration Forensics & Public "State of NU Registration"
Turn DuckDB analytics + parsed `course_requirements` + archived schedule metadata into two static surfaces on `seatwatch.fyi`:

1. **Post-Semester "State of NU Registration" Report:**
   - Interactive static report published after each semester's Close deadline.
   - Covers cohort equity (starvation curves **normalized by courses actually open to each cohort**), YoY comparisons, department seat-rescue responsiveness, priority & requisite policy diffs, seat-hoarding vs. Drop-deadline dumps, and registrar infrastructure latency.
   - Doubles as neutral quantitative evidence for Student Government and departments planning future capacity.
2. **Live "Registration Signals / Anomalies" Feed (During Active Registration):**
   - Surfaces actionable mid-registration events: surprise capacity bumps & newly opened sections, silent section cancellations / ghost sections, instructor reveals (`TBA → Name`) and swaps, and unusual pre-gate movement.
3. **Scoped Alert Fast-Path & Personal Instructor Reveals *(deferred from immediate spec)*:**
   - First measure real `add_drop_liquidity` on historical data (if openings last `< 30s` or mostly reflect waitlisted churn, a fast-path adds noise).
   - If warranted, scope any fast-path strictly to `0 → >0` seats on **watched sections** (per-course rate-capped so burst traffic never hits Telegram's ~20 msg/min per-chat cap or piles up 1,000-user delivery batches), and give personal digests their own reportability filter separate from `ReportFormatter.has_reportable_course_change` (updating the glossary in [docs/architecture.md](../architecture.md)).

### Track B — Electives Eligibility Finder & "Hidden Gems" Discovery *(100% Client-Side)*
Core major classes are prescribed; **electives** (SSH Humanities / Social Science / Natural Science / Open / Tech) are where students face a hard multi-constraint search. Evolve [frontend/src/electiveFilters.mjs](../../frontend/src/electiveFilters.mjs) without building a full degree audit:

- **3-State Eligibility Model (Honest Uncertainty, Never Binary Yes/No):**
  - **No blocking rule found** *(not "Eligible"!)*: Parsed `PreRequisite` / `CoRequisite` / `AntiRequisite` AST finds no unsatisfied course requirement against the student's completed list (always accompanied by a reminder that transfer credits, minimum grades, and major/priority rules still apply).
  - **Check manually:** Rule contains unparseable prose or non-course checks (*consent of instructor*, *placement test*, *Junior standing / ECTS*, *minimum grade threshold*).
  - **Blocked:** Missing prerequisite or anti-requisite collision, naming the exact course(s).
  - **Always display the registrar's verbatim text** alongside any parsed badge.
- **The Combined Query:**
  > *Elective Category × No blocking rule found × Survives to my priority gate (derived from my cohort + course `1st–4th priority` rules) × Fits my free time slots × Add/Drop liquidity*.
- **Demand × Grade Distribution ("Hidden Gems") Layer:**
  - **Prerequisite check before designing:** Verify the exact provenance and public accessibility of NU's grade distribution source (confirm it is genuinely public before mirroring).
  - **Statistical & ethical guardrails:**
    - Suppress or aggregate low-`N` slices (`N < 15` minimum; stricter aggregation at instructor granularity so individual grades cannot be inferred).
    - Always show distribution shape + withdrawal (`W`) rate + exact terms & sample size (`n`).
    - Control for priority eligibility & capacity before labeling anything a "Hidden Gem" or "Easy-A rush"—raw fill speed is heavily confounded by *who is allowed to enroll in P1*!

### Track C — Local-First Plan A / Plan B / Plan C Survival Simulator *(100% Client-Side)*
Instead of an opaque AI schedule optimizer or fake single-number `"73% chance"` predictions (which fail under non-stationarity and Goodhart's Law / reflexivity):

- Uses preserved `Days`, `Time`, `Room`, and `Credits` from archived schedule metadata.
- Students build **Plan A + contingency swaps (Plan B / Plan C)** locally (`localStorage` + shareable URL hash, NUSMods-style, zero backend).
- **Transparent Historical Evidence (with Explicit Sample Size `n`):**
  - Show exact past observations with small-`n` warnings (*"Observed in `n = 2` Fall terms (same prof, cap 40): sold out at `P1 · Y3` (+4m); survived to `P2` 0/2 times; room cap 60"*).
- **One-click "Watch this plan in Telegram"** via the existing `/import` & Mini App watch flow.
- **Linked-section & cross-listing awareness:** Flag multi-type requirements (`L`/`R`/`Lb`) and shared-room cross-listed courses.

### Track D — Optional Read-Only `myRegistrar` Browser Extension *(Zero Backend, Zero Credentials)*
- Runs strictly client-side on `myRegistrar` pages the student already opened.
- **Read-only overlay only:** Injects SeatWatch historical gate-of-death, room headroom, and Add/Drop liquidity badges directly inside `myRegistrar` by fetching SeatWatch's public static JSON.
- **No crowdsourced waitlist write-back:** Submitting waitlist counts would require a dynamic write backend (contradicting our §5 constraint), invite data poisoning, and risk IT policy friction.

### Track E — Selective Offline Enrichment from `public-course-catalog/json`
Live probing (2026-12-10) confirmed `my-registrar/public-course-catalog/json` cannot replace XLS polling or `course_requirements` PDFs (lags on new terms, per-course `getSchedule` only, no waitlist field, `ORA-00936` on scalar `levels`, empty `getCourseDescription`). Once a term appears in `getSemesters`, it can be fetched **offline once per term** for optional enrichment:
- `SHORTDESC` (catalog description for tooltips/search)
- `FINALEXAM` (`true`/`false` flag per section from `getSchedule`)
- Stable numeric `COURSEID` mapping (joins to the `(1234)` IDs inside `course_requirements` prerequisites).

### Track F — Full Polling Algorithm Remake *(Post-Spring 2027)*
The current `Cadence` + `TwoPhaseScheduler` loop ([scheduler.py](../../src/seatwatch/automation/scheduler.py)) accumulated several interacting edge cases (`quiet → burst` 300s reset cliff, non-blocking downloads decoupled from sleep calculation, unbounded `pending_polls` queue during hangs, `PollResult(success=False)` conflated with `score=0`). Do **not** rewrite it 12 days before Dec 22 (apply only Slice 1's surgical fixes first); redesign it cleanly after Spring 2027 using the real download-latency telemetry captured during Dec 22 – Jan 22:

1. **Single-flight deadline loop + pure `PollPolicy`:**
   - Strictly **1 download in flight** (eliminate `pending_polls` pileup during 2-minute registrar hangs) with a hard total `asyncio.timeout`.
   - Pure policy function `(now, schedule, last_outcome {changed(score), unchanged, failed(kind, streak)}, last_latency_s) -> next_poll_at`, eliminating hidden mutable flags (`_new_poll_processed`, `_deferred`, `reset`).
2. **Proactive gate-phase schedule (replacing reactive-only burst entry):**
   - `pre_gate` (`[T-2m, T-0)`): health check + exact wake at `T=0`.
   - `gate_surge` (`[T=0, T+10m]`): immediate 10–15s polling without waiting for an initial high score; bounded failure backoff (`20s → 30s → 60s`).
   - `adaptive_burst`: smooth decay based on recent change velocity—no artificial 300s mode-transition cliffs.
   - **Latency-aware backpressure:** When registrar response time spikes (`> 10s` or consecutive errors), automatically stretch the poll interval proportionally so SeatWatch stays polite under portal stress.
3. **Clean separation of Polling vs. Reporting vs. Publishing:**
   - The poller's sole job is download → parse → store → emit `snapshot_stored(id, diff_summary)` + telemetry.
   - Channel reports, urgent personal alerts, `:15/:45` digests, and memory-capped website builds run as independent consumers of the stored snapshot log rather than tangled flags inside the scheduler loop.
4. **Deterministic virtual-clock simulator:** Replay `T-5m..T+30m` fault profiles (2-minute hang, slow trickle, 503 storm, Drop-deadline spike) in unit tests to verify request budgets, burst responsiveness, and politeness ceilings.

---

## 4. Complete Metrics Catalog & Statistical Caveats

### Group 1 — Already Scoped in Immediate Spec (Slice 4 DuckDB Queries)
1. **Gate-of-Death (Survival Gate)** — bounded by observation gap (`last_seen_at` → next `observed_at`).
2. **Gate-by-Gate Starvation Curve** — interim denominator = all UG courses; upgraded once `1st–4th priority` rules give the **cohort-eligible denominator**.
3. **Department Responsiveness Score** — cap-bump/added-section rate, median hours to intervention, peak over-cap (`Enr > Cap`), pre-gate fills.
4. **Add/Drop Liquidity & "Snipeability"** — visible `full → < cap` reopenings & open duration (reporting poll-gap bounds), split **before `Drop`** vs. **`Drop → Close`** (applicable to semesters with configured `deadlines`).
5. **Revealed-Preference Professor Demand** — time to reach `X%` fill compared *within the same course, term, and slot type* (controls for course popularity, section size, and priority tier); plus `TBA`/swap rate and observed 60m enrollment delta after `instructor_changed` (descriptive correlation, not causal claim, since swaps often coincide with gate windows).
6. **Course Offering Cadence / Rarity, Ghost Sections, Pre-`T=0` Churn, Pre-`Drop` Dumps** — multi-semester presence and anomaly indicators.

### Group 2 — Future Metrics (Unlocked by New Inputs)

| Metric / Signal | Required Input | What It Reveals & Caveats |
|---|---|---|
| **Live Crowd Demand (Bucketed Watch Interest)** | Anonymized aggregate counts from `telegram_bot.db` (new bot→site pipeline) | Real-time proxy for hidden demand without scraping `myRegistrar`. **Guardrails:** enforce a minimum count floor (e.g., `≥ 5`) or coarse buckets (`High / Spike`) to protect privacy and avoid herding distortion. |
| **Registrar Infrastructure Latency Profile** | Slice 1 download telemetry logs (`duration_s`, `bytes`, `status`) | Measures registrar hang duration per gate. **Caveats:** switching to `&academiclevel=1` breaks direct YoY timing comparison with older full-XLS logs; `us-east1` VM adds transcontinental RTT. |
| **Physical Room Headroom (`room_cap - section_cap`)** | XLS `Room` column (`"Green Hall - cap:231"`) | Physical upper bound on in-place expansion. **Caveat:** ceiling only—lab stations, TA ratios, and departmental policy also cap sections. |
| **Time-Slot & Day-of-Week Demand Bias** | XLS `Days` & `Time` columns | Early-morning / Friday demand discount. **Caveat:** only meaningful for large multi-section courses with genuine within-course time variation. |
| **Mid-Registration Schedule/Room Instability** | Archived XLS schedule metadata diffs | Detects `Days`/`Time`/`Room` edits occurring *after* students already enrolled. |
| **Cross-Level (`GR`/`PhD`) & Cross-Listed Spillover** | Daily full-level XLS snapshot + room/time overlap | Catches shared-capacity pools where grad or cross-listed enrollment consumes UG seats. |
| **Priority-to-Fill Attribution & Policy Drift** | Versioned `course_requirements` PDFs (parsed offline) | Explains *why* a course's fill curve shifted YoY when `1st–4th priority` eligibility or prerequisites changed. |
| **Downstream Bottleneck Forecast (Prereq Pipeline Pressure)** | Prior-term final enrollments (SeatWatch SQLite) + Prerequisite graph (`course_requirements`) | **Upper-bound forecast** of next semester's P1 demand vs. opening capacity (e.g., 210 enrolled in `CSCI 152` last term vs. 120 seats in `CSCI 235` next term). **Caveat:** enrollments ≠ completions (withdrawals, fails, and non-continuers reduce actual eligible demand). |
| **Demand × Grade Quadrant ("Hidden Gems")** | SeatWatch fill speed (priority-adjusted) + verified public grade distributions | Separates GPA-booster rushes, rigorous beloved courses, and Hidden Gem electives. |
| **Hoarding vs. Mid-Semester Regret** | Pre-`Drop` churn + mid-semester `W` rates | Flags courses that look attractive during registration week but drive high mid-semester withdrawals. |

---

## 5. Explicitly Rejected / Out-of-Scope Ideas

| Idea | Why We Are Not Building It |
|---|---|
| **Full Multi-Year Degree Audit & Handbook Transcription** | High catalog-year drift, major-specific exceptions, credit-standing/substitution rules; 95% accuracy causes real registration mistakes. Nuspace & academic advisors own this. |
| **Hosted Anonymous Professor Reviews** | Cold-start & outlier bias, moderation burden, defamation/university-admin takedown risk, and breaks the zero-backend static architecture. |
| **Authenticated Cookie / Credential Scraping for Waitlists** | Violates university IT policy, puts personal student accounts at disciplinary risk, and creates severe security liability if touching user session cookies. |
| **Crowdsourced Waitlist Write-Back in Browser Extension** | Requires a dynamic write backend (breaks §5 free-tier static model), vulnerable to data poisoning, and risks university policy friction. |
| **Opaque AI / Constraint Schedule Auto-Optimizer & Fake % Probabilities** | Ignores unmodeled student preferences; single-number probabilities mislead under non-stationarity and suffer Goodhart's Law / reflexivity. |
| **Dynamic User-Account Web Backend** | Breaks SeatWatch's ~$10/year Cloudflare Static Assets + 1 GB GCP `e2-micro` (1 GB/month egress) design when `localStorage` + URL hashes + Telegram Mini App already cover user state cleanly. |
