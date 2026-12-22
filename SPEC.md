# Connect Telegram

Approved 23 Dec 2026. Build after the code freeze ends on 23 Jan. Delete this file once it ships.

## Goal

A student who connects Telegram on the website has one watchlist, shared by the site, the Mini
App and the bot. Today the site keeps its own list and `/import` copies it once, so they drift.

## Decisions

- Once connected, the bot's list is the only list. Without a connection the site works as now.
- If the site's and the bot's lists differ when connecting, the student chooses once: combine
  both (the default), keep Telegram's, or keep this browser's. Otherwise nothing is asked.
- Year, school, major and entry year are shared too. Telegram's profile wins if there is one.
- Sign-in uses Telegram's official login. PyJWT (approved) checks its tokens.
- `/import` is removed in the same release. python-telegram-bot stays.
- When the bot is down, connected students see their last loaded list, when it was loaded, and
  Try again. They can't change watches until it is back.

## Out of scope

Accounts without Telegram, choosing course by course, changes made while the bot is down, live
updates in an open page, and sharing "Can I register?" corrections, theme or filters.

## Done when

- A watch added on the site shows in the bot, and one stopped in the bot is gone when the site
  reloads. Several browsers can be connected; disconnecting one leaves the others connected.
- Cancelling, closing the tab or an error while connecting leaves both lists and the profile
  unchanged. Watches that no longer exist are skipped and named.
- Watches kept when a list is replaced still get alerts that were already waiting.
- Tests refuse a forged or expired login, a login started in another browser, a request from
  another site, and a disconnected session.
- With the bot blocked or hanging, every page still renders at once with the saved profile. A
  browser that never connected sends the bot nothing.
- Disconnecting clears Telegram's watches and profile from that browser. "Delete my data" in the
  bot ends every website session.
- Unblocking the bot turns alerts back on, and visiting the site while it is blocked does not.
- `make check` and `make test-browser` pass, and another provider has reviewed the diff.
- After release, the owner connects in Chrome, Firefox, Android Chrome, iPhone Safari and
  Telegram's in-app browser. iPhone Safari is checked again after 8 days, because it may drop
  the session or the site's saved data after 7.

The owner first registers the site and callback addresses in BotFather.
