# Round D2 animation review

| Before | After | Why |
| --- | --- | --- |
| The disclosure chevron used built-in ease-out for pointer and keyboard actions. | The existing 120 ms rotation uses the shared ease-out for pointer activation. Keyboard activation still changes the icon immediately. | The icon communicates disclosure state without delaying access to the contents. |
| Profile, Theme and Import in Telegram appeared and disappeared immediately. | The panels move 4 px from the trigger and scale from 0.97 as they fade in. They take the same path on exit and become inert immediately. | The anchored movement shows where the panel belongs. An immediate interaction-state change keeps the trigger usable while the panel settles. |

## Verdict

| Vocabulary name | Trigger | Property | Duration | Curve | Interruptible | Reduced motion | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Rotate | Disclosure chevron on pointer activation | Transform | 120 ms | cubic-bezier(0.23, 1, 0.32, 1) | Yes. The CSS transition retargets from its current rotation. | Immediate state change, 0 s, no running transitions. | Approve |
| Origin-aware animation with fade | Profile menu | Transform, opacity | 160 ms in, 120 ms out | Shared ease-out | Yes. The mounted panel retargets both properties. Escape closes immediately and restores focus. | Immediate native disclosure, 0 s, no running transitions. | Approve |
| Origin-aware animation with fade | Theme menu | Transform, opacity | 160 ms in, 120 ms out | Shared ease-out | Yes. The mounted panel retargets both properties. Escape closes immediately and restores focus. | Immediate native disclosure, 0 s, no running transitions. | Approve |
| Origin-aware animation with fade | Import in Telegram | Transform, opacity | 160 ms in, 120 ms out | Shared ease-out | Yes. The mounted panel retargets both properties and becomes inert when closed. | Immediate native disclosure, 0 s, no running transitions. | Approve |

The implementation is in [mockup.html](../mockup.html#L264). The interruption case in [a2shot.mjs](../run/a2shot.mjs#L751) checks both directions at 1440 px. All three menu panels were also interrupted at 390 and 1440 px in Chromium. Forced colours use immediate native visibility and the existing chevron endpoint. The static audit and reduced-motion interactions reported zero findings. A physical phone was outside this browser-only pass.

**Approve.** The settled Graph data, Theme, Profile and Import in Telegram screenshots matched the starting mockup pixel for pixel in the sampled desktop and phone states. Ledger row 14 remains Phase B. The existing production header-only transition is already in place, and the mockup keeps its synchronous screen navigation.
