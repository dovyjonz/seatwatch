import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';
import { framesFor, inspectFrame, sitePages } from '../scripts/design-audit.mjs';

// The fixture terms have fixed dates, so the page state must not follow today's date.
const now = '2026-12-21T12:00:00+05:00';
const directory = resolve(process.env.SEATWATCH_SITE_DIR || 'public');

// One test would check every frame in turn; parts run at the same time.
const parts = 8;
// Traces of this many pages take longer than the checks, and the findings say what is wrong.
test.use({ trace: 'off' });

for (let part = 1; part <= parts; part += 1) {
    test(`generated pages follow the design rules, part ${part} of ${parts}`, async ({ browser, baseURL }, testInfo) => {
        test.setTimeout(180_000);
        const pages = await sitePages(directory);
        for (const screen of ['overview', 'courses', 'updates', 'course', '404', 'mini-app']) {
            expect(pages.some(([page]) => page === screen), `Missing ${screen} route`).toBe(true);
        }

        const findings = [];
        for (const frame of framesFor(baseURL, 'site', pages).filter((_, index) => index % parts === part - 1)) {
            const result = await inspectFrame(browser, frame, { now });
            findings.push(...result.findings);
        }

        await testInfo.attach('design-audit', { body: JSON.stringify(findings, null, 2), contentType: 'application/json' });
        expect(findings.slice(0, 20), `${findings.length} design findings. See the audit attachment for all findings.`).toEqual([]);
    });
}
