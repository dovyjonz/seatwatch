# Stagger heavy work on the VM: spec

Status: slices 1 and 2 built, not deployed. Due before the Thu 17 Dec cutover.
Source: owner request, 2026-12-11: heavy work must not run at the same time as other heavy
work or during important polling.
Checked: code at `d60d18f9`. Not checked: the VM itself. Build times there have not been
measured since the build was optimized.

## 1. Goal and current state

Polling always wins. Everything heavy runs one job at a time, and nothing heavy runs
around a slot opening.

The VM is an e2-micro: 1 GB of RAM and 2 vCPUs that sustain
[12.5% each, with full-speed bursts of about 30 seconds](https://docs.cloud.google.com/compute/docs/general-purpose-machines).
CPU weights decide who goes first inside the VM, but they can't add CPU once the burst is
spent.

| Work | Cost | Runs today | Problem |
| --- | --- | --- | --- |
| Poll | small; every 10 s at peak | scheduler | none |
| Site build and upload | ~220 MB; 4 CPU minutes on the VM before optimization, ~5 s on the laptop now | after a change, 5 min after the last *start* | Can start right at a slot opening. A build longer than 5 minutes can be followed by another at once. |
| Priority list refresh | 310–360 MB, ~3 s CPU on the laptop | planned: its own hourly systemd timer | Drifts, so it can hit 09:00 or a running build. |
| Live re-forecast (estimator ticket 09) | not built, so not measured; recomputes the forecast for every section and later slot | planned: a timer 1 min after each slot opens | Runs at the busiest minute. |
| Channel reports, personal digests | small | scheduler, bot | none |

Steady use is about 410 MB. A build and a refresh together bring that to about 990 MB,
which is all the RAM.

**The re-forecast recomputes probabilities, not model weights.** Weights are trained by
`forecast build` on the laptop; the VM doesn't install pandas or scikit-learn. The
re-forecast still reads the database and recalculates on the VM, so it counts as heavy work.

## 2. Design

The scheduler already knows the slots and when it polls, so it runs all heavy work itself,
from one queue. The separate timers go away.

1. **One at a time.** When several jobs are due, the order is priority refresh, live
   re-forecast, site build, so one build publishes everything.
2. **Quiet window.** No heavy job starts from 20 minutes before to 10 minutes after any
   milestone in `settings.toml` (slots and deadlines). Work that comes due waits; several
   site updates become one. The 20 minutes give a running job time to finish.
3. **Polls never wait** for a heavy job.
4. **Rest between builds.** After a successful build and upload, the next one waits
   `max(5 min, 3 × the time that one took)`, counted from its end, so builds take at most
   about a quarter of the time. The one build after a re-forecast skips this rest.
5. Every job runs as a child process through the existing `isolated_command` (memory cap,
   low CPU and I/O priority).

Running jobs are not stopped when a slot opens. Stopping a build halfway can leave a
truncated blob or a hidden temporary file, and either makes every later build fail. A job
still running at a slot opening is logged as a warning.

**What still overlaps.** Outside the quiet window, polls during a rush come every 10–180
seconds, so a build will run across some of them, at low priority. Avoiding that would mean
pausing polling or not updating the site for hours.

**What users notice.** The site can be up to about 30 minutes behind around a slot opening,
plus build time. Telegram reports and digests are not delayed.

## 3. Slices

### Slice 1: the queue and the site build

Touches: `src/seatwatch/automation/scheduler.py`, `tests/test_scheduler_*.py`,
`tests/test_event_driven_scheduler.py`, `docs/architecture.md` (Runtime configuration).

- Replace `_website_job` and the website cooldown with the queue. A significant change marks
  the site as out of date; the queue decides when to build. The Telegram report keeps its
  own job and cooldown.
- Build and upload count as one job. A failed job stays due, is retried 10 minutes after it
  ended, outside the quiet window, and doesn't block other jobs. The rest rule doesn't apply
  to failures.
- When no term is active, the build is skipped as today. That clears it and counts as
  neither a failure nor a build.
- The site is due at scheduler start, because a restart forgets waiting work. An unchanged
  site makes this cheap.
- Job scopes outlive a scheduler restart. Name them `seatwatch-heavy-<job>`, and at startup
  start nothing while one is still active.
- Use registrar time (`_registrar_now()`) for milestones and monotonic time for rests and
  retries. The current cooldown uses the host's clock.
- Log `Heavy job <started|finished|failed> name=… duration_s=…`, one line when a quiet
  window holds work back, and the warning above.

### Slice 2: the priority refresh

Touches: `src/seatwatch/automation/scheduler.py`, `scripts/setup_vps.sh`,
`docs/operations.md`, tests.

- `seatwatch priorities refresh` is due at scheduler start and then an hour after each
  successful run. The command already skips terms outside their window.
- It uses `website.build_memory_max` as its memory cap and a 10-minute timeout.
- If a `latest.json` changed, the site becomes due. The build must notice the change too:
  `compute_semester_hash` (`website/checksums.py`) ignores this file today, so redesign
  ticket 29, which first publishes it, adds it to the hash.
- Delete the `seatwatch-priorities` service and timer from `setup_vps.sh` and
  `docs/operations.md`, and update the unit budget table there. The plans list installing
  them as a cutover step that hasn't happened; if the VM has them, the owner disables them
  before the new scheduler starts.
- Document that the refresh now stops when the scheduler is stopped, and that
  `seatwatch deploy`, `priorities refresh` and `forecast live` run by hand bypass the queue,
  so don't run them near a slot.

### Live re-forecast (built in estimator ticket 09, not here)

- The queue runs `seatwatch forecast live`, not a systemd timer. It is due from 30 minutes
  after a slot opens until the next slot opens, if the live file's `asOf` slot is older. A
  slot missed by then is skipped.
- Only for a term with a frozen forecast file, and only for visible priority slots with a
  later slot. Never for deadlines, `_` labels or the last slot (P3), where the command
  refuses and would otherwise be retried for weeks.
- It uses the newest snapshot when it runs, so *after* that slot's students registered
  (ticket 09 has the measurements). It first needs a successful poll that started at least
  20 minutes after the opening. Unchanged polls count but aren't stored, so the scheduler
  keeps that time in memory; after a restart the first poll provides it.
- Same memory cap and timeout as the priority refresh.
- Site builds may already run from 10 minutes after the slot, so seat counts don't wait for
  the forecast. One more build follows the re-forecast.

## 4. Build order

Slice 1, then slice 2, by Sun 13 Dec, before estimator ticket 09 starts. Both ship with the
Thu 17 Dec cutover; deploying and restarting need the owner's authorization as usual.

If slice 2 slips, don't install the priority timer: the owner runs the refresh by hand away
from slots. If slice 1 slips, ticket 09 doesn't ship for Spring 2027.

## 5. Decisions

| # | Question | Choice |
| --- | --- | --- |
| 1 | Who coordinates heavy work? | **Owner, 2026-12-11**: the scheduler. This replaces the hourly systemd unit the owner chose on 2026-12-09 (redesign Decision 32). Separate timers with a shared lock would still need the slot times copied into systemd. |
| 2 | How long is the quiet window? | *Assumed*: 20 min before to 10 min after. Going to +30 protects the whole rush, but leaves the site up to 50 min behind. |
| 3 | Do digests and channel reports wait too? | *Assumed*: no. They are light and matter most right after a slot opens. |
| 4 | Pause a build during each poll? | *Assumed*: no. More moving parts; low priority and the rest between builds come first. |
| 5 | When does the re-forecast run? | *Assumed*: 30 min after a slot, on the state at that time. In past terms about 93% of a slot's registrations were in by then, and 85% of the sections that fill had filled. It is also when the fastest polling window ends. |
| 6 | Stop a job that runs into a slot opening? | *Assumed*: no (see §2). Starting earlier is simpler and can't corrupt the site. |

## 6. Out of scope

A bigger VM, moving builds to CI (Stage 9 of the [restructure plan](repository-restructure.md)),
making the build itself faster, and changes to polling frequency, the bot or Litestream.

## 7. Acceptance criteria

Tests use a fake clock and fake child processes.

1. With all jobs due at once, they run one after another in the order in §2.
2. For a 09:00 slot, a change at 08:39 starts a build; changes at 08:41, 09:00 and 09:05
   start none, and exactly one build starts at 09:10. The same holds around a deadline.
3. After a restart at 09:05 with a site update waiting, a build starts at 09:10. With an old
   `seatwatch-heavy-*` scope still active at startup, nothing starts until it ends.
4. Polls keep their normal times while a heavy job runs, and a report triggered at 09:01 is
   sent without waiting. With polls constantly in flight, heavy jobs still start.
5. After a 4-minute build, the next one starts no sooner than 12 minutes after it finished;
   after a 30-second build, no sooner than 5 minutes.
6. A failed job is retried after 10 minutes and doesn't block the other jobs.
7. `git grep seatwatch-priorities -- scripts docs/operations.md` finds nothing.
8. A changed `latest.json` makes the site due; an unchanged one doesn't.
9. Production, first slot day (owner, read-only): for each of the four slots, the log shows
   no heavy job running in the first 10 minutes, and no two ever overlap. Record build
   durations and the slowest poll in Comments, then revisit Decisions 2 and 4.

## 8. Verification

```bash
uv run pytest tests/test_scheduler_loop.py tests/test_scheduler_coverage.py \
  tests/test_event_driven_scheduler.py tests/test_scheduler_cadence.py \
  tests/test_scheduler_burst.py
bash -n scripts/setup_vps.sh
make check-fast
```

## Comments

- 2026-12-11: reviewed by Gemini 4 Neon (high). Fixed: endless retries after the last slot,
  stopping builds halfway, builds that would miss a new forecast or priority list, a
  re-forecast input that contradicted the poll it waits for, and a rule that could keep
  heavy jobs from ever starting during 10-second polling.
- 2026-12-11, criterion 1: pass. `tests/test_scheduler_heavy.py::test_jobs_due_together_run_one_by_one_in_order`;
  every simulated run there also checks that no two children overlap.
- 2026-12-11, criterion 2: pass. `test_no_build_starts_in_the_quiet_window`, for a slot and
  for a deadline: builds at 08:39 and 09:10 only.
- 2026-12-11, criterion 3: pass. `test_restart_in_the_quiet_window_still_builds_after_it`
  (the priority refresh, also due at start, runs at 09:10 and the build right after it) and
  `test_nothing_starts_while_a_job_from_before_the_restart_runs`, with a fake `systemctl`;
  not tried against real systemd.
- 2026-12-11, criterion 4: pass. `test_polls_and_reports_do_not_wait_for_a_heavy_job` and
  `test_heavy_jobs_start_while_polls_are_always_in_flight`.
- 2026-12-11, criterion 5: pass. `test_the_next_build_rests_in_proportion_to_the_last`:
  12 minutes after a 4-minute build, 5 minutes after a 30-second one.
- 2026-12-11, criterion 6: pass. `test_a_failed_job_is_retried_without_blocking_the_others`
  and `test_a_retry_waits_for_the_quiet_window_to_end`.
- 2026-12-11, criterion 7: pass. The grep finds nothing;
  `test_the_priority_refresh_has_no_systemd_unit_of_its_own` keeps it so.
- 2026-12-11, criterion 8: pass. `test_a_changed_priority_list_makes_the_site_due`.
- 2026-12-11, criterion 9: open, owner-only, on the first slot day.
- 2026-12-11, implementation notes: the upload uses its own scope name,
  `seatwatch-heavy-site-upload`, because systemd may still be removing the build's scope when
  the upload starts. A job that times out or fails is killed with its whole process group, so
  npm or wrangler can't overlap the next job.
- 2026-12-11: Scoped jobs survive scheduler cancellation and event-loop shutdown. Failed or timed-out jobs use a bounded scope stop, and the queue waits for any remaining scope before starting more work.
