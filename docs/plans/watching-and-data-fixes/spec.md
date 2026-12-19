# Watching, bot and data fixes: spec

Status: implemented locally (Slices 0–9 on `t3/implement-bugfixing-spec`; unpushed, awaiting owner push/PR and post-freeze deploy). Slice 0 (writing rule) is done in the pull request that adds this spec.
Source: owner, 16 Dec 2026, twelve reported issues, then: use Telegram's newest features such as
rich messages, and make the channel posts readable. 17 Dec: hide the section type when none limits the
course.
Checked: code at `3383e615`, the live site, registrar files and VPS services on 16 Dec. Facts and measurements: [evidence/triage.md](evidence/triage.md).
Builds on: [site redesign](../site-redesign/spec.md) (look and components).

## 1. Goal and current state

What a student watches is the same on every page and in the bot. Dates, seat counts and graphs
show what the registrar's file showed, no more and no less. Every term we hold real history
for is two taps away.

Today section watches vanish between the site, the Courses star and the bot. Changes found on
15 Dec appear as "today". Courses without seats are missing, and graphs keep one value per
slot. The triage traces these to five shared causes, so fix the shared part, not the place
where it was noticed.

## 2. Rules

- All text follows [docs/writing.md](../../writing.md). Text quoted here is final unless it breaks
  that guide in context.
- One pull request per slice, from `main`. Merging doesn't deploy. Each deploy, database change
  and service restart needs the owner's go-ahead.
- Code freeze: Sat 19 Dec to Sat 23 Jan. Registration opens Tue 22 Dec 09:00. A slice that isn't
  merged, deployed and checked by Fri 18 Dec 18:00 waits until Sun 24 Jan.

## 3. Slices

### Before the freeze

#### Slice 1: Panels, stars, section types, departments and registrar links (site)

**Panels.** Move outside click, Escape and focus-out dismissal out of `components/header.ts`
into one helper that takes a `<details>` element. Use it for Profile, Theme and Import.
- Outside click and focus-out close the panel. Escape closes it and returns focus to its
  button.
- Only one floating panel is open at a time.
- A re-render of Watching keeps an open Import panel open. The helper takes an `AbortSignal`, so
  it leaves no old listeners (`rowListeners.signal` in `watching.ts`).
- Inline disclosures (filters, "Why", forecasts, department activity) don't close this way.

**Stars.** Add one function to `watchStore.mjs` that returns `none`, `sections` (with the
codes) or `course`. The Courses star, the course page button, "Watched only" and the watch
sort all use it.

| State | Courses star | Accessible label | Click |
| --- | --- | --- | --- |
| none | ☆ | Watch CSCI 151 | Watches the course |
| sections | Half-filled star and the count, such as "2" | Watching 2 sections of CSCI 151. Watch the whole course | Watches the course and replaces the section watches |
| course | ★ | Stop watching CSCI 151 | Removes the course watch |

- The half-filled star differs by shape as well as color.
- If stored data has both a course watch and section watches, the state is `course`.
- Adding a course watch deletes that course's section watches in the same step: in the browser
  store's `add()`, and inside the transaction in `store.add_watch()` for the bot.
- Replacing sections shows a status line with "Undo". Undo removes the course watch and adds the
  sections again. In the Mini App that takes several requests. If one fails, reload the watches
  from the server and say "Couldn't restore every section. Check your watches."
- The course page button reads "Watch", "Watching 2 sections" or "Watching".

**Section types.** Name a section type next to a course's seats only when it limits the course: at
least one other type has more seats left. With one type, or the same number left in every type, show
no name.

| Seats left | Course page today | After |
| --- | --- | --- |
| Lecture 59 (only type) | Lecture: 59 left | 59 left |
| Lecture 30, recitation 30 | Lecture: 30 left | 30 left |
| Lecture 340, tutorial 195 | Tutorial: 195 left | Tutorial: 195 left |

- Site: put the rule in `limitingTypeLabel()` in `sectionTypes.mjs`, which only its test uses today.
  Give it the course's sections, and remove its exception for lectures: a lecture that limits is
  named. Use it in `courseVerdict.ts`, `seatsLabel()` in `courseList.ts` and the caption in
  `courseSections.ts`. In that caption, leave out the whole "Lecture: 59 left." when no type limits,
  because the sentence before it already gives the seats.
