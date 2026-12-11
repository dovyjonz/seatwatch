# Active plans

What is being built and where. Ticket status lives in each ticket file; update this page
when a spec starts, lands or is dropped. Finished specs are deleted (git keeps them).

| Plan | State (2026-12-11) | Next |
| --- | --- | --- |
| [Spring 2027 poller fixes](spring-2027-immediate-spec.md) | 4 of 4 slices built, not deployed | Rehearse and deploy before the freeze; archive the Spring 2027 requirements again before 22 Dec (owner-run) |
| [Website redesign](website-redesign-spec/spec.md), round 3 | Rounds 1–2 and ticket 28 built, not deployed | 22, 23 and 31 |
| [Registration estimator](registration-estimator-spec/spec.md) | 01 and 02 built | 10 and 03 |
| [Restructure](repository-restructure.md) | Production steps and measurements left | Check the VM, then start the period (owner-run) |
| [Roadmap ideas](future-roadmap-ideas.md) | Exploratory, after Spring 2027 | none |

Everything built so far is on `main`, so start each ticket from `main` and merge it back.

**`main` is ahead of production.** It holds the unreleased redesign and estimator, so
syncing `main` to the VM before the cutover ships them. If the poller fixes must go out
alone, cherry-pick them onto `ec40fee7` (the last `main` before the redesign, plus docs)
and deploy that revision.

## Dates

- Thu 17 Dec: combined cutover (redesign 13 with estimator 07). Fallback Fri 18 Dec 12:00.
- Sat 19 Dec – Sat 23 Jan: code freeze.
- Tue 22 Dec 09:00: Spring 2027 registration opens.

Drop orders if days slip: redesign spec §14.4 and estimator spec §6.
