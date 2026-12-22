# 07: Final forecast and production

Status: resolved. Steps 2–6 were replaced by the 15 Dec cutover; the 21 Dec rebuild is live on the VPS and the owner checked the bot in Telegram (see Comments)
Blocked by: the owner's explicit authorization for each step
Size: subtle
Touches: owner's laptop (`data/`), production (VM `data/forecasts/`, bot DB, site), `docs/plans/registration-estimator/evidence/`
Milestone: Cutover

## Work

Not for agents to run alone (AGENTS.md: each production mutation needs explicit
authorization). Done inside the redesign's cutover window, Thu 17 Dec (fallback Fri 18
Dec 12:00). Never during the freeze (19 Dec – 23 Jan).

1. Wed 16 Dec evening, laptop (**data-only refresh**, Decision 24 — model and thresholds are
   already locked in ticket 10): sync the DBs from the VM (owner-approved, as on 2026-12-05),
   download the fresh Spring 2027 priority PDF (Decision 10), then run
   `seatwatch forecast build --semester "Spring 2027" --replace` (Lean v8) and verify the
   Spring 2027 sanity checks (`KAZ 313`/`KAZ 201`/`KAZ 350`, raw size `< 250 KB`). **Fallback:**
   if the Dec 16 rebuild fails any sanity check, ship ticket 10's last accepted build instead.
   Record the shipped sha256 and build time in `evidence/frozen.md`.
2. Code goes out with the redesign's cutover steps 1–2 (share, VM sync). That
   deploys the bot code with the `bot_profile` table, created when the bot restarts
   (a database change: ask), and refreshes `data/priorities/` on the VM (incorporating ticket
   10's Undeclared-year rule fix).
3. Copy the forecast JSON to the VM's `data/forecasts/` (a VM sync: ask). Check the
   sha256 on the VM.
4. The redesign's step 3 (`seatwatch deploy --force`) publishes the blob. Check
   that the Spring 2027 manifest references it, or that Fall 2026 is the latest
   published term and Spring 2027 has no site yet (then the blob appears when Spring
   2027 publishes).
5. Restart the bot (service state: ask). In Telegram, `/profile` then `/watches` on the
   owner's account.
6. If ticket 09 is green: the scheduler runs the live re-forecast after each slot
   ([staggering spec](../../stagger-runtime-work/spec.md)); there is no timer to install.
   Run `seatwatch forecast live --semester "Spring 2027"` once on the VM; it must
   refuse because no slot has opened. Without 09, skip this step.

If E3 wasn't green by Wed 16 Dec: do step 1 only (for scoring) and skip the rest.

## Done when

- Live site course page shows `At your slot` for a Spring 2027 course with a program
  set; the bot shows a verdict line; `evidence/frozen.md` has the hash; with 09,
  step 6's check refused as expected.

## Comments

- 2026-12-10: updated `Blocked by` (replaced wontfix 04 with 03, 10, redesign 29/30) and step 1 for the v8 build.
- 2026-12-10 (Claude review fixes): made Dec 16 a data-only rebuild (thresholds locked in ticket 10) with explicit fallback to ticket 10's accepted build, removed circular `Blocked by: 13`, and noted `data/priorities/` refresh for the Undeclared-year fix.
- 2026-12-15: the estimator went live with the [combined cutover](../../ovh-migration/cutover.md), which replaced steps 2–6. Left: rebuild the forecast by Mon 21 Dec, because the registrar changed the priority list after the build (ECON 120 tiers; ELCE 355 became ELCE 350), copy it to the VPS and publish; then check `/profile` and `/watches` in Telegram.
- 2026-12-21: rebuilt from the 19 Dec schedule and 21 Dec priority list and recorded in `evidence/frozen.md`; copied to the VPS (`b3a1d9fd…`) and published (`seatwatch deploy --force --deploy`, Spring 2027 manifest forecast blob `e9ccf882…`). `forecast live --semester "Spring 2027"` refused as expected. Only the owner's Telegram `/profile` and `/watches` check remains.
- 2026-12-21: the owner checked the Mini App, `/profile` and `/watches` in Telegram. Resolved.
