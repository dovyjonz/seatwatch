# Triage evidence, 16 Dec 2026

Code at `3383e615`. Live site and registrar files read on 16 Dec between 19:00 and 20:30.
"Confirmed" means read in code or measured. Anything else is marked.

| # | Report | Cause | Confirmed |
| --- | --- | --- | --- |
| 1 | Import popover stays open | `header.ts` closes only `details[name="header-panel"]`. Import uses the same floating `.profile-body` panel but `disclosure()` has no dismissal | Yes |
| 2 | Import drops section watches | `watching.ts` filters on `store.hasTarget(code)`; `/import` carries course codes only; `_confirm_import` rejects sections. With only section watches, the button is hidden | Yes |
| 3 | Star on Courses ignores section watches | The row star asks for the exact course target. The "Watched only" filter and the watch sort ask for any target | Yes |
| 4 | Bot is unpolished | See "Bot" below | Yes |
| 5 | Terms missing or buried | Only terms in `settings.toml` with a `registrar_url` are published. Overview has no term control, Courses hides all but two or three terms, Course offers two | Yes |
| 6 | Department total is seats | `courseFilters.ts` shows `totals.capacity`. `summary.departments` has no course count | Yes |
| 7 | 0/0 courses missing | `snapshot_processor.py` drops `Cap == 0`; two tables have `CHECK(capacity_count > 0)` | Yes |
| 8 | No registrar links | `registrar_url` reaches `PublishedSemester` but no page | Yes |
| 9 | Graphs are coarse | `slotObservations()` keeps one value per slot. All observations still reach the browser | Yes |
| 10 | No channel messages | Nothing reportable since the baseline. Polling and channel access work. See "Channel" below | Yes |
| 11 | "Today" is wrong | Hard-coded heading, and discovery time shown as event time. See "Today" below | Yes |
| 12 | Copy rule | Copy was rewritten in `af0519c9` against the Google, Microsoft and GOV.UK guides, but no lasting doc said so | Yes |
| 13 | Section type shown when none limits the course (17 Dec) | `calculate_availability()` always returns a limiting type, also for one type or a tie. `courseVerdict.ts` and `courseSections.ts` print it without a check; `seatsLabel()` in `courseList.ts` checks only for more than one type | Yes |

## Shared causes

- **Behaviour belongs to one instance, not the part.** Dismissal (1) and term choice (5)
  were each built for one place.
- **"Watched" has three meanings.** Whole course, some sections, or either (2, 3). Links,
  `/import` and typed codes each parse targets differently.
- **Data is dropped before display.** Zero-capacity rows (7), changes inside a slot (9),
  professors in the bot (4), registrar addresses (8) and older terms (5).
- **The time a change was found is shown as the time it happened** (11). It also affects the
  course change log and graph markers.
- **Silence has no explanation.** "No changes", "poller stopped" and "Telegram refused the
  message" look the same (10).

## Channel

- The 15 Dec cutover ran `poll`, then `baseline`, so the 38 changes up to 15 Dec 15:20:20
  were deliberately not posted ([record](../../ovh-migration/cutover.md)).
- The registrar's file on 16 Dec 20:18 matched the live site: 419 courses, 853 sections,
  39,983 seats, no course, section or seat difference. Five professor names were
  written in a different order. `instructor_identity()` already treats those as equal.
- Professor changes don't trigger a report, so no message was due.
- Checked on the VPS on 16 Dec at 20:42, read-only: the scheduler, bot, tunnel and replication
  services are running. The scheduler has been up since 08:43 without a restart. Its last poll was
  at 18:47 and found no changes; polls in the quiet period are 2 hours apart. The bot is a channel
  administrator that can post, and dry run is off. The last reported snapshot is the newest one.
  No post has been sent from the new server yet, so a real send is still unproven.
- `send_heartbeat()` reports a finished poll. It says nothing about Telegram.
- A failed send isn't retried while the file is unchanged. `_check_and_trigger_updates()` clears
  `_deferred` and starts the cooldown when it triggers the job, not when the job succeeds
  (`scheduler.py`). The next changed file does retry it.

## Limiting section types

Counted with `calculate_availability()` on the main checkout's databases, 17 Dec:

| Seats left by type | Spring 2027 (15 Dec) | Fall 2026 (28 Aug) |
| --- | --- | --- |
| One type only | 349 | 339 |
| Same number in every type | 60 | 55 |
| One type has the fewest | 10 | 21 |
| Some, but not all, tie for the fewest | 0 | 2 |
| All courses | 419 | 417 |

So the name means something for 10 of 419 Spring 2027 courses. Examples: ACCT 201 (lecture 59),
BIOL 230 (lecture 30, recitation 30), ECON 101 (lecture 340, tutorial 195).

## Today

- Viewed on 16 Dec, "Section changes today" listed 38 changes, all stamped 15 Dec 15:20:20.
- The previous snapshot was 8 Dec 21:35:51 and the poller was stopped between them. The
  changes happened at some time in that week.
- `getDayWindow()` already knows the day isn't today, but the before-registration branch in
  `sectionChanges()` ignores it.
- `state_snapshot.last_seen_at` of the earlier snapshot gives a lower bound, but a loose one.
  Unchanged polls skip the database (the digest check in `PollCommand`), so it isn't updated. On
  16 Dec it said 08:43 after a poll at 18:47.

## Zero-capacity undergraduate courses

Spring 2027, registrar file of 16 Dec 20:18. All sections have capacity 0:

| Professor | Courses |
| --- | --- |
| TBA | CSCI 447, KFL 201, KOR 101, KOR 201, PER 101 |
| Named | CSCI 111, KAZ 378, KFL 101, PLS 360, PLS 393 |
| Not recorded in the check | PLS 341 |

