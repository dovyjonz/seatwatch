# Active plans

**Don't add plans here.** New work follows "Specs" in [AGENTS.md](../../AGENTS.md). This page
only tracks the older plans until they ship.

Ticket status lives in each ticket file; update this page
when a spec starts, lands or is dropped. Finished specs are deleted (git keeps them).
Each plan is a folder: `<plan>/spec.md`, with `issues/` for tickets and `evidence/` for what it measured.

| Plan | State (2026-12-22) | Next |
| --- | --- | --- |
| [Link preview images from the bot server](preview-images/spec.md) | Merged 22 Dec | Production cutover and live checks after the freeze |
| [Watching, bot and data fixes](watching-and-data-fixes/spec.md) | Live since 19 Dec | Delete the spec once the owner agrees nothing is left |
| [Spring 2027 poller fixes](spring-2027-poller/spec.md) | Live since 15 Dec | Archive the Spring 2027 requirements again before 22 Dec (owner-run) |
| [Website redesign](website-redesign/spec.md), round 3 | Live since 15 Dec | Close ticket 33, then delete the spec |
| [Site redesign](site-redesign/spec.md) | Live since 15 Dec | Finish the ledger check (AC 13), then delete the spec |
| [Registration estimator](registration-estimator/spec.md) | Live since 15 Dec; forecast rebuilt 21 Dec | 08 from Fri 25 Dec |
| [Stagger heavy work on the VM](stagger-runtime-work/spec.md) | Live since 15 Dec; the quiet window and proportional rest were dropped on 22 Dec, as the OVH VPS has CPU to spare | Watch it during registration |
| [Restructure](repository-restructure/spec.md) | Production steps and measurements left | Check the VM, then measure during the period (owner-run) |
| [Move production to the OVH VPS](ovh-migration/spec.md) | Production moved 15 Dec ([record](ovh-migration/cutover.md)) | Slices 3b and 6, from Sun 24 Jan |
| [Operator menu](admin-menu/spec.md) | Merged 21 Dec | Check it is deployed and working, then delete the spec |
| [Roadmap ideas](roadmap-ideas/spec.md) | Exploratory, after Spring 2027 | none |

Start each ticket from `main` and merge it back.

The redesign, estimator and poller fixes went live on the OVH VPS on 15 Dec. Merging is still
not deploying: check the running revision before assuming a later merge is live.

## Before Spring 2027 registration (owner-run)

1. Preserve the registrar's requirements PDFs:
   - Copy `data/registrar_archive/requirements/` from the laptop's main checkout to R2.
   - Just before 22 Dec, archive Spring 2027 again, because the list is still changing.
     In the main checkout run `scripts/fetch_registrar_ca.sh` once, then
     `seatwatch priorities refresh --semester "Spring 2027"`. A changed list is saved in
     `data/priorities/spring-2027/`; copy that PDF to R2 too.

Remove this section when it is done. The forecast rebuild and the Telegram check were done
on 21 Dec ([ticket 07](registration-estimator/issues/07-production.md)).

## Dates

- Sat 19 Dec – Sat 23 Jan: code freeze.
- Tue 22 Dec 09:00: Spring 2027 registration opens.
- From Fri 25 Dec: estimator 08, after the owner syncs the databases.