- Page descriptions: in `availability.py`, drop "Limited by …" when every type has the same number
  left. When several types are all full, the sentence is "No registration places left."
- Link previews: the same rule in `seatsText()` in `workers/site/src/card.ts`, or in `card.py` if the
  [preview images spec](../preview-images-spec.md) has landed. "30 places left." and "No places left."
- Keep `limitingType` and `limitingTypes` in the data as they are. Seat totals, the default graph tab
  and forecasts need them, and a null `limitingType` turns the forecast off.
- Type names stay where they label a group: graph tabs, section groups and the preview's type table.

**Departments.** On Courses, replace "Total seats" with "Courses". Count courses per department
from `summary.courses`. The seats-taken meter stays.

**Registrar links.** Under the sections table on the course page, and under the list on Courses:
"Check the registrar's files: sections (PDF), priorities (PDF). They can be newer than
SeatWatch." Show it for every published term.
- Build both PDF addresses in one Python function from the `termid` in `registrar_url`. Leave
  `settings.toml`, the poller and `priorities refresh` alone.
- Publish the addresses in the term summary as `registrarFiles`.

**Publishing (slices 1 and 2).** The browser rejects unknown summary fields. Add each new field to
`static_manifest.py` and `SUMMARY_FIELDS` in `manifestData.mjs`, and raise `PUBLICATION_REVISION`
so every term is published again in the same deploy.

Pattern files: `components/header.ts` (dismissal), `watchToggle.ts` (star).

#### Slice 2: Say when changes were found (site and read model)

- Read `state_snapshot.last_seen_at` in `website/data.py`. Publish `previousSeenAt`: for each
  timestamp, the `last_seen_at` of the snapshot before it, or `null` for the first. Publish one
  list each for `summary.timestamps`, `department.timestamps` and
  `department.extraChangeTimestamps`, with the same order and length.
- Keep `last_seen_at` true. An unchanged poll skips the database today. Make it update the latest
  snapshot's `last_seen_at`, at most once every 10 minutes, to keep writes and replication small.
  This part needs a scheduler restart. If the owner doesn't want one before registration, ship the
  rest: changes are then at worst shown with too wide a range.
- A change is *dated* when the gap between the two times is at most 1 hour. Otherwise it's a
  *range*.
- Overview heading: "Section changes today" only if every listed change was found today and is
  dated. Otherwise "Latest section changes".
- Caption for a range: "Found Tue 15 Dec 15:20. The previous recorded check was Tue 8 Dec 21:35."
- In the table, the change log and graph marker labels, a range shows "8–15 Dec" instead of a
  time. A marker stays at the time the change was found.
- Before registration, list the latest day with changes, from 00:00 to 24:00 Almaty time. During
  registration, keep the current day start.
- Empty state: "No changes since the timetable was published on Tue 8 Dec." if there's only one
  snapshot, otherwise "No section changes in this period." Neither claims a check after the data's
  time.
- The stamp "Data from Tue 15 Dec 15:20" becomes "Last change found Tue 15 Dec 15:20". An
  unchanged poll doesn't republish the site, so the page can't claim a later check.

#### Slice 3: Import section watches (bot first, then site)

Format sent by the site, and accepted by the bot:

```text
/import
Spring 2027
CSCI 151
MATH 162 / 1L
```

- A line without a slash is the whole course, so messages copied before this change still work.
- If a whole course is watched, its sections aren't listed separately.
- The bot resolves typed codes and import lines with the same function
  (`catalog.exact_target`). `decode_course_import` already lets section lines through; rename it
  to `decode_watch_import`. Remove the course-only checks in `_show_import_receipt` and
  `_confirm_import`.
- Unknown lines don't block the rest. The confirmation lists what will be added and what wasn't
  found. If nothing is found, there's no confirm button.
- Site: show the import button for any watch, still only outside the Mini App. The panel says: "1. Copy your watches. 2. Open the
  bot and paste." The copy button reads "Copy", then "Copied" for 2 seconds. If copying fails,
  show the text selected in a read-only field.
- If the text is over Telegram's 4,096 characters, show one Copy button per part: "Copy part 1 of
  2". The number isn't in the copied text. Each part is a valid import.
