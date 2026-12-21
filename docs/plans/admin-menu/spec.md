# Operator menu: spec

Status: built, uncommitted, in review (21 Dec 2026). Owner wants slices 1–3 live before Spring 2027 P1 (Tue 22 Dec
09:00 Asia/Almaty); slice 4 ships with them and switches on when its token exists.
Source: owner thread 21 Dec 2026 (requests and answers below); registrar mailbox sample in
[evidence/announcements.md](evidence/announcements.md).
Checked: `main` at 43aa534d. Not checked: Google Workspace OAuth policy for nu.edu.kz.
Builds on: none. The owner approved shipping this during the 19 Dec – 23 Jan code freeze.

## 1. Goal & current state

The operator (the `TELEGRAM_BOT_TEST_USER_ID` user) gets a menu in the bot that shows
scheduler and bot health and recent warnings, queues scheduler work, and manages hidden
milestones. Registrar schedule announcements become hidden milestones automatically, and a
bot message with a Cancel button reports each one.

Today:

| Area | Now | Gap |
| --- | --- | --- |
| Menu | `/test` (`subscriptions/interactions.py:455`) replies once with semester, snapshot time, bot uptime, users, pending deliveries, last 5 bot log lines, and a "Simulate watched change" button; `/test rich …` sends probes | No navigation, nothing from the scheduler, no actions |
| Scheduler state | Lives only in the `seatwatch.service` process and the journal; `logs/scheduler_decisions.jsonl` holds cadence decisions | The bot (a separate unit) can't see it |
| Hidden milestones | `_`-prefixed priority labels in `settings.toml` (Summer 2026 `_Cap+`); `Schedule.from_settings` (`automation/scheduler.py:272`) turns every deadline and priority time into a hot window; site, forecast and bot skip `_` labels | Adding one needs a commit and a VM sync |
| Announcements | Arrive only by email | Nothing reads them |

## 3. Scope & slices

One agent, in order: the slices share the control store and the menu.

### Slice 1: control store and scheduler side

New package `src/seatwatch/control/` (shared by scheduler and bot; owns no enrollment
data). `store.py` wraps `data/control.db` (path from `directories.data_storage`), WAL mode,
`busy_timeout` 5000, created on first open. It is neither an enrollment DB nor the bot DB.

Tables (exact columns are the implementer's; keep these meanings):

- `runtime_milestones`: id, `at` (aware ISO time, registrar timezone), label, source
  (`manual` | `email`), announcement id or null, created_at, cancelled_at or null.
- `requests`: id, action (`poll` | `site` | `priorities`), requested_at, started_at,
  finished_at, outcome (`ok` | `failed` | `expired`) or null, notified flag.
- `scheduler_status`: one row, updated_at plus a JSON document (below).
- `log_records`: process (`scheduler` | `bot`), at, level, message; keep the newest 200 per
  process. Messages pass through the Sentry redaction in `observability.py` (make
  `_redact` public as `redact` and reuse it). No tokens, chat IDs or user IDs.
- `announcements`: see slice 3.

Scheduler changes (`automation/scheduler.py`):

- `Schedule.from_settings` also includes uncancelled runtime milestones. Tests inject them;
  they never read the real `data/`.
- A control task in `TwoPhaseScheduler.start`, every 15 s:
  - write the status document: mode, last poll start and result, next poll time, hot
    window now (yes/no), next milestone (time, and whether it is runtime or configured),
    each heavy job (state, last finish, duration, success), last report sent, process
    start time;
  - take pending requests: older than 10 min become `expired`; `poll` makes the next wait
    0; `site` and `priorities` call `HeavyQueue.request` with the job's rest skipped (they
    still honor the quiet window and run one at a time); record started and finished
    times and the outcome;
  - when the runtime milestone set changed, set `_poll_finished` so the loop recomputes
    its wait (the existing wake path).
- A logging handler on the scheduler's loggers stores WARNING and above, plus the
  `Heavy job …` INFO lines, in `log_records`.

### Slice 2: bot operator menu

New module `subscriptions/operator.py` (keep `interactions.py` from growing): a class that
registers `/test` and an `^op:` callback pattern, checked against `test_user_id` and a
private chat exactly as `developer_diagnostics` does today. Navigation edits one message in
place. Text follows `docs/writing.md`: sentence case, no "snapshot"/"payload", empty
states are sentences.

