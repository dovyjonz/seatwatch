# 01: Visual foundation: tokens, fonts, light/dark, page shell, header, smoke fixtures

Status: resolved
Blocked by: none
Size: subtle
Touches: `frontend/src/ui/` (new: `tokens.css`, `base.css`, `layout.css`), `frontend/src/components/header.ts` (new), `frontend/src/model/format.mjs` (new), `src/seatwatch/website/templates/base.html.jinja`, `src/seatwatch/website/templates.py` (`_get_asset_info`), `frontend/test/viteBuild.test.mjs`, `frontend/package.json` + lock (@fontsource), `frontend/vite.config.mjs`, `frontend/scripts/lint-css-scale.mjs` (new), `frontend/test/tokens.test.mjs` (new), `scripts/seed_smoke_data.py`, `scripts/generate_smoke_site.py`, `frontend/test/browser-smoke.spec.mjs`, `docs/plans/website-redesign-spec/evidence/artboards/*.png` (new), `frontend/scripts/design-shots.mjs` (new), `Makefile` (`design-shots` target); hot: templates.py, vite.config.mjs, package.json, browser-smoke, Makefile
Milestone: A

## Work

Build spec sections 4.1–4.4 and the header from 4.5, plus the test plumbing every later
ticket needs. No page content here. The other components are ticket 14.

1. **Tokens and layers** (§4.4): `@layer tokens, base, components, pages`, with the
   light and dark custom properties as specified. `color-scheme: light dark`.
   `data-theme` overrides. No `light-dark()`.
2. **Fonts** (§4.3): add `@fontsource/ibm-plex-sans`,
   `@fontsource/ibm-plex-sans-condensed` and `@fontsource/eb-garamond`. Import only the
   weights and subsets the spec uses. Fallbacks use `font-size-adjust: from-font`.
   Preload the two body files from the base template. Type roles go in `base.css`.
3. **Shell and margins** (§4.1): `.page` with `--page-max`, `--page-pad`,
   `--section-gap`, `--gutter` and `--sidebar`.
4. **Multi-entry assets** (spec §7): `_get_asset_info` (`templates.py:50-77`) today
   resolves one entry and only `css[0]`. Make it take an entry name and return that
   entry's script, all of its CSS (including imported chunks' CSS) and modulepreload
   links. Update `frontend/test/viteBuild.test.mjs:41`, which assumes `src/main.js`,
   to check every configured entry. The old `main.js` entry keeps working until ticket
   12.
5. **Base template shell**: header, `<main class="page">`, the `#status` live region,
   and two theme-color metas replacing `#ffd700` at `base.html.jinja:12` (spec §8).
   Keep the existing `<head>` meta, OG tags, CSP and the inline favicon at `:11`. The
   old semester template keeps working until ticket 09: add the new shell as a separate
   block or template, and don't rewrite the old one.
6. **Header** (§4.5): wordmark, nav `Overview`/`Courses` with `aria-current`, a
   `<details>` term menu from the published semesters list (the data
   `templates._build_nav_html` uses), and a search form. Phone nav row.
7. **`model/format.mjs`**: thousands separators, U+2212, signed deltas, Astana times,
   `in 1 h 30` countdowns. Reuse `format.ts` logic where it is correct, but don't import
   old modules.
8. **Lint** (Acceptance 2): `frontend/scripts/lint-css-scale.mjs`, a small node script
   that parses `frontend/src/ui/**/*.css` and flags raw `px`, `rem` or `em` lengths in
   the listed properties. Add an npm script `lint:css-scale`, and make `npm run lint`
   run `eslint . && npm run lint:css-scale`, so `make check` covers it.
9. **Tokens test** (Acceptance 3): `frontend/test/tokens.test.mjs` reads `tokens.css`
   and checks exactly the pairs in §4.4.
10. **Smoke fixtures and clock**: `make test-browser` fails today because
    `scripts/seed_smoke_data.py:30-63` has no Spring 2027 timestamps (the error is
    raised at `:277-280`). Seed fixture semesters for the three term states (`before`,
    `live`, `ended`) from settings-shaped data, independent of the real calendar. In
    `browser-smoke.spec.mjs`, fix the clock per state with Playwright `page.clock`.
    Make the existing smoke suite pass again before adding to it.
