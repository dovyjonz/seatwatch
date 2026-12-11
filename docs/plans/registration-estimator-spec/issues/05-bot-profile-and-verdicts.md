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
  limit: use indexes into the `programs` list, not names. Read `programs` from the active
  semester's `data/priorities/<slug>/latest.json` (falling back to the forecast JSON, or the
  latest semester that has either), including an `Undeclared` option per school (stored as
  `major = "Undeclared"` with `school` set — `seatwatch.priorities.rules.matches_rule`
  already treats `major.casefold() == "undeclared"` as `undeclared=True`, matching redesign
  29's `seatwatch.profile` contract). When the active semester has no forecast, `/profile`
  still stores year, school, and major and says verdicts appear when a forecast is published.
- Verdict lines in the `/watch` confirmation and `/watches` (wording in §5), via a new
  formatter in `formatting.py`. Because Decision 22 omits `tiers` from the forecast JSON,
  load **both** `data/priorities/<slug>/latest.json` (via `seatwatch.priorities`, cached per
  file mtime) to resolve the user's round/slot **and** `data/forecasts/<slug>.json` (through
  `read.py`, cached per file mtime) for probabilities/verdicts/reasons. Live state wins
  (§3.4): read the section's current state from the catalog the bot already uses.
- Mini App API: `GET`/`PUT /miniapp/profile`, plus `verdict`, `slot`, `fillsBy` and
  `reasons` (worded strings) on watches. Validate input: year 1–6, and school and major from
  `programs` (including `"Undeclared"` for a valid school) or null. Include `undeclared`
  boolean in responses (derived from `major == "Undeclared"`) and accept either `undeclared: true`
  or `major: "Undeclared"` on `PUT` so redesign 29's `seatwatch.profile` syncs losslessly.
- Don't change channel reports or digests' change text.

## Done when

- Spec criteria 9, 10 and 13 (bot half) pass, with `reasons` on Mini App watches (`uv run pytest tests -k "profile or miniapp or verdict"`).
- A store opened on a DB created by the current code (user_version 1) gains the table
  and keeps its rows (test).
- `make check-fast` green.

## Comments

- 2026-12-10 (cross-spec review): Decision 22 removed `tiers` from the forecast JSON, so the bot must load `data/priorities/<slug>/latest.json` alongside `data/forecasts/<slug>.json` (both cached per mtime) to compute per-course rounds/slots. Also aligned `Undeclared` representation between `bot_profile`, `/miniapp/profile`, `seatwatch.priorities.rules`, and redesign 29's `seatwatch.profile`.
