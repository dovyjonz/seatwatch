# Active plans

What is being built and where. Ticket status lives in each ticket file; update this page
when a spec starts, lands or is dropped. Finished specs are deleted (git keeps them).

| Plan | State (2026-12-11) | Next | Code branch |
| --- | --- | --- | --- |
| [Spring 2027 poller fixes](spring-2027-immediate-spec.md) | 0 of 4 slices | Slices 1 and 2, before the freeze | `t3/registration-roadmap-brainstorm` (`main` plus docs), so they can ship without the redesign |
| [Website redesign](website-redesign-spec/spec.md), round 3 | Rounds 1–2 and ticket 28 built, not deployed | 22, 23 and 31 | `estimator-run` |
| [Registration estimator](registration-estimator-spec/spec.md) | 01 and 02 built | 10 and 03 | `estimator-run` |
| [Restructure](repository-restructure.md) | Production steps and measurements left | Check the VM, then start the period | none: owner-run |
| [Roadmap ideas](future-roadmap-ideas.md) | Exploratory, after Spring 2027 | none | none |

`estimator-run` is the integration branch: it contains the redesign, the estimator and
every plan. The `website-redesign` branch is an old ancestor of it.

## Dates

- Thu 17 Dec: combined cutover (redesign 13 with estimator 07). Fallback Fri 18 Dec 12:00.
- Sat 19 Dec – Sat 23 Jan: code freeze.
- Tue 22 Dec 09:00: Spring 2027 registration opens.

Drop orders if days slip: redesign spec §14.4 and estimator spec §6.