Some sections only: KAZ 202 (11L), KAZ 313 (1S, 3S), WCS 210/ASC 200 (1L, 30L, 38L, 39L).

What happened to earlier ones, from archived files:

- TBA, later opened: LING 277, LING 431, KAZ 300 (Fall 2025); LING 271, LING 473 (Spring
  2026); WCS 210 (Summer 2026).
- TBA, later removed: TUR 411 (Fall 2025), LING 373 (Spring 2026).
- Named, later opened: SOC 203, SOC 220 (Spring 2026). Named, later removed: LING 240.
- Had seats, went to 0, then removed: BIOL 110L, PLS 451 (Fall 2025); BIOL 110L, 120L, 301L
  (Summer 2026).

So "looking for a professor" fits only capacity 0 with TBA, and even then it's an inference.
Seats cut to 0 usually came before removal. Four Spring 2026 rows had enrollment above 0 with
capacity 0.

## Registrar files

Checked for Summer 2025 to Spring 2027 (term IDs 805, 822, 823, 824, 825, 826). Public, valid
TLS, HTTP 200, sent as downloads:

`https://registrar.nu.edu.kz/registrar_downloads/json?method=printDocument&name=<NAME>&termid=<ID>&academiclevel=1`

| Name | File |
| --- | --- |
| `school_schedule_by_term` | Sections PDF |
| `course_requirements` | Priorities PDF |
| `xls_school_schedule_by_term` | The spreadsheet SeatWatch reads |

They are live files, so they can be newer than the site.

## Older terms

The site answers 200 for Summer 2025 to Spring 2027, and 404 for Spring 2024, Fall 2024 and
Spring 2025.

| Term | Data in the main checkout |
| --- | --- |
| Spring 2025 | v2 database, 254 snapshots, 9 Dec 2024 to 10 Jan 2025, 462 courses, 898 sections, no professors |
| Spring 2024, Fall 2024 | v1 databases of about 90 KB, one final state |
| Fall 2023, Summer 2024 | One or two archived spreadsheets |

## Graphs

- Fall 2026 has 1,110 observation runs and Spring 2026 has 432 in `summary.semesterHistory`.
- `stepGraph.ts`, removed in `0af8d2e8`, drew each one
  (`git show 0af8d2e8^:frontend/src/components/stepGraph.ts`).
- On 13 Dec the owner asked for equal-width slots and dropped the stretched first minutes.
  Dropping the detail inside each slot wasn't part of that request.

## Bot

- No professor appears in any bot message. The digest reuses the channel report: a
  monospace table without course titles, page links or professors.
- The same long prompt returns after every miss, and times look like `2026-12-15 15:20:20`.
- Text exposes internals: "latest snapshot", "catalog", "payload", "Cleared N watch(es)".
- Search is in the Mini App, but `/watch` tells people to "search" and only the menu button
  and the add-a-watch keyboard open it.
- `/import` is missing from the command menu. One unknown course rejects the whole import.

## Channel posts

Replayed from the Fall 2026 database with today's formatter, 4 to 28 Aug 2026:

| Measure | Median | 90th percentile | Highest |
| --- | --- | --- | --- |
| Courses in a post | 5 | 16 | 198 |
| Section rows in a post | 6 | 24 | 348 |
| Posts in a day | 43 | 72 | 89 |

A typical post:

```text
📅 2026-08-14 16:56:52 · P3 · ALL

BIOL 301
  🟢 1L  :  29/40 (+1)

BIOL 320
  🟠 1L  :  22/24 (−1)
```

- Every post sends a sound notification, even for one seat.
- The order is alphabetical, so a section that just filled is as hard to find as any other.
- Nothing says what the colors mean or how many seats are left. There are no course titles.
- The post is written to a text file, read back, and split apart with a regular expression.

## Telegram features

From the [changelog](https://core.telegram.org/bots/api-changelog) and
[API reference](https://core.telegram.org/bots/api#rich-messages), read 16 Dec 2026. The current
version is 10.5 (22 Nov 2026).

| Feature | Version | Use here |
| --- | --- | --- |
| Rich messages: headings, tables, collapsible details, footer. 32,768 characters, 500 blocks including table rows, 20 columns | 10.1, Jun | Digest, My watches, course facts, channel posts |
| Buttons inside a rich message, including inside a table cell; compact tables | 10.3, Aug | Act on a watch from its own row |
| Disabled buttons | 10.3, Aug | Not needed |
| `<tg-time>`: relative time, or the reader's local time on tap | 9.5, Mar | "Seats as of 5 minutes ago", slot times |
| Button colors | Before 10.1 | Watch, Delete |
| Ephemeral messages | 10.2, Jul | No: a watcher must start the bot anyway to get private messages. Channels can use them for button replies since 10.4 |
| HTML widgets in private chats | 10.4, Nov | No: five weeks old, can't be forwarded, and the Mini App does this |
| Streamed drafts, topics, message effects | Various | No: nothing here is slow or chat-like |

- `python-telegram-bot` 22.8, the newest release, stops at Bot API 10.0.
  [Support for 10.5](https://github.com/python-telegram-bot/python-telegram-bot/issues/5424) is
  being written. Its `do_api_request()` sends `sendRichMessage` and `editMessageText` with the
  right JSON today (tested offline with a fake request class).
- `web_app` buttons work only in private chats, so channel posts need normal links.
- Telegram's docs say a client asks for confirmation before opening a link inside a rich message.
- **Not known:** what old Telegram apps show instead of a rich message, how a wide table behaves
  on a narrow phone, and what the notification preview shows. Slice 8 starts by finding out.
