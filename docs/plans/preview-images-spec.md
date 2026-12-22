# Link preview images from the bot server: spec

Status: in review. Both slices implemented locally. Production cutover and live checks pending.
Source: owner, 15 Dec 2026: link previews fail for course links; chose "render on the server
only when a link is shared" over a paid Cloudflare plan, rendering at publish time, or a
simpler card.
Checked: code at `51856186`; the live site and Worker logs on 15 Dec; a resvg prototype on the
owner's Mac. Not checked: render time and memory on the OVH VPS.

## 1. Goal and current state

A shared course or semester link always gets its preview image, including when several are
shared at once, at no extra cost.

Today the page tags are right but the image often fails. The site Worker draws each card with
Cloudflare's browser renderer, which on the free plan allows
[one request every 10 seconds](https://developers.cloudflare.com/browser-run/limits/). On
15 Dec, uncached images requested close together returned 502 (`preview render rejected`,
status 429). The Worker's cache covers one data centre, so a chat app's crawler usually
triggers a fresh render. Telegram then keeps a preview with no image.

After this spec the bot's web app draws the card on first request and keeps the file:

```text
crawler -> Cloudflare cache -> Tunnel -> bot: GET /preview/course/<semester>/<course>/<hash>.png
                                              data/previews/course/<hash>.png   exists: send it
                                              data/previews/course/<hash>.json  exists: draw, save, send
                                              neither: 404
```

The site Worker keeps no code. It only serves static files.

## 2. Slices

### Slice 1: Draw the card in Python

New module `src/seatwatch/website/card.py` with one entry point,
`render_card(state: dict) -> bytes`. It builds an SVG from a preview state and returns a
1200×630 PNG from `resvg-py`.

- **Same card.** Port `workers/site/src/card.ts` and `previewChart.ts`: every text branch,
  color, size and position, for course and semester cards. Section activity comes from
  `buildSectionActivityTimeline` in `frontend/src/historicalComparison.mjs`, which Python has no
  equivalent of. The frontend still uses that file; port it, don't move it.
- **Fonts.** resvg cannot read WOFF2 (the prototype drew no text). Convert the two files the
  Worker uses (`ibm-plex-sans-latin-400-normal`, `-600-normal`) to TTF once with fonttools, and
  commit them with their OFL license in `src/seatwatch/website/fonts/` (57 KB each). Load only
  those, with `skip_system_fonts=True`. All digits are already the same width.
- **Text fitting.** SVG does not wrap text. Measure with Pillow's `ImageFont.getlength`, which
  read about 1% wider than resvg drew in one sample. The title wraps to two lines (one when the
  type table has more than two rows) and ends in `…` when cut, as now. Escape all text for XML.
- **Dependencies.** Add `resvg-py`, and `pillow` as a direct dependency (pdfplumber already
  installs it).
- **Reference data first.** Before slice 2 deletes the TypeScript, save 12 real states and what
  the current code makes of them: the chart points as JSON, and the card as a PNG from local
  Chromium. Cover: registration not opened, open, few left, full, required type full,
  archived, removed, no seats listed, one section, many types, longest title (94 characters),
  and a semester card. If no real state shows a case, edit one. Keep states and chart points in
  `tests/fixtures/preview_cards/`; keep the PNGs untracked in `output/`.

### Slice 2: Serve from the bot, remove the Worker code

**Serving** (`subscriptions/runtime.py`, or a small module beside `miniapp.py`):

- `GET` and `HEAD` on `/preview/semester/<semester>/<hash>.png` and
  `/preview/course/<semester>/<course>/<hash>.png`, registered whether or not the Mini App is
  on. Keep the patterns in `workers/site/src/model.ts`. Check the hash against its pattern
  before building any file path.
- The state's kind, semester, course and hash must match the address; otherwise 404. Check this
  for saved PNGs too, so a hash answers at one address only.
- Draw in a worker thread, one card at a time, and look for the file again after waiting.
  resvg holds Python's lock while drawing (43 ms on the Mac), so one at a time also
  limits how long the webhook can wait. Save with a temporary file and `os.replace`.
- 200: `image/png`, `Cache-Control: public, max-age=31536000, immutable`. 404 and 500:
  `no-store`, because Cloudflare otherwise
  [caches a 404 for 3 minutes](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/).
  Log a failed draw with the address and the error; nothing else in the bot may fail with it.

**Publishing:**

- New setting `website.preview_base_url = "https://bot.seatwatch.fyi/preview"`, validated like
  `miniapp_api_url` but required. `og:image` uses it for course and semester pages.
  `/previews/root.png` stays a static file.
- Preview states move from `frontend/public/data/previews/` to `data/previews/`. The site never
  reads them, so this also takes about 1,850 files out of every deploy. Remove
  `data-preview-state-url`, the `/data/previews/*` rule in `_headers`, and the public folder.
- Removed courses are rebuilt from their last state, so `_published_course_state` must find it
  in the new place through `data-preview-hash`.
- Generation into an isolated output folder (tests, `make test-browser`) must not touch
  `data/previews/`.
- **Keep old states for 7 days.** Generation finishes before the upload does, and for that time
  the live pages still name the old hashes. Pruning sets the modified time of every state a page
  uses to now, then deletes states (and their PNGs) that no page uses and that are more than
  7 days old. Today they are deleted at once.
- Set `PREVIEW_SCHEMA_VERSION` to 2. It is part of the hash, so live links get a new `?v=` and
  chat apps fetch them again instead of showing the broken preview they saved. From now on,
  raise it whenever the card's look changes. Drawing does not check the version.
- Delete the 480 KB state budget and its reduction code in `website/preview.py`, with its tests.
  It existed only for the Worker's read limit.

**Removing the Worker code:**

- Delete everything in `workers/site/` except `wrangler.jsonc` and a short README. In
  `wrangler.jsonc` remove `main`, `rules`, `compatibility_flags`, `browser`, `run_worker_first`,
  the assets `binding` and `observability`.
- `make worker-check` becomes a `wrangler deploy --dry-run` with the frontend's wrangler. Update
  `make bootstrap`, `ci.yml` and `dependabot.yml`. A dry run of such a config passes with
  wrangler 4.157.0.
- Update `AGENTS.md`, `README.md`, `docs/operations.md` (Routes and caching, Site Worker, Free
  tiers), `docs/architecture.md` (layout, page table, "No dynamic web backend"), and the
  dashboard and Telegram skills.

**Deploy** (each step needs the owner's go-ahead; done by Fri 18 Dec, or after the freeze ends
on 23 Jan):

1. Pause scheduled publication. Move `frontend/public/data/previews/` to `data/previews/`
   as the `seatwatch` user. Verify the states before proceeding, including removed courses.
2. Sync the code and install dependencies.
3. Restart the bot. The image address must work before any page points to it.
4. `seatwatch deploy --force`, then `seatwatch deploy --upload-only`.
5. Resume scheduled publication and run criteria 8–10. Then send `https://seatwatch.fyi/` and one broken course link to
   @WebpageBot.

Rollback: `wrangler rollback` restores the old pages, states and Worker together. Then sync the
previous revision and restore the public states before the next scheduled publish.

## 3. Decisions

| # | Question | Choice |
|---|---|---|
| 1 | Where are images drawn? | On the bot server, on first request. **Owner, 15 Dec.** Cost follows shares, not how many courses change |
| 2 | What draws them? | `resvg-py` 0.5.0: no browser, wheels for Linux x86-64. Prototype: 43 ms per card, about 1 MB more memory. **Owner, 15 Dec** |
| 3 | Does the card change? | No. *Assumed*: the owner approved it on 15 Dec |
| 4 | Keep the old `seatwatch.fyi/preview/*` addresses? | No, they become 404. *Assumed*: chat apps keep their own copies, and the repo rule is no compatibility layers |
| 5 | Keep publishing the state files? | No. *Assumed*: nothing on the site reads them |
| 6 | How long do unused states stay? | 7 days. *Assumed*: covers slow or failed uploads and late crawlers |
| 7 | Limit requests? | No. *Assumed*: only existing hashes are drawn, once each, so the worst case is about 1,850 draws and 90 MB |

## 4. Out of scope

- Refreshing previews in messages already sent. Telegram gives bots no way to do it.
- A content hash in the `root.png` address; after a redesign, send the site address to
  @WebpageBot.
- Drawing cards ahead of time, and any change to what the card shows.

## 5. Acceptance criteria

1. For all 12 saved states, Python's chart points equal the saved ones (within 0.01).
2. For all 12, the new card beside the saved PNG shows the same words, numbers, colors and line
   shapes, with nothing cut off or overlapping, and main elements within 4 px. The owner sees the
   12 pairs before merge.
3. Drawing every state in a generated site raises no error, and every PNG is 1200×630.
4. Route tests: first request draws and saves; the second sends the file without drawing; 20
   simultaneous requests for one image draw once; `HEAD` works; a bad pattern, unknown hash or
   another course's address gives 404 with `no-store`; a failed draw gives 500 with `no-store`,
   saves nothing, and the next request tries again.
5. Publishing tests: `og:image` uses `preview_base_url`; the output has no `data/previews`; a
   replaced state stays for 7 days and is then deleted with its PNG; a removed course keeps its
   page; an isolated run leaves `data/previews/` alone.
6. `rg -n "BROWSER|run_worker_first|data-preview-state-url|PREVIEW_STATE_BUDGET" src workers frontend/src docs AGENTS.md -g '!docs/plans'`
   finds nothing.
7. `make check`, `make worker-check` and `make test-browser` pass.
8. After the deploy: 20 live course images not requested before, fetched at the same time, all
   return 200 and `image/png`, each within 5 seconds.
9. Requesting one of them again returns `cf-cache-status: HIT`.
10. After criterion 8, `seatwatch-bot` is below its `MemoryHigh` with no restarts, and the bot
    still answers. A course link sent in Telegram shows its image.

## 6. Verification

Slice 1: `uv run pytest tests/test_website_card.py` (new), then `make check-fast`.
Slice 2: criteria 4–7 locally. To see it work, start the route with the local `data/previews/` and
open an image in a browser. Criteria 8–10 need the deploy.