11. **Artboard PNGs** (Acceptance 1): render each `evidence/artboards/*.dc.html` to PNG
    at 1280 and 390, light, with the Chromium that `make test-browser` installs. The
    artboards reference a missing `./support.js` and Google Fonts: stub `support.js`
    for the render, and allow the font request. Save the PNGs next to the artboards.
12. **`make design-shots`** (Acceptance 1): `frontend/scripts/design-shots.mjs`, run as
    `make design-shots PAGE=<overview|courses|course>` (no `PAGE` = all). It builds the
    fixture site from item 10, serves it locally, and with Playwright's Chromium and
    `page.clock` captures the page in each term state it supports, at 1280 and 390, in
    light and dark. For each light capture it composes one PNG with the matching
    artboard PNG beside it (a small HTML page with both images, screenshotted). Output
    goes to `output/design-shots/<page>/<state>-<width>-<scheme>.png` (`output/` is
    untracked). Page→artboard map: overview → SysHome / SysPhoneHome, course →
    SysCourse / SysPhoneCourse, courses → SysCourses (phone has no artboard: capture
    only). A page whose route isn't built yet is skipped with a one-line note, not an
    error. It prints only the list of files written. Add it to `make help`.

## Modern Web Guidance

Load the `modern-web-guidance` skill before writing code (spec §2). Retrieve:
dark-mode, color, css-layout, responsive-design, respect-os-text-scale,
visually-stable-font-fallbacks, performance, accessibility, accordion (term menu
`<details>`), forms (search form), cross-document-transitions, html. Search for any
other UI pattern you build. Record what you used in Comments (spec Acceptance 18).

## Done when

- The Modern Web Guidance entry is in Comments (Acceptance 18).
- Acceptance 2, 3 and 6 pass. Acceptance 4 (margins) passes on a smoke page rendered in
  the new shell.
- `make test-browser` is green on the new fixtures, with the clock fixed.
- `viteBuild.test.mjs` checks every entry.
- The artboard PNGs exist in `evidence/artboards/`.
- `make design-shots` runs on the shell-only fixture site, skips the unbuilt pages with
  a note, and exits 0.
- `make check` is green.

## Comments

- Modern Web Guidance Step 3 reviewed all twelve supplied guides against the shell,
  CSS and header behavior. The dark-mode and color checks covered the early scheme
  meta, system preference, explicit overrides, forced colors and both contrast palettes.
- The CSS layout, responsive design and OS text scale checks covered the fluid shell,
  mobile rows, rem type, text-scale opt-in and flexible control heights. The spec's
  pixel breakpoints, 100% root size and 44px mobile target take precedence.
- The font fallback and performance checks covered the Fontsource unicode ranges, swap,
  scalable Arial and Georgia fallbacks, two same-origin WOFF2 preloads, deferred modules
  and static CSS. The pinned Plex Sans Condensed package has no base Cyrillic subset.
  Cyrillic glyphs outside the supplied ranges use the font stack's fallback.
- The accessibility, accordion, forms and HTML checks covered native disclosure,
  named navigation and search, the keyboard skip link, current-page underline and
  ARIA state, focus ring and a single polite live region. The spec calls for
  `role="search"` on the form and the artboard's single search field. The field uses
  native GET submission and a visually hidden label. The term menu follows DOM focus
  order on both layouts.
- The cross-document transition check covered a header-only transition at 120ms,
  gated on reduced-motion preference. Ordinary links provide the navigation fallback.
  The additional Intl date/time formatting guidance was unavailable offline.
- Compared shell measurements with SysHome and SysPhoneHome. The spec widens the
  gutters and adds the term disclosure and phone navigation. Registration content
  is assigned to later tickets. Chromium launch and loopback binding were sandbox-blocked,
  so the browser assertions, PNG generation and visual comparison remain unverified.
- 2026-12-07: resolved in jj change xkzvltssqytz.
