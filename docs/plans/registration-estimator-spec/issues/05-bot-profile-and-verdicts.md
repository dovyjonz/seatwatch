# 05: Bot profile, verdict lines and Mini App profile API

Status: ready-for-agent
Blocked by: 03
Size: subtle
Touches: `src/seatwatch/subscriptions/store.py`, `models.py`, `interactions.py`, `formatting.py`, `miniapp.py`, `tests/` (bot tests with temporary DBs)
Milestone: E2

## Work

Spec §5 (ticket 05 part), §3.4. Load `.agents/skills/seatwatch-telegram` first.

- `bot_profile` table (§5) in the store's schema script, `user_version` 2. A
  `BotProfile` model. Store methods `get_profile`, `set_profile`, `clear_profile`.
- `/profile` flow with inline keyboards. Callback data stays within Telegram's 64-byte
  limit: use indexes into the `programs` list, not names. When the active semester has
  no forecast, `/profile` still stores year (and school and major, from the latest
  semester that has a forecast, if any) and says verdicts appear when a forecast
  is published.
- Verdict lines in the `/watch` confirmation and `/watches` (wording in §5), via a new
  formatter in `formatting.py`. The forecast JSON is read through `read.py`, cached per
  file mtime. Live state wins (§3.4): read the section's current state from the
  catalog the bot already uses.
- Mini App API: `GET`/`PUT /miniapp/profile`, plus `verdict`, `slot`, `fillsBy` and
  `reasons` (worded strings) on watches. Validate input: year 1–6, and school and major from `programs` or null.
- Don't change channel reports or digests' change text.

## Done when

- Spec criteria 9, 10 and 13 (bot half) pass, with `reasons` on Mini App watches (`uv run pytest tests -k "profile or miniapp or verdict"`).
- A store opened on a DB created by the current code (user_version 1) gains the table
  and keeps its rows (test).
- `make check-fast` green.

## Comments