- Delete `telegramImportPresentation` (used only by its test).

Deploy the bot before the site. The old bot rejects section lines.

### After the freeze

#### Slice 4: Prove that reports can be sent

- `seatwatch doctor --telegram` calls `getMe`, `getChat` and `getChatMember` for the configured
  channel and reports whether the bot can post there. It sends no message and prints no ID, title
  or token.
- `seatwatch doctor` also prints, for the active term: last successful poll, last changed
  snapshot, last reported snapshot, and whether changes are waiting to be reported.
- Fix the retry gap in the evidence: a failed report is tried again on the next poll, even if the
  file is unchanged, and the cooldown starts after a successful send.
- After 30 minutes of failed reports, stop the heartbeat so the existing alert fires. Send it
  again as soon as a report succeeds.
- Add both commands to `docs/operations.md` under the pre-registration checks.

#### Slice 5: Full-detail graphs

- Keep equal-width slot columns. Inside a column, time runs linearly from the slot's opening to
  the next one, or to the term's last observation for the final column.
- Draw a step at every observation from `buildCourseSeries()` and `summary.semesterHistory`.
  No smoothing, averaging or sampling.
- The prior term uses the same fraction of its own slot. Its readout shows its real time.
- Gaps in recording break the line, as now.
- Pointer and touch: the readout follows the nearest observation and shows date, time, taken,
  capacity and change since the last one. Left and Right move by observation, Page Up and Page
  Down by slot, Home and End to the ends.
- "Graph data" keeps one row per slot.
- Sparklines keep one point per slot. At their size, more wouldn't be visible, and it would need a
  bigger course index.
- Delete `indexedStepPath`, `slotObservations` and the unused parts of `graphScale.mjs` once
  nothing imports them.

Pattern, if the clone has full history: `git show 0af8d2e8^:frontend/src/components/stepGraph.ts`.

#### Slice 6: Every term, from every page

- Make the term in the header a menu on Overview, Courses and Course. It lists all published
  terms, newest first, and marks the current one. It uses the panel helper from slice 1.
- On Course, embed the terms that offered the course when the page is generated, from
  `database.latest_course_codes()`. Don't load every term's manifest in the browser.
- Choosing a term keeps the page, and on Courses the search and filters. On Course, a term where
  the course wasn't offered is listed with "Not offered" and links to that term's Courses page
  with the course code searched.
- Remove the hidden term buttons on Courses. Keep the comparison link on Course.
- Publish Spring 2025. It needs registration dates in `settings.toml`. Find them in the
  registrar's academic calendar. If they can't be confirmed, publish without slots and show
  "Registration times for this term weren't recorded."
- Archived terms are never polled or forecast because of this change.
- Don't publish Fall 2023 to Fall 2024: there's one final state and no history.

#### Slice 7: Courses without seats

Store:
- Stop dropping rows with capacity 0. Keep dropping missing or negative capacity. `excel_reader.py`
  turns a blank or unreadable `Cap` into 0 today, so make it return `None` for those first.
- Change both checks to `capacity_count >= 0` and set the schema version to 3. SQLite can't
  alter a check, so rebuild the two tables in one transaction. Provide `seatwatch db migrate
  --semester`, which refuses to run without a fresh backup file, and run it on every
  published term's database. Delete the command after production is migrated.
- Update the "v2 schema only" rule in `AGENTS.md`.
- Fill is 0 when capacity is 0.

Meaning, in one shared function per language (`availability.py`, `status.mjs`):

| Data | Label | Detail |
| --- | --- | --- |
| Capacity 0, professor TBA or blank | No seats | Professor not assigned |
| Capacity 0, professor named | No seats | The professor's name |
| Capacity 0, enrolled above 0 | No seats | Also show the enrolled number |

- Never call these full, open or likely open. They don't count in full sections, seat totals, fill
  shares, forecasts or the filters for full and open. They do count as courses and sections.
- Places that would get this wrong, beyond divisions: `enrolled >= capacity` and "0 left" checks in
  `aggregates.py`, `events.py`, `forecast/show.py`, `courses.ts`, `courseSections.ts`,
  `registrationGraph.ts`, `registrationForecast.mjs`, `courseVerdict`; the zero-capacity error and
  allowed `availability.status` values in `manifestData.mjs` and `static_manifest.py`.
