---
name: seatwatch-telegram
description: Implement or review SeatWatch Telegram channel reports, private subscriptions, deep links, commands, notification matching, retries, and bot service operations.
---

# SeatWatch Telegram

Read the notification delivery section of `docs/architecture.md` and the Telegram
section of `docs/operations.md`.

## Product contract

- Channel reporting remains the authority for the reportable snapshot pair.
- Stage a personal batch before channel send; activate it only after channel
  success and the reporting-log write.
- `--no-telegram` and debug runs create no personal batch.
- Use only the latest stored snapshot for search/status. Never poll the registrar
  from the bot.
- The bot runs in webhook mode behind a Cloudflare Tunnel, served by its own small
  ASGI app (Starlette under uvicorn, `runtime.create_web_app`). Reject any webhook request
  without the `TELEGRAM_WEBHOOK_SECRET` header and fail startup without the secret
  and an `https` `TELEGRAM_WEBHOOK_URL`. Never open an inbound VM port or bind the
  listener publicly.
- Public `/preview/*` image routes in `subscriptions/previews.py` always run,
  including when the Mini App is disabled. Validate identity even on cache hits.
- The Mini App API (`subscriptions/miniapp.py`, `/miniapp/*`) lives in the bot, never
  in a Worker. Derive the user only from a connected browser's session or verified `initData` (HMAC with the bot token,
  24-hour `auth_date` limit); never accept a client-supplied user id. Writes reuse
  the store and catalog checks the chat commands use. CORS allows only the
  `website.base_url` origin. It is off when `website.miniapp_api_url` is empty.
- Browsing, search, and section picking belong to the Mini App. Keep the bot to exact
  codes, deep-link confirmation, listing and removing watches, settings
  and digests; do not rebuild multi-step flows in `interactions.py`.
- Channel post course codes carry one-tap deep links
  (`/start watch_<semester>_<course>`); keep the payload compact, resolve it
  against the latest snapshot, and keep the confirmation step.
- Keep interactions private and validate every payload. Answer each button press
  once, after its action, in a `finally` (no text if it failed or returned early);
  ignore Telegram's "query is too old" error. Callback data stays within 64 bytes:
  `d:`, `w:`, `u:`, `r:`, `y:` and `k:` plus a target. Unknown or old buttons show My watches with
  "That button expired."
- A deep link shows course facts; watching still needs a tap on Watch. Stopping a
  watch takes one tap and offers Watch again. Clearing all watches and deleting
  data still ask first, with a red (`style: danger`) button.
- Browsers connected on the site use the same routes with a session cookie
  (`subscriptions/site_connect.py`). A cookie request must carry the site's `Origin`.
  Only the chat reactivates a user who blocked the bot; site and Mini App visits don't.
  Watches added there are confirmed in the chat by `subscriptions/confirmations.py`.
- Rich messages for anything with rows: course facts, My watches and digests, built
  in `formatting.py`, and channel posts, built in `reporting/channel_post.py` from the
  comparison (one message, no buttons, silent unless a section opened, opened again
  or filled, or a course or section was added or removed); all are sent or edited through `reporting/telegram_rich.py`
  (`sendRichMessage` via `bot.do_api_request`, `skip_entity_detection`). It raises
  the normal Telegram errors, so retry code is shared. Escape registrar text. Short
  confirmations stay normal messages. Keep each message within 450 blocks and
  30,000 characters (`rich_size`); digests split between courses and keep a message
  index for half-sent deliveries. `render_personal_digest()` returns messages with
  their buttons; the dispatcher adds none.
- Priority list, forecast, professor and date posts are built in `reporting/update_posts.py` and sent
  by `services/channel_updates.py`, outside the report cycle, with a copy for each
  concerned watcher in the bot store's `personal_update` queue. Registrar emails are
  posted only as warnings of coming changes, never replies or untagged ones. Keep long text in
  paragraphs, which wrap, and only short cells in tables.
- Send a digest only for the kinds in `KIND_RANK` (`formatting.py`). Seat counts that only
  drift are not worth a message; the pinned list (`live_list.py`) shows them.
- Good news is always a new message. Only "too late" news edits an alert
  (`_rewrite_alerts` in `dispatcher.py`). "I'm registered" asks before it stops watching.
- Course watches supersede overlapping section watches in one digest. Professor
  changes on watched sections appear only next to another change.
- When `TELEGRAM_BOT_TEST_USER_ID` is set, show `/test` only to that operator and
  do not expose the configured ID. Never use it to restrict ordinary interactions
  or personal delivery.
- Treat IDs and tokens as sensitive. Do not log them.
- Honor `RetryAfter`, back off transient failures, deactivate on `Forbidden`, and
  stay under configured per-chat and global rates.

## Verification

Prefer real temporary SQLite plus fake Telegram boundaries. Cover the
report-to-batch and batch-to-digest seams; avoid exhaustive handler permutations.
Do not start, stop, install, or enable the production bot without explicit
authorization, including the tunnel unit.
