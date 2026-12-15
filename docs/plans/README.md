# Active plans

What is being built and where. Ticket status lives in each ticket file; update this page
when a spec starts, lands or is dropped. Finished specs are deleted (git keeps them).

| Plan | State (2026-12-12) | Next |
| --- | --- | --- |
| [Spring 2027 poller fixes](spring-2027-immediate-spec.md) | 4 of 4 slices built, not deployed | Rehearse and deploy before the freeze; archive the Spring 2027 requirements again before 22 Dec (owner-run) |
| [Website redesign](website-redesign-spec/spec.md), round 3 | Rounds 1–2 and R22–32 built, not deployed; R25 superseded | Ships with the site redesign at the cutover |
| [Site redesign](site-redesign/spec.md) | Phase A done (gate G, 14 Dec); phase B ready-for-agent, not split | B1 Tue 15 – Wed 16 Dec; go/no-go Mon 21 Dec 12:00 |
| [Registration estimator](registration-estimator-spec/spec.md) | 01–03, 05, 06, 09 and 10 built, not deployed | 07 at the cutover |
| [Stagger heavy work on the VM](stagger-runtime-work.md) | Slices 1 and 2 built, not deployed | Ships with the Thu 17 Dec cutover; the live re-forecast is estimator 09 |
| [Restructure](repository-restructure.md) | Production steps and measurements left | Check the VM, then start the period (owner-run) |
| [Move production to the OVH VPS](ovh-vps-migration-spec.md) | Slice 3a built, not deployed; SSH hardened on the VPS | Slices 1, 2 and 4; cutover Fri 18 Dec |
| [Roadmap ideas](future-roadmap-ideas.md) | Exploratory, after Spring 2027 | none |

Start each ticket from `main` and merge it back.

**`main` is ahead of production.** It holds the unreleased redesign and estimator, so
syncing `main` to the VM before the cutover ships them. If the poller fixes must go out
alone, cherry-pick them onto `ec40fee7` (the last `main` before the redesign, plus docs)
and deploy that revision.

## Before Spring 2027 registration (owner-run)

1. Ship the poller fixes ([#116](https://github.com/dovyjonz/seatwatch/pull/116)) before
   the freeze:
   - Merge, then run `seatwatch rehearse --semester "Spring 2027"` on the VM.
   - Deploy as in [operations](../operations.md#deploy). Deploying `main` also ships the
     redesign. To ship only the fixes, cherry-pick them onto `ec40fee7` (untested) and
     include 35111970, without which change-triggered reports never run.
2. Preserve the registrar's requirements PDFs:
   - Copy `data/registrar_archive/requirements/` from the laptop's main checkout to R2.
   - Just before 22 Dec, archive Spring 2027 again, because the list is still changing.
     In the main checkout run `scripts/fetch_registrar_ca.sh` once, then
     `seatwatch priorities refresh --semester "Spring 2027"`. A changed list is saved in
     `data/priorities/spring-2027/`; copy that PDF to R2 too.

Remove this section when both are done.

## Dates

- Owner, 15 Dec: the redesign deploys directly on OVH. Order of work:
  [combined cutover](ovh-combined-cutover.md). It supersedes the separate GCP steps below.

- Thu 17 Dec: estimator 07 cutover on the current site. Fallback Fri 18 Dec 12:00.
- Mon 21 Dec: site redesign (R13) go/no-go 12:00, deploy that afternoon; fallback (revert)
  the same evening. Owner, 14 Dec.
- Sat 19 Dec – Sat 23 Jan: code freeze. The site redesign is exempt until Mon 21 Dec evening.
- Tue 22 Dec 09:00: Spring 2027 registration opens.

## Build order: redesign and estimator

Set 2026-12-11 for the 15 unfinished tickets. R = redesign ticket, E = estimator ticket.
Where this differs from the specs' own build orders, follow this one.

| Step | Target | Website track | Estimator and data track |
| --- | --- | --- | --- |
| 1 | Fri 11 – Sat 12 Dec | R23, R22 | E10, R31 |
| 2 | Sun 13 Dec | R24 | E03, R33, [staggering](stagger-runtime-work.md) |
| 3 | Mon 14 Dec | R27, then R26 | E05, E09 |
| 4 | Tue 15 Dec | R29 | Owner reviews R31 |
| 5 | Wed 16 Dec | R30, then E06 and R32 | Owner reviews R33; evening: E07 step 1 (final forecast build) |
| 6 | Sun 13 – Mon 21 Dec | [Site redesign](site-redesign/spec.md): mockup approved Mon 14; B1 Tue–Wed, B2–B4 Thu–Sat, B5 Sun, owner go/no-go Mon 21 Dec 12:00 | |
| 7 | Thu 17 Dec, fallback Fri 18 Dec 12:00 | | E07 cutover on the current site (owner authorizes each step) |
| 7b | Mon 21 Dec afternoon, fallback the same evening | R13 redesign deploy (owner authorizes each step) | |
| 8 | From Fri 25 Dec | | E08 |

Critical path: R23 → R24 → R27 → R29 → R30 → E06 → site redesign → cutover. Start R23 and E10 first.

- E10 before E03: E03 requires the `thresholds` and `tiersDigest` fields that E10 adds to
  the forecast file.
- Staggering slice 1 before E09: the scheduler's queue runs the live forecast, not a systemd timer.
- R27 merges before R26: they edit the same files, and R29 waits only for R27.
- E09 merges before R29 if it is ready, since both edit the manifest files. Don't hold R29
  for it.

If days slip, drop in this order: R33, E09, R32, E06, R30, then R27's change filter. Keep
R22, R23, R24, R26, R29 and staggering slice 1, and run the [site redesign](site-redesign/spec.md) on whatever landed.