- A course has the label only when all its sections have capacity 0. Otherwise those sections are
  ignored for the course's status.
- Courses gets a "No seats" filter. With it on, a caption says: "The registrar lists these courses
  without seats. In past terms, some opened later and others were removed."
- They can be watched. 0 to N seats is a reportable change, "Seats opened, 24". N to 0 is "Seats
  removed". A new course without seats is posted like any new course, with "No seats".
- Order on the VPS, so that hidden rows aren't posted as new and no service opens a database of the
  wrong version: stop the scheduler and bot, back up every published term's database, deploy the
  code, migrate each database, run `poll` and `baseline`, start both services. To undo it, stop
  them, restore the backups and deploy the old revision. `db migrate` opens SQLite directly,
  because `DatabaseManager` refuses other versions.
- Don't backfill older terms.

#### Slice 8: Bot, with rich messages

Use Telegram's [rich messages](https://core.telegram.org/bots/api#rich-messages) for anything with
rows. Short confirmations stay normal messages. Search and browsing stay in the Mini App.

**8a. Try it first.** Build the four samples below from a real snapshot. Send them through the
`/test` command to the owner's account, and the channel post to a private test channel the owner
provides. Check iPhone, Android or Desktop, and Web, in light and dark:
- Does the table fit 360 px without cutting numbers?
- Does the notification preview start with the useful part?
- Do buttons inside a table cell work, and does a `t.me` link ask for confirmation?
- What does an app from before June 2026 show?
- Can one message be edited from rich to rich, plain to rich and rich to plain? If plain and rich
  can't replace each other, make every screen with buttons rich, and send a new message when an
  old plain one is tapped.
- Does `<tg-time>` work without a format? The docs show it only with one. If not, use `format="t"`
  next to the Almaty time.

Show the owner the screenshots and settle the layout before 8b. If buttons in cells don't work well,
use numbered buttons under the table. If `t.me` links ask for confirmation, try a `url` button in
the cell. Don't build a second plain-text version of each message. If old
apps show nothing useful, stop and ask the owner.

**8b. One sender.** Add `telegram_rich.py` with functions to send and edit a rich message from HTML,
using `bot.do_api_request()`, because `python-telegram-bot` 22.8 has no method for it. The bot,
dispatcher and channel reporter all use it. It raises the same errors as normal sends, so retry and
rate-limit code doesn't change. Action buttons under a message use the normal inline keyboard. Replace it with the library's methods when they're released. Escape
all registrar text. Set `skip_entity_detection`, so course codes don't turn into links.

**Course facts** (link to watch, watch details):

```html
<h4>CODE Title</h4>
<table compact>
<tr><th>Section</th><th align="right">Taken</th><th align="right">Left</th></tr>
<tr><td>1L, Surname</td><td align="right">T of C</td><td align="right">N</td></tr>
</table>
<footer>Seats as of <tg-time unix="…" format="r">15 Dec 15:20</tg-time></footer>
```

Buttons: Watch (blue) or Stop watching, then Open course (Mini App). Its address is the site's base
URL plus the course page's path, built without reading generated files.

**Names in tables.** Last word of the professor's name, and "+1" for each further professor. For
names written "Last, First", the part before the comma.

**My watches.** One table with one row per watch: course or section, taken, left. A whole-course row
names a section type only when it limits the course (the rule in slice 1). The first cell is a callback button in the
`link` style that opens that watch. Full watches show "Full" in the last column. No paging: 400 rows
at most, then "Showing 400 of N watches." Forecasts for the reader's slot move to the watch's own
screen, because a table can hold only inline text.
- Callback data is limited to 64 bytes. `detail:` plus a 58-byte target is 65, so shorten the prefix.

**Digest.** Heading: what matters most, such as "CSCI 151 1L is full" for one change, or "2 sections
filled, 1 open again" for several. Then one table: section and professor, taken, change, left. Order:
opened or open again, filled, seats added or cut, added or removed, the rest. Past five courses, "the
rest" goes into `<details>`. Buttons: My watches, and Open course when there's one course.
- Include professor changes on watched sections when the digest has at least one other change. The
  Change column says "Now Surname". They never trigger a message. Section watches lose them in
  `filter_comparison()`, course watches in `ReportFormatter`.
