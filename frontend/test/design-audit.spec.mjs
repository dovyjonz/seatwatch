import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';
import { framesFor, inspectFrame, migratedScope, sitePages } from '../scripts/design-audit.mjs';

const directory = resolve(process.env.SEATWATCH_SITE_DIR || 'public');

test('generated pages follow the design rules in migrated regions', async ({ browser, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    const pages = await sitePages(directory);
    for (const screen of ['overview', 'courses', 'course', '404', 'mini-app']) {
        expect(pages.some(([page]) => page === screen), `Missing ${screen} route`).toBe(true);
    }

    const findings = [];
    for (const frame of framesFor(baseURL, 'site', pages)) {
        const result = await inspectFrame(browser, frame, { scope: migratedScope(frame.screen) });
        findings.push(...result.findings);
    }

    await testInfo.attach('design-audit', { body: JSON.stringify(findings, null, 2), contentType: 'application/json' });
    expect(findings.slice(0, 20), `${findings.length} design findings. See the audit attachment for all findings.`).toEqual([]);
});