- **Home** (`/test`): one-line health ("Scheduler polling, last check 2m ago" / "Scheduler
  stopped, last seen 3d ago" when the status row is older than 2 min), next milestone,
  pending deliveries. Buttons: Status, Logs, Milestones, Announcements, Actions, Previews.
- **Status**: the scheduler status document, bot uptime and user counts (existing
  `BotRuntimeDiagnostics`), latest semester and stored time, `control.db` and data disk
  free space.
- **Logs**: newest 10 records across both processes, with level, process and local time;
  Older/Newer paging; Telegram's 4096-character limit truncates long lines, never the page.
  Raise the bot's in-memory ring from 5 to the shared store.
- **Milestones**: upcoming configured milestones (label, or "hidden" for `_` labels) and
  runtime milestones from the last 24 h onward, each runtime one with Cancel/Restore. "Add"
  asks for one message: either `YYYY-MM-DD HH:MM label` in registrar time, or a pasted or
  forwarded registrar subject or body (goes through the slice 3 parser and creates the
  milestone the same way). Reject times more than 1 h past or 120 days ahead, with a
  message that says what to send instead. The operator's pending "Add" state is consumed
  before `watch_text` sees the message.
- **Announcements**: the 10 newest (kind, effective time, sections count, milestone state).
- **Actions**: Check now, Publish site, Refresh priorities. Each inserts a request and
  confirms "Queued." If the scheduler status is stale it says "The scheduler is stopped.
  Requests expire after 10 minutes." The bot's delivery loop (`runtime.py:512`) also checks
  finished, unnotified requests and sends the result ("Site published in 3m 12s." /
  "Site publishing failed. See Logs.").
- **Previews**: the existing Simulate watched change and the `/test rich` modes, moved
  here unchanged.

The bot stores its own WARNING+ records in `log_records` (process `bot`).

### Slice 3: announcement parser and default-add intake

`control/announcements.py`, pure functions, no I/O:

- Kind, from the subject (inventory of all 382 emails in the evidence):
  - Tagged `[SCHEDULE ANNOUNCEMENT] `: `capacity` (CAPACITY RAISE/DECREASE, CAPACITY
    RAISE, CAPACITY DECREASE), `new_sections`, `schedule`, `priority`, `cancellation`,
    `instructor`, `classroom`, `postponed` (REGISTRATION POSTPONED …).
  - Untagged: `postponed` also for a subject with "Registration Update" or a body that
    says "postpone"; `key_dates` for "Registration Dates", "Key Dates" or "Registration
    Priorities Available"; `notice` for any other `[IMP]`/`[IMPORTANT]` subject; else
    `other` (exams, withdrawal, forms, personal replies).
  - A `Re:`/`Fwd:` prefix makes it `reply`, whatever follows.
- Effective time: subject `EFFECTIVE FROM HH.MM, MONTH D, YYYY` (also `HH:MM`, optional
  `AT`, `PM`; ignore any text after the suffix); `EFFECTIVE IMMEDIATELY` means received
  time; otherwise the body's first `effective from … at HH.MM` (strip `*`, join wrapped
  lines, year from the received time). For `notice`, the body's first explicit time with
  an optional date; for `postponed`, every such time (up to 10, one milestone each), since
  one email can move the whole priority schedule ("will now begin at 14:00", "starting from 22:00
  (10:00 PM) on August 19", "scheduled for 14:00 on December 13, 2024"); no time found
  means none. Registrar timezone.
- Sections: course rows from the body (`ABBR NUM … SECTION [CAP]`, see evidence), as
  (abbr, number, section, new cap or null). Unparsed rows are dropped, never guessed.

Intake (`control/intake.py`, used by the Gmail poller and the Add flow): record the
announcement once per message id. For milestone kinds (`capacity`, `new_sections`, `schedule`,
`priority`, `cancellation`, `instructor`, `postponed`, `notice`) with an effective time no more than 1 h past, add a runtime
milestone at that time (label from the kind, e.g. "Capacity change") **without asking**.
`classroom`, `key_dates`, `reply`, `other` and unparsed times add nothing. A
`postponed` message also says the site's slot times still show the old time until
`settings.toml` changes; a `key_dates` one says new key dates arrived. The bot then sends the
operator one message, for example:

```text
Capacity change from 16:00, Wed 26 Aug
ECON 211 1L, 1T, 2T, 3T; NUSM 401 1L and 4 more
Hidden milestone added: checks speed up around it.
[Cancel milestone]
```

Cancel edits it to "Milestone cancelled." with [Restore]. `classroom`, `key_dates`, `reply` and milestone kinds without a time send a plain
note without buttons (with the first 300 characters of the body); `other` is recorded and
shown on the Announcements page only. Notes for announcements received more than 1 h before intake (a first
backfill) are recorded silently.

### Slice 4: Gmail poller

In the bot process, next to the delivery loop, every `announcements.poll_seconds`.
Settings section `[announcements]`: `sender = "schedule-registrar@nu.edu.kz"`,
`poll_seconds = 120`. Secrets from `.env` only: `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`,
`GMAIL_REFRESH_TOKEN` (`SecretStr`, never logged). Without all three the poller is off and
Status says "Email intake is off."

`control/gmail.py` uses `httpx` (already a dependency; no Google client libraries):
refresh-token grant at `https://oauth2.googleapis.com/token`, then `users.messages.list`
with `q=from:<sender> newer_than:2d` (untagged emails matter too), then
`users.messages.get?format=full` for unseen ids; decode the `text/plain` part (fall back to
`text/html` stripped by `html.parser`). Scope `gmail.readonly`. On `invalid_grant` send the
operator one message a day: "Email intake stopped: Google rejected the token. Renew
GMAIL_REFRESH_TOKEN." Other errors back off and log a warning.

`docs/operations.md`: how to create the OAuth client and get a refresh token with the
OAuth 2.0 Playground (own client credentials, scope
`https://www.googleapis.com/auth/gmail.readonly`), the 7-day expiry for External apps in
Testing status, and where the variables go.

## 4. Build order

| Milestone | Slices | Leaves working |
| --- | --- | --- |
| A (tonight) | 1, 2, 3 | Menu, queued actions, manual and pasted milestones that move the scheduler |
| B (tonight, dormant) | 4 | Automatic email intake once the owner adds the token |

Deploy (owner-authorized, separately): sync, restart `seatwatch-bot.service` and
`seatwatch.service` before 08:30 on 22 Dec, well outside the 08:55 hot window.

## 5. Decisions

| # | Question | Choice |
| --- | --- | --- |
| 1 | Where the menu lives | Bot chat, `/test` with inline pages. **Owner, 21 Dec** |
| 2 | Service control | The bot queues scheduler work (check, site, priorities); no systemd control, no root. **Owner, 21 Dec** |
| 3 | Where runtime milestones live | A data file both processes read; the scheduler merges it with `settings.toml`. Record this exception to "derive scheduler behavior from settings.toml" in `docs/architecture.md`. **Owner, 21 Dec** |
| 4 | Email source | Gmail API poller on the VM. **Owner, 21 Dec**. Risk: the university may block the consent screen, and Testing-status tokens expire after 7 days. Pasting into Add uses the same intake. |
| 5 | Confirm before adding | Add by default; the message carries Cancel. **Owner, 21 Dec** |
| 6 | Which announcement kinds | All 382 registrar emails were classified (evidence). Milestones for capacity, new sections, schedule, priority, cancellation, instructor (students move when the professor changes), postponed and timed `[IMP]` notices; classroom, key dates, replies only notify; other is recorded. **Owner, 21 Dec** (all types, instructor); postponed and notice *Assumed*: both change when seats open |
| 7 | File format | One SQLite `data/control.db` for milestones, requests, status, logs, announcements. *Assumed*: two processes write it concurrently, which JSON files can't do safely; Litestream may replicate it harmlessly |
| 8 | What a runtime milestone affects | Only the scheduler `Schedule` (hot windows and the heavy-job quiet window); never the site, forecast slots or bot text. *Assumed*: same as `_` labels |
| 9 | Manual requests and quiet windows | Skip the rest timer, keep the quiet window and one-at-a-time. *Assumed*: quiet windows protect polling at milestones |
| 10 | Gmail client | `httpx` against the REST API, no new dependency. *Assumed*: three calls; Google libraries add many transitive packages |
| 11 | Plan PR first | Built in the same PR as the spec. *Assumed*: AGENTS.md wants plans merged first, but the owner wants this live before 09:00 on 22 Dec |

## 6. Out of scope

Starting, stopping or restarting units; editing `settings.toml` from the bot; showing
runtime milestones on the site; matching announcements to watches or notifying students;
Mini App admin pages.

## 7. Acceptance criteria

1. `Schedule.from_settings` with one injected runtime milestone at 16:00 reports
   `in_hot_zone` true at 15:56 and 16:09, false at 16:11; after cancelling it, false at
   16:00 (no configured milestone near). Failure example: the cancelled milestone still
   heats the window.
2. Scheduler loop test: a runtime milestone added while the loop waits 30 min wakes the loop
   within one control tick and the next wait is cut to the hot window start.
3. Request test: `site` queued while another heavy job runs starts after it, not in
   parallel; queued inside a quiet window it waits for the window end; a request 11 min old
   becomes `expired` without running.
4. `log_records` holds at most 200 rows per process, and a record whose message contains
   the bot token or a webhook secret is stored redacted.
5. Parser: each fixture from the evidence thread ids yields the kind, the effective time
   and sections. Required cases: `1a03cdefd9ff8ea1` capacity at 16:00 26 Aug 2026 +05:00
   with 9 rows and `ECON 211 3T` cap 60; `19fd0f8af8cba7a5` postponed at 14:00 5 Aug 2026;
   `198c32ffbb70c19a` notice at 22:00 19 Aug 2025; `193ab20bab647af7` notice at 14:00
   13 Dec 2024; `198c1fadceec78e2` notice with no time; `1922e03d7cbc9cfd` key_dates;
   `Re: [SCHEDULE ANNOUNCEMENT] PRIORITY…` reply; the `IMMEDIATELY Click to teach…`
   subject immediate. Failure example: `15.30 PM` parsed as 03:30, or "10:00 PM" in
   "22:00 (10:00 PM)" read as a second time.
6. Intake: the same message id twice creates one announcement and one milestone; a
   `classroom` one creates no milestone; one received 2 h before intake sends no message.
7. Operator test (`tests/test_subscription_operator.py`, pattern
   `tests/test_subscription_interactions.py`): a non-operator `/test` and `op:` press get
   no reply; the operator sees Home with six buttons; Milestones → Add → `2027-01-20 16:30
   Cap raise` creates a runtime milestone; `2020-01-01 10:00 x` is rejected with a message
   that names the format; Cancel then Restore toggles `cancelled_at`; a stale status row
   makes Actions say the scheduler is stopped.
8. Gmail test with `httpx.MockTransport`: list plus get feeds intake once; `invalid_grant`
   sends one operator message per day; no credentials means no requests and Status says
   "Email intake is off."
9. Every new string read once in a rendered bot message (local bot against a test token, or
   the operator test's captured text) against `docs/writing.md`.
10. `make check-fast` passes; `docs/architecture.md` records decision 3;
    `docs/operations.md` has the Gmail setup; `docs/plans/README.md` lists this spec.

## 8. Verification

```sh
uv run pytest tests/test_scheduler_loop.py tests/test_scheduler_heavy.py -q
uv run pytest tests/test_control_store.py tests/test_announcements.py tests/test_subscription_operator.py tests/test_gmail_intake.py -q
make check-fast
```

Throwaway state: tests use `tmp_path` for `control.db`; never open `data/` from a test.

## Comments

- 21 Dec 2026: written from the owner thread; build in this worktree
  (`t3/enhance-admin-test-menu`).
- 21 Dec 2026: slices 1–4 built in `t3/implement-admin-menu-spec`; `make check-fast` passes
  (1021 tests). Deviations: criterion 1 is tested against the real hot window (−5/+30 min),
  so 16:11 is hot and +31 min is not; request results are sent from a 5-second bot task
  beside the delivery loop, whose idle sleep reaches 30 s. Not checked: the Gmail poller
  against the real Google API (no token yet), and a rendered bot message on a test token
  (strings were read in the operator tests' captured text).
- 21 Dec 2026: review 1 (cross-family, 15 findings) fixed with tests; `make check-fast` passes
  (1037 tests). Changes beyond the text above: announcement notes are stored with the
  announcement and sent by the bot's 5-second operator task (so a refused send is retried);
  the Gmail poller only records. Milestones page in eights. Add labels are capped at 60
  characters. A paste whose first line isn't a registrar subject is read whole as the body.
- 21 Dec 2026: review 2 (9 findings) fixed with tests; `make check-fast` passes (1048 tests).
  Telegram refusing an operator message (BadRequest) drops it, other errors retry next round,
  and notes and request results no longer block each other; nothing is marked sent without
  `TELEGRAM_BOT_TEST_USER_ID`. A paste with no time from an hour ago to 120 days ahead is
  rejected and Add stays open; a pasted note whose reply failed goes out from the background
  sender. A heavy job that fails while a request waits retries at once. Request events keep
  the time they happened and one blocked request no longer holds up the others.
  Postponements read their time from the subject when the body has none. Capacity rows read
  the section from the end of the row.