- Split only past 450 blocks or 30,000 characters, between courses.
- `render_personal_digest()` returns messages with their buttons, not only text. The dispatcher adds
  no buttons itself. `/test` uses the same function.
- A half-sent digest stores a message index. Before deploying, let pending deliveries finish.

**Text.**

| Place | After |
| --- | --- |
| `/start` | "Get a message when seats change in courses you watch." Buttons: Find courses (Mini App), My watches |
| `/watch` with no code | "Send a course code, such as CSCI 151 or CSCI 151 / 1L." Button: Find courses |
| Code not found | "CSCI 999 isn't in Spring 2027. Check the code or find the course in the app." Button: Find courses |
| Link to watch | Course facts. Watching still needs a tap on Watch |
| Stop watching | One tap, then "Stopped watching CSCI 151." and Watch again |
| Clear all, delete data | Still ask first, with a red button |
| Old button | Show My watches, with the notice "That button expired." |

- TBA and blank professors show "Professor not assigned" in course facts. Other tables leave the name
  out, to save width.
- A slot time uses `<tg-time>` without a format: it reads in Almaty time, and a tap shows the
  reader's own.
- Answer each button press once, after the action, with a short notice such as "Watching CSCI 151".
  The code answers before it acts today. Answer without text in a `finally` if the action failed or
  returned early, and ignore Telegram's "query is too old" error.
- Add `/import` to the command menu.
- Check every string in `interactions.py`, `formatting.py` and `miniapp.py` against the writing
  guide, not only the ones above. The site shows the `miniapp.py` errors.
- Update `.agents/skills/seatwatch-telegram/SKILL.md`: one-tap removal, section import, rich
  messages.

#### Slice 9: Channel posts

A reader should see in two seconds whether anything they care about happened. Fall 2026 had a
median of 43 posts a day, so most must be quiet and short.

```html
<h4>2 sections filled, 1 open again</h4>
<table compact>
<tr><th>Section</th><th align="right">Seats taken</th><th align="right">Left</th></tr>
<tr><th colspan="3" align="left"><a href="WATCH LINK">CODE</a> Title</th></tr>
<tr><td>1L, Surname</td><td align="right">60/60 (+2)</td><td align="right"><b>Full</b></td></tr>
</table>
<details><summary>Seat changes in 14 more courses</summary>…</details>
<footer>P3, all years. Seats as of <tg-time unix="…">14 Aug 16:56</tg-time></footer>
```

Three columns, to fit a phone. Other rows use the same columns:

| Change | Seats taken | Left |
| --- | --- | --- |
| Section added | 0/25, new | 25 |
| Section removed | Removed | blank |
| Capacity changed | 20/30 (was 20) | 10 |
| Seats opened from 0 | 0/24, opened | 24 |
| No seats | 0/0 | No seats |
| Course added or removed | One row under the course: "New, 3 sections" or "Removed" | blank |

- **Heading.** Count the important kinds in this order: opened, open again, filled, courses or
  sections added or removed, capacity changed. Show at most three. If there are none: "Seat changes
  in 5 courses". Name the course and section when there's only one important change.
- **Order.** Courses with an important change come first, in the same order as the heading. The rest
  follow by course code. If the rest is more than five courses, put them in `<details>`.
- **Words, not colors.** Remove the emoji. "Full" replaces the red dot. Numbers carry the rest.
- **Sound.** Send with sound only if a section got its first seats, filled or opened again (also when
  seats were added), or a course or section was added or removed. Otherwise set `disable_notification`.
- **Buttons.** None under channel posts (at 43 posts/day they add visual noise; course codes keep
  their watch links, and bot/site links live in the channel bio/pinned post).
- **Size.** Always one message. Past 450 blocks or 30,000 characters, leave out routine courses from
  the end, then the least important ones, and say "Seat changes in N more courses are on the site."
  One message means a post can't be half sent, so no new delivery state is needed.
- **Path.** Build the post from the comparison. The text file is no longer read back or parsed.
  Delete `telegram_formatting.py`, the emoji formatter and `--send-txt`. Keep writing the sent
  HTML to `data/changes/` as `.html`. `cleanup_old_reports()` and `rehearsal.py` look for `*.txt`,
  so change both, and delete the old text files once.
