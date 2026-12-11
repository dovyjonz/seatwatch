# 32: Handbook tags on the site: filter and course chips

Status: ready-for-agent (builds on 31's tables as they are; the owner's sign-off of 31 must come before the cutover)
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
