# 32: Handbook tags on the site: filter and course chips

Status: resolved
Blocked by: 31 (2025 and 2026 tables), 29; 33 adds older years without code changes
Size: pattern
Touches: `src/seatwatch/website/static_manifest.py` (tags blob under unified manifest v3's reserved `tags` reference), `src/seatwatch/services/website_service.py`, `frontend/src/manifestData.mjs`, `model/coursesFilter.mjs`, `pages/courses.ts`, `pages/course.ts`, `components/tags.ts`, tests. Hot: `static_manifest.py`, `website_service.py`, `manifestData.mjs`, `browser-smoke.spec.mjs`.
Milestone: R3-C

## Work

1. **Publish**: at build time resolve 31's tables against the semester's courses into a
   `tags` blob: `{programs: {<handbookYear>|<program>: {tags: [label…], courses: {<code>: [tagIndex…]}}}, profileMap: …}`
   (the shape may differ; keep it under 200 KB raw for Spring 2027, checked by
   `make site-sizes`). It only exists for semesters with priorities (29), since tags need
   the profile's program.
2. **Courses page filter**: a `Counts as` `<select>` next to Level, listing the tags of
   *your* program and entry year (from the profile: major → program, year → handbook year),
   e.g. `Tech elective`, `NatSci elective`. An `Other program…` option opens the same
   dialog as the profile control to pick another program and entry year for browsing only.
   No profile → the select reads `Set your year and major` and opens the profile dialog.
   State in the URL as `tag=`.
3. **Course page**: under the title row, the course's tags for your program as the existing
   small tags (`Counts as: Tech elective · NatSci elective`); nothing when there is no
   profile or no tag.
4. The removed hard-coded elective filter is not restored (Decision 6 still holds for it).

## Done when

- pytest: the tags blob for a fixture with two handbook years, where one course is a Tech
  elective in 2026 but not in 2023, resolves differently for Y1 and Y4 profiles.
- Playwright: with profile Y1 / Computer Science, `Counts as: Tech elective` keeps only
  matching courses and survives reload via the URL; the course page shows the tag; with no
  profile the select opens the dialog.
- `make check`, `make test-browser`, `make site-generate && make site-sizes` with data.

## Comments

- 2026-12-10 (cross-spec review): replaced hardcoded `manifest v3` wording with `29's reserved tags reference` (since 29 takes v4 if estimator 03 lands first with v3).
- 2026-12-12: Fall and the following Spring and Summer share one academic year. Entry year is `academicYear - (studyYear - 1)`, with five for Y5+. The site uses the latest table at or before entry year. Pytest verified that one course is a Tech elective for Y1 (2026) and a Major req for Y4 (2023).
- 2026-12-12: Playwright discovers the Y1 Computer Science filter, URL reload, course chips, no-profile dialog, and browsing-only program switch test. The focused run hit `PermissionError: [Errno 1] Operation not permitted` binding the fixture server. Browser and visual verification are pending with the lead. Browsing uses published handbook years and keeps its selection in `tagProgram=`; `tag=` stores the label.
- 2026-12-12: `make check` passed with the sandbox-blocked webhook test and the local-data estimator reference module omitted (854 Python and 263 frontend tests passed). `make site-generate && make site-sizes` passed with the copied Spring 2027 data. The tags blob was 106,517 bytes raw (104.0 KB of 200 KB), published only where priorities are available.
- 2026-12-12: Retrieved Modern Web Guidance's dialog, forms, and toolbar guides. The existing dialog retains native focus and dismiss behaviors. The filter stays in the existing form with a labeled native select and normal Tab order, following the spec's compact control layout.