- Reporting cadence, the rules for what is reportable, and the order "channel, log, digests" don't
  change.

## 4. Build order

1. Before the freeze: 1, then 2 and 3 at the same time. Deploy the bot first, then the site.
2. After it: 4, 5 and 6 in any order. Then 7, then 8, then 9.

Slices 8 and 9 use the labels from 7 and share the sender and change order. If time runs out before
the freeze, drop registrar links, then the department count.

## 5. Decisions

| # | Decision | Who |
| --- | --- | --- |
| 1 | Only slices 1 to 3 ship before the freeze | *Assumed*: a database rebuild or new message format days before registration is the larger risk |
| 2 | Clicking a partly watched star watches the whole course, with Undo | *Assumed* |
| 3 | "No seats" and "Professor not assigned", never "looking for a professor" | *Assumed*: courses with a named professor also have 0/0, and some are later removed |
| 4 | Publish Spring 2025, not the earlier terms | *Assumed*: earlier terms have no history |
| 5 | Equal-width slots with linear time inside | Equal width: owner, 13 Dec. Linear: *Assumed* |
| 6 | Stopping one watch takes one tap, with Watch again | *Assumed*: changes a skill rule |
| 7 | Professor changes appear in digests but don't trigger one | *Assumed*: keeps the channel's rule |
| 8 | All user-facing text follows `docs/writing.md` | Owner, 16 Dec |
| 9 | Links go to the undergraduate PDFs | *Assumed*: SeatWatch lists undergraduate courses |
| 10 | Use rich messages and other new Telegram features | Owner, 16 Dec |
| 11 | Call the new methods directly until the library supports them | *Assumed*: one small file, and support is in progress |
| 12 | Channel posts about single seats are silent | *Assumed*: 43 posts on a median day |
| 13 | No widgets, streaming, topics or ephemeral messages | *Assumed*: reasons in the evidence |
| 14 | No section type is shown when none limits the course | Owner, 17 Dec |
| 15 | Types with the same number of seats left don't limit the course. If only some of them tie for the fewest, the names shown today stay | *Assumed* |
| 16 | No inline buttons under channel posts (keep clickable course-code watch links) | Owner, 19 Dec |
| 17 | No `PageUp`/`PageDown` shortcuts on graphs; keep linear time inside equal-width slot columns | Owner, 19 Dec |

## 6. Out of scope

- Accounts or automatic sync between the site and the bot outside the Mini App.
- Posting a test message to the channel. The owner can ask for one.
- A live "last checked" time on the site. It needs a new endpoint or a publish per poll.
- Forecasts for courses without seats.

## 7. Acceptance criteria

1. Clicking outside, pressing Escape and tabbing out each close Import, Profile and Theme.
   Opening one closes the others. Covered in `browser-smoke.spec.mjs` and `iphone.spec.mjs`.
2. With only MATH 162 1L watched: the Courses star shows the sections state, "Watched only"
   lists MATH 162, and the course page reads "Watching 1 section".
3. Clicking that star, then Undo, restores exactly 1L.
4. Every department's "Courses" number equals its rows on Courses with no filter.
5. Both registrar links on each published term match the addresses in the evidence.
   `settings.toml` is unchanged.
6. With `asOf` 15 Dec 15:20:20, the previous check 8 Dec 21:35:51 and now 16 Dec, Overview
   doesn't contain "today" and shows both dates.
7. With changes found at 10:05 today, 5 minutes after the last check, the heading is "Section
   changes today" and the row shows 10:05.
8. Adding a course watch leaves no section watch for that course, in both stores. An import with one
   course, one section and one unknown code adds two watches and names the unknown
   one. A courses-only import still works.
9. A site with only section watches shows Import, and the copied text passes through the bot's
   parser to the same targets.
10. `doctor --telegram` reports success, a missing channel and missing posting rights with
    different text and exit codes. Tests use a fake Telegram and check that no ID is printed.
11. A failed send followed by an unchanged poll sends the report once.
12. For a fixture with five observations in one slot, the path has five steps, and the arrow
    keys read five times. A step appears at each `semesterHistory` run for Fall 2026.
13. From any page, any published term opens in two clicks or taps.
14. Migration keeps every row count and the result of `get_snapshot_data` for the first, middle
    and last snapshot of each database copy. `PRAGMA integrity_check` returns `ok`.
