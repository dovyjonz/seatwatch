# 13: Production cutover

Status: ready-for-human
Blocked by: 12, the [site redesign](../../site-redesign/spec.md) go/no-go (Thu 17 Dec 12:00; on no-go, its Decision 10 revert), and the owner's explicit authorization for each step below (coordinate with estimator ticket 07 for the combined cutover)
Size: subtle
Touches: production only (VM checkout, site generation, the site Worker)
Milestone: Cutover

## Work

Not for agents to run on their own. AGENTS.md: "Code sharing, VM sync, Worker deploys
(site), database changes, and service state are separate actions; each production
mutation needs explicit authorization." Read `docs/operations.md` and the
`seatwatch-production` skill first.

Window: Thu 17 Dec 2026, fallback Fri 18 Dec by 12:00. Not after that: the freeze runs
from Sat 19 Dec to Sat 23 Jan 2027 (spec §10). If milestone C wasn't green by Wed 16 Dec,
skip this ticket until after 23 Jan.

Steps. Ask before each one, and report the result before the next:

1. Share the code: push the bookmark or merge to main.
2. VM sync (`make deploy-vm` or the documented equivalent), including the npm install for
   the new font packages.
3. Regenerate and deploy the site on the VM with `seatwatch deploy --force`
   (`main.py:189,214`): scheduled generation runs only within 7 days of a semester's
   milestones, so it cannot be relied on. Check that every configured semester
   republished with the new schema versions, and that the latest published semester
   renders in its state: Fall 2026 (`ended`) or Spring 2027 (`before`), depending on
   whether Spring 2027 has snapshots yet.
4. Deploy the site Worker (new preview cards, and `not_found_handling` if ticket 09
   added it).
5. Smoke-check production: Overview, Courses and a Course page on desktop and phone, in
   light and dark, and the Mini App from Telegram. The old hash links now land on the
   Overview without opening a course (expected; Decision 10).

Rollback: revert the commit, sync the VM and regenerate. Blobs are content-addressed, so
the old pointer's blobs regenerate.

## Done when

- The owner has confirmed each step, and production serves the new pages before Fri 18
  Dec 12:00.
- The result is recorded here with the commit id.

## Comments

- 2026-12-09: round 3 adds two steps (owner): install and enable ticket 28's `seatwatch-priorities` service and timer, and copy `data/priorities/` to the VM (or run `seatwatch priorities refresh` there once). Bot and Mini App code are unchanged by round 3.
- 2026-12-10 (cross-spec review): added ticket 25 to `Blocked by` and noted coordination with estimator ticket 07 (when estimator 05/06/09/10 ship in the same cutover, step 2/3 also copies `data/forecasts/spring-2027.json`, restarts the bot for `bot_profile`, and installs the live re-forecast timer if 09 landed).
- 2026-12-11: don't install the `seatwatch-priorities` service and timer or a live re-forecast timer. The scheduler runs both jobs ([staggering spec](../../stagger-runtime-work.md)). Copying `data/priorities/` to the VM still applies. If `seatwatch-priorities.timer` is already on the VM, disable it before starting the new scheduler (service state: ask).
