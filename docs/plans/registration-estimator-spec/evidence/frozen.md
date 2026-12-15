# Spring 2027 forecast

Status: on the OVH VPS since 15 Dec 2026. Rebuild by Mon 21 Dec: the registrar changed the
priority list after this build.

| | |
| --- | --- |
| Built | 2026-12-15 14:13 Astana, Lean v8, code at `ef64a3e8` (includes "Explicit Y5 wins") |
| `data/forecasts/spring-2027.json` | `ee6e40e4afd279a1f43a4c8c884799179d15913f3b7768d9ccbbc7614c7ee485` (216,705 bytes) |
| `data/forecasts/spring-2027.diagnostics.csv` | `8331f84f7488afb8ba3232f01ab5f964702f8102f5c8d9f1dfc13014a8973b50` |
| Schedule | registrar, 2026-12-15 13:49, 419 courses |
| Priority PDF | `a71350f35b7a683e65900dec51bbe9c448e95a8e0abb692ca58a70dc06471a15`, same text as 11 Dec |

Sanity checks pass: KAZ 313 2S is 0.05 at P1 Y1; KAZ 201 2L climbs 0.288 over its six
empty steps; no section's probability falls between slots; the JSON is under 250 KB.

Against the 11 Dec build (`53435dfa…`, 30 Nov schedule, 9 Dec priority list): 25 of 837
common sections moved by 0.1 or more at some slot, 9 by 0.2 or more. The largest follow
capacity changes: ELCE 486 (30 to 60 seats), CEE 350 (10 to 55).

Check the schedule and priority list again on Mon 21 Dec before the go/no-go, and rebuild
if either changed.