15. For the Spring 2027 file of 16 Dec, the 11 courses in the evidence appear as "No seats".
   A blank capacity is still dropped.
    The totals stay at 39,983 seats, and no page or message calls them full or open.
16. The first poll after migration and baseline posts nothing to the channel.
17. The owner approved the 8a screenshots, and they are in `evidence/`.
18. Tests cover each bot message with a named professor, a TBA professor, a full section and a section
    without seats. 60 watches, half of them whole courses, fit in one message. Every callback is at most 64
    bytes. Every button press is answered once, also when the action fails.
19. A rate limit, a blocked bot and a rejected message from `sendRichMessage` take the same paths as
    today's digest tests.
20. Replaying every Fall 2026 report builds one post each, with at most 500 blocks (counting table
    rows and nested blocks), 32,768 characters, 16 levels, and only tags and entities Telegram
    lists. The same check covers the digests. Record how many posts are silent and how many leave
    courses out.
21. For a replayed report with a filled section among at least 10 courses, that section is named or
    counted in the heading and is in the first rows.
22. A failed channel post leaves the snapshot unreported and sends no digest. The retry sends one post.
23. No user-facing string contains "snapshot", "catalog", "payload" or "(es)". This includes
    `miniapp.py` errors and excludes the operator's `/test` text.
24. A course with one section type, and one with the same number left in every type, show seats without
    a type name in the course verdict, sections caption, Courses, Watching, page description and link
    preview, with seats left and when full. A course whose lecture or tutorial has the fewest seats
    still names it. Forecasts and the default graph tab don't change.

Visual check for slices 1, 2, 5 and 6: Overview, Courses and Course at 390 px and 1440 px, light
and dark. The panel stays inside the screen, the partly watched star is distinct from both other
states, and the graph's steps are visible without hiding the prior term.

## 8. Verification

- Closest focused test, then `make check`. `make test-browser` for slices 1, 2, 3, 5 and 6.
- Slice 7: run the migration on copies made with `cp -c`, never on the main checkout's files.
- Slices 8 and 9: `/test` with the owner's account, then `seatwatch rehearse`. Send nothing to the
  real channel. Sending to the test channel needs the owner's go-ahead.

## Comments

**16 Dec 2026, review by Gemini 4 Neon (medium), before the rich-message slices were added.** It
found 13 points. Checked against the code and fixed: sparkline data isn't in the browser; the
`settings.toml` change was risky and unneeded; replacing section watches wasn't atomic; blank
capacity is read as 0; more places treat 0/0 as full; course pages don't know other terms;
publishing needs a revision; one empty state claimed a check that didn't happen. Slice 4 moved after
the freeze. "Seats removed" as a lasting label was dropped, because no read model stores it.

**16 Dec 2026, second review by Gemini 4 Neon (medium), of slices 7 to 9.** It found 11 points.
Fixed: a table can't hold a collapsible block; services must stop before the migration; editing
between plain and rich messages needs a test; a callback could be 65 bytes; button presses could go
unanswered; HTML reports would escape cleanup; four columns were too wide. For split channel posts it
proposed storing which part was sent. The spec keeps each post to one message instead.

**19 Dec 2026, Slice 8a live Telegram check + owner approvals.** Sent all 4 rich-message samples,
both `<tg-time>` probes, and all 3 edit transitions to the owner's account. Findings: 3-column
compact tables fit iPhone without clipping; `<tg-time>` without `format` renders natively as a
tappable date/time; `rich -> rich`, `plain -> rich`, and `rich -> plain` edits all succeed in-place.
Owner approved the 8a layout and all user-facing strings across Slices 1–7 + 8a, and decided to
drop inline buttons under channel posts in Slice 9 (Decision #16).

**19 Dec 2026, Slices 8b and 9 completed locally.** Both implemented on Claude Opus 5.5 and
cross-family reviewed on Codex Astra medium (all findings fixed). Slice 9 AC 20 replay over all
1,419 Fall 2026 snapshots (1,418 pairs): 1,253 single-message posts, max 294 blocks / 29,600 chars /
depth 5, 0 limit/tag violations, 486 silent (39%), 3 left courses out. All 9 slices are complete
locally on `t3/implement-bugfixing-spec` (unpushed).
