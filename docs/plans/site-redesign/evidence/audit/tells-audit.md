# A5 reference audit — Ten tells

Reviewed the public web and Mini App mockup using the rendered Playwright frames. The demo controls behind `chrome=1` are the review harness. The Worker share cards have separate fixtures and are outside this HTML review. See the [local reference notes](../run/references-tells-motivated-move.md).

| # | Tell | Verdict | Evidence |
|---|---|---|---|
| 1 | Gradients everywhere | kept with reason | `.heat-swatch` is one grayscale gradient key for a quantitative scale. The surrounding chart, tabs and paper use flat colours. [Every slot](../run/shots-a2/PHYS%20162-during-web-1440-light-v222111-every-slot-selected.png) |
| 2 | Rainbow vomit | absent | `.status` uses colours for named seat outcomes. Personal timing is yellow, heat values are grayscale and the Mini App chrome uses its Telegram tokens. [Course](frames/phys-162-during-web-1440-light-demo.png), [Mini App](frames/overview-during-mini-390-dark-demo.png) |
| 3 | Pulsing badges | absent | `.course-counts .tag` labels actual requirements. Status changes appear as text and the three menu transitions run only on input. [Course](frames/phys-162-during-web-1440-light-demo.png), [motion review](review-animations.md) |
| 4 | Finger nail cards | absent | `.shead`, `.grid-table` and `.profile-body` use section rules, table rows and a functional popover boundary. [Overview](frames/overview-before-web-1440-light-demo.png), [profile edit](../run/shots-a2/overview-before-web-390-light-v222111-profile-dialog.png) |
| 5 | Emoji slop | absent | Watch stars, removal crosses, chevrons and the sparklines' endpoints are functional marks. No emoji prefixes on headings or actions. [Course](frames/phys-162-during-web-1440-light-demo.png), [Courses](frames/courses-during-web-390-light-worst.png) |
| 6 | Misaligned stuff | absent | Numeric sortable headers reserve the arrow on the left. The label and values share a right edge in the Sections by slot Seats and Slot gain columns, and the same rule applies to right-aligned sortable columns across tables. [Course](frames/phys-162-during-web-1440-light-demo.png) |
| 7 | Font selection | absent | IBM Plex Sans 400/600 with tabular figures joins the interface and data. `.course-code` is weighted text and there are no monospace eyebrows. [Course](frames/ant-140-before-web-768-dark-worst.png) |
| 8 | Redundant text due to chat context | absent | Source annotations stay in HTML comments. `.stamp` and forecast provenance tell students the age of the data. [Overview](frames/overview-before-web-1440-light-demo.png), [asset error](../run/shots-a2/overview-during-web-390-light-v222111-asset-error.png) |
| 9 | Glassmorphism | absent | `.profile-body` is opaque paper with one border. Other surfaces are flat. [Profile edit](../run/shots-a2/overview-before-web-390-light-v222111-profile-dialog.png), [Mini App](frames/overview-during-mini-390-dark-demo.png) |
| 10 | Generic taglines and unnecessary hype | absent | The Course verdict supplies a seat answer, Overview leads with the phase task and the 404 offers a concrete recovery. [Course](frames/ant-140-before-web-768-dark-worst.png), [Overview](frames/overview-after-web-1440-light-demo.png), [404](../run/shots-a2/not-found-before-web-390-light-v222111-404.png) |

## Open items
