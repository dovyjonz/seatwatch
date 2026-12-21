# Spring 2027 forecast

Status: on the OVH VPS since 21 Dec 2026. Rebuilt for the 22 Dec registration from the
19 Dec schedule and 21 Dec priority list.

| | |
| --- | --- |
| Built | 2026-12-21 14:13 Astana, Lean v8, code at `280c150a` |
| `data/forecasts/spring-2027.json` | `b3a1d9fdf1ad445d545489f644f842ba46778b6bf685195d175d96b1214e27ef` (217,173 bytes) |
| `data/forecasts/spring-2027.diagnostics.csv` | `af712cd9ad8ab68c71483e3a8e6ce3e8564ca99e69db00f6555e57e5896b4542` |
| Schedule | registrar, 2026-12-19 18:03, 420 courses / 854 active sections (891 catalog, 8 snapshots, unchanged through 2026-12-21 12:53) |
| Priority PDF | fresh download 2026-12-21 13:51, 437 courses, `9a1dfc4afde0ad8022ee4ff83d94ac3a437ea8315e9afa9267399b2a2ca83898` |
| Priority JSON | `data/priorities/spring-2027/latest.json`, fetched 2026-12-21 13:51:22, `fefc510624fc86bd1992fc26f6cc19ea7b32e0b2c10b7d1c0efd9762d3780098` |

Checks: 420 course digests match the fresh priority list; every section has a history or
new reason; no popular reason has `p_n < 2`; no section's probability falls between
slots; the JSON is 217,173 bytes (< 250 KB). KAZ 313 2S is 0.05 at P1 Y1; KAZ 350 1S is
`[0.73, 0.75, 0.75, 0.77, 0.78, 0.95, 0.96, 0.96]`.

KAZ 201 2L is `[0.08, 0.11, 0.16, 0.21, 0.26, 0.79, 0.79, 0.82]`. The fresh priority
list adds 3rd-year GSB/SSH to tier 2 (also KAZ 202), so 439 newly eligible 3rd-year
students register in P2 Y3 (439 pool_step before P2 Y2); the P2 Y3 to P2 Y2 step is no
longer empty. The legacy six-empty-step check therefore fails on its old premise. All
actually empty steps still pass damping: the maximum step is 0.053 and the P1 Y3 to P2 Y3
climb is 0.185.

Against the 15 Dec build (`ee6e40e4…`, 419 courses / 852 sections, 15 Dec priority list):
40 of 849 common sections moved by 0.1 or more at some slot, 27 by 0.2 or more; 5
sections were added and 3 removed. The largest moves follow the 73-course priority-list
diff: 67 common courses changed (64 in tiers or permission), 4 were added and 2 removed.
The largest are PHIL 370, PHIL 213, TUR 280/LING 280, MATH 499 and KAZ 201.
