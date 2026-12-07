import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const { clocks, semester } = JSON.parse(
    readFileSync(new URL('../../output/generated-site-smoke/states.json', import.meta.url), 'utf8'),
);

const overviewRoute = `/semesters/${semester}/`;

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(clocks.live));
});

test('clean live course route opens the existing modal on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const response = await page.goto('/courses/fall-2026/ant-101/');
    expect(response?.ok()).toBe(true);
    await expect(page).toHaveURL(/\/courses\/fall-2026\/ant-101\/\?v=[A-Za-z0-9_-]{8}$/);
    await expect(page.locator('#modalOverlay')).toHaveClass(/active/);
    await expect(page.locator('#modalCourseCode')).toHaveText('ANT 101');
    await expect(page.locator('#courseAvailability')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Nazarbayev University');
});

test('explicit Share copies the same current state identity as the visible live URL', async ({ browser }) => {
    const context = await browser.newContext({
        permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(clocks.live));
    const response = await page.goto('/courses/fall-2026/ant-101/');
    expect(response?.ok()).toBe(true);
    await expect(page).toHaveURL(/\/courses\/fall-2026\/ant-101\/\?v=[A-Za-z0-9_-]{8}$/);
    const visibleUrl = page.url();

    await page.locator('#modalShareLink').click();

    await expect(page.locator('#toastContainer')).toContainText('Share link copied');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(visibleUrl);
    await context.close();
});

test('archived clean course route stays unversioned and opens its final modal', async ({ page }) => {
    const response = await page.goto('/courses/summer-2026/ant-110/');
    expect(response?.ok()).toBe(true);
    await expect(page).toHaveURL(/\/courses\/summer-2026\/ant-110\/$/);
    await expect(page.locator('#modalOverlay')).toHaveClass(/active/);
    await expect(page.locator('#modalCourseCode')).toHaveText('ANT 110');
});

test('required-type-full course shows an explained chart interval', async ({ page }) => {
    const response = await page.goto('/courses/summer-2026/chme-403/');
    expect(response?.ok()).toBe(true);
    await expect(page.locator('#modalOverlay')).toHaveClass(/active/);
    await expect(page.locator('#courseState')).toBeHidden();
    await expect(page.locator('#enrollment-chart')).toHaveAttribute(
        'data-registration-unavailable-intervals',
        /^[1-9]\d*$/,
    );
    await expect(page.locator('#chartSummary')).toContainText(
        /registration-unavailable interval/,
    );
    await expect(page.locator('#registrationUnavailableGuide')).toBeVisible();
    await expect(page.locator('#registrationUnavailableGuide')).toHaveText(
        'Required sections full',
    );
});

const MINIAPP_API = 'https://bot.smoke.test/miniapp';

async function stubMiniApp(page, calls) {
    const watches = [];
    await page.route('https://telegram.org/js/telegram-web-app.js', route => route.fulfill({
        contentType: 'text/javascript',
        body: 'window.Telegram = { WebApp: { initData: "user=%7B%22id%22%3A1%7D&hash=x", '
            + 'ready() { window.tgReady = true; }, expand() { window.tgExpanded = true; } } };',
    }));
    await page.route(`${MINIAPP_API}/**`, async route => {
        const request = route.request();
        const cors = {
            'access-control-allow-origin': 'http://127.0.0.1:4173',
            'access-control-allow-headers': 'authorization, content-type',
            'access-control-allow-methods': 'GET, POST, DELETE',
        };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        calls.push({ method: request.method(), authorization: request.headers().authorization });
        if (request.method() === 'POST') {
            watches.push({ id: 'w1', ...request.postDataJSON(), section: request.postDataJSON().section || '' });
        } else if (request.method() === 'DELETE') {
            watches.length = 0;
        }
        return route.fulfill({
            headers: cors,
            json: { semester: 'Fall 2026', watches },
        });
    });
}

test('Telegram launch shows Watch controls that call the bot API', async ({ page }) => {
    const calls = [];
    await stubMiniApp(page, calls);
    await page.goto('/courses/fall-2026/ant-101/#tgWebAppData=user%3D1&tgWebAppVersion=8.0');

    const watch = page.getByRole('button', { name: 'Watch course' });
    await expect(watch).toBeVisible();
    expect(await page.evaluate(() => [window.tgReady, window.tgExpanded])).toEqual([true, true]);
    await watch.click();
    await expect(page.getByRole('button', { name: 'Unwatch course' })).toBeVisible();

    await page.locator('.section-item').first().click();
    await expect(page.getByRole('button', { name: /^Watch section / })).toBeDisabled();
    await page.getByRole('button', { name: 'Unwatch course' }).click();
    await expect(page.getByRole('button', { name: /^Watch section / })).toBeEnabled();

    expect(calls.map(call => call.method)).toEqual(['GET', 'POST', 'DELETE']);
    expect(calls.every(call => call.authorization?.startsWith('tma user='))).toBe(true);
});

test('ordinary visitors never load Telegram or see Watch controls', async ({ page }) => {
    const telegramRequests = [];
    page.on('request', request => {
        const { hostname } = new URL(request.url());
        if (hostname === 'telegram.org' || hostname.endsWith('.telegram.org')) {
            telegramRequests.push(request.url());
        }
    });
    await page.goto('/courses/fall-2026/ant-101/');

    await expect(page.locator('#modalOverlay')).toHaveClass(/active/);
    await expect(page.locator('#watchBar')).toBeHidden();
    expect(telegramRequests).toEqual([]);
});

for (const [state, time] of Object.entries(clocks)) {
    test(`Overview renders at the fixture's ${state} clock`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.clock.setFixedTime(new Date(time));
        const offOriginRequests = [];
        const errors = [];
        page.on('request', request => {
            if (new URL(request.url()).origin !== 'http://127.0.0.1:4173') {
                offOriginRequests.push(request.url());
            }
        });
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => {
            if (message.type() === 'error') errors.push(message.text());
        });
        const response = await page.goto(overviewRoute);
        expect(response?.ok()).toBe(true);
        await page.evaluate(() => document.fonts.ready);
        await expect(page.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
        await expect(page.locator('#status')).toHaveAttribute('aria-live', 'polite');
        await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(2);
        await expect(page.locator('h1')).toHaveText('Fall 2026 registration');
        await expect(page.locator('main .h2 h2')).toHaveText(['So far', 'Seats taken by slot']);
        await expect(page.locator('.overview-graph .lab')).toHaveText('All courses');
        await expect(page.locator('.slot-strip')).toHaveAttribute('data-term-state', state);
        await expect(page.locator('#overview-kpis dt')).toHaveText(['Seats left', 'Sections full']);
        await expect(page.locator('#overview-kpis .display')).toHaveText(['208', '1 of 27']);
        await expect(page.locator('.slot')).toHaveCount(9);

        const graph = page.getByRole('img', { name: /^All courses:/ });
        await expect(graph.locator('.graph-capacity')).toHaveAttribute('d', /^M.+H/);
        const strip = await page.locator('.slot-band').boundingBox();
        const top = await page.locator('.overview-top').boundingBox();
        expect(top.y - strip.y - strip.height).toBeCloseTo(32, 0);
        if (state === 'before') {
            await expect(graph.getByText('No seats taken yet')).toBeVisible();
            await expect(graph.locator('.graph-taken, .graph-previous, .graph-open')).toHaveCount(0);
            await expect(page.locator('#overview-kpis small')).toHaveText(['61% taken']);
        } else {
            await expect(graph).toHaveAccessibleName(/Fall 2025 shown for comparison/);
            await expect(graph.locator('.graph-previous').first()).toHaveAttribute('d', /^M.+H/);
            await expect(graph.locator('.graph-taken')).toHaveAttribute('d', /^M.+H/);
            if (state === 'live') {
                await expect(graph.getByText('OPEN NOW')).toBeVisible();
                await expect(page.locator('.slot[aria-current="step"]')).toHaveCount(1);
                await expect(page.locator('#overview-kpis small')).toHaveText([
                    '61% taken, +50 in P3 slot', '0 in P3 slot',
                ]);
                await expect(page.locator('#overview-kpis .kf').last().locator('small')).toHaveClass('mute');
            } else {
                await expect(page.locator('.slot-clock')).toContainText('Ended');
                await expect(page.locator('#overview-kpis small')).toHaveText([/taken at end$/, 'at end']);
                await expect(graph.locator('.graph-open')).toHaveCount(0);
            }
        }
        expect(await page.evaluate(() => new Date().toISOString())).toBe(new Date(time).toISOString());
        expect(offOriginRequests).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test('Overview margins and controls reflow on desktop and phone', async ({ page }) => {
    await page.goto(overviewRoute);
    const main = page.getByRole('main');
    await expect(page.locator('.slot-strip')).toBeVisible();
    for (const width of [320, 390, 768, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        const geometry = await main.evaluate(element => {
            const box = element.getBoundingClientRect();
            const { paddingLeft, paddingRight } = getComputedStyle(element);
            return {
                left: box.left + parseFloat(paddingLeft),
                right: box.right - parseFloat(paddingRight),
                scroll: document.documentElement.scrollWidth,
                client: document.documentElement.clientWidth,
            };
        });
        expect(geometry.scroll).toBe(geometry.client);
        if (width === 390) expect(geometry.left).toBe(16);
        if (width === 1280) expect(geometry.left).toBeGreaterThanOrEqual(48);
        if (width === 1440) {
            expect(geometry.left).toBeGreaterThanOrEqual(112);
            expect(geometry.right - geometry.left).toBeLessThanOrEqual(1200);
            expect(geometry.client - geometry.right).toBeCloseTo(geometry.left, 0);
        }
    }
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(page.locator('.slot:visible')).toHaveCount(4);
    await expect(page.locator('.overview-graph')).toBeHidden();
    await expect(page.locator('#overview-kpis .kfs')).toHaveCSS('border-top', '2px solid rgb(21, 21, 21)');
    const slots = await page.locator('.slot-band').boundingBox();
    const kpis = await page.locator('#overview-kpis').boundingBox();
    expect(kpis.y - slots.y - slots.height).toBeCloseTo(16, 0);
    const [seats, sections] = await Promise.all(
        (await page.locator('#overview-kpis .kf').all()).map(kpi => kpi.boundingBox()),
    );
    expect(sections.y).toBe(seats.y);
    expect(sections.x).toBeGreaterThan(seats.x);
    const summary = page.locator('.site-term summary');
    const nav = page.getByRole('navigation', { name: 'Main' });
    const bounds = await summary.boundingBox();
    expect((await nav.boundingBox()).y).toBeGreaterThanOrEqual(bounds.y + bounds.height);
    expect((await nav.getByRole('link', { name: 'Overview' }).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await summary.focus();
    await page.keyboard.press('Enter');
    const terms = page.locator('.site-term a');
    await expect(terms.first()).toHaveText('Fall 2026');
    await expect(terms).toHaveCount(5);
});

test('Overview resolves theme overrides and an exact course search', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(overviewRoute);
    await expect(page.locator('html')).toHaveCSS('--paper', '#161615');
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(235, 235, 232)');
    await page.locator('html').evaluate(element => { element.dataset.theme = 'light'; });
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(21, 21, 21)');
    const search = page.getByRole('searchbox', { name: 'Search courses' });
    await search.fill(' mAth   161 ');
    await search.press('Enter');
    await expect(page).toHaveURL(/\/courses\/fall-2026\/math-161\//);
});

test('Overview announces a load error and offers to reload', async ({ page }) => {
    const pointer = `**/data/${semester}/manifest.json`;
    await page.route(pointer, route => route.fulfill({ status: 503 }));
    await page.goto(overviewRoute);
    const message = "Couldn't load Fall 2026 data. Reload the page to try again.";
    await expect(page.locator('#status')).toHaveText(message);
    await expect(page.getByRole('paragraph').filter({ hasText: message })).toBeVisible();
    await page.unroute(pointer);
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.locator('.slot-strip')).toBeVisible();
});

test('Overview shows the stale line for an older observation during registration', async ({ page }) => {
    const staleTime = new Date(Date.parse(clocks.live) + 4 * 60 * 60 * 1000);
    await page.clock.setFixedTime(staleTime);
    await page.goto(overviewRoute);
    await expect(page.locator('.slot-strip .stale')).toHaveText(
        'Data as of 12:00. Seats update here when the registrar file changes.',
    );
});

test('Overview graph supports pointer and keyboard scrubbing', async ({ page }) => {
    await page.goto(overviewRoute);
    const graph = page.getByRole('img', { name: /^All courses:/ });
    await expect(graph.locator('.graph-capacity')).toHaveAttribute('d', /^M.+H/);
    await graph.hover({ position: { x: 100, y: 100 } });
    const readout = page.locator('.step-graph-readout');
    await expect(readout).toContainText(/of [\d,]+ taken/);
    await graph.press('ArrowRight');
    await expect(readout).toContainText('P1 Y4+');
    await graph.press('ArrowRight');
    await expect(readout).toContainText('P1 Y3');
    await graph.press('Escape');
    await expect(readout).toBeHidden();
    await expect(page.locator('.overview-graph .lab')).toBeVisible();
});

test('Overview plots the comparison fixture without drops or overlapping labels', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(overviewRoute);
    await page.evaluate(() => document.fonts.ready);
    const comparison = page.locator('.graph-previous');
    await expect(comparison.first()).toHaveAttribute('d', /^M.+H/);
    const levels = await comparison.evaluateAll(paths => paths.flatMap(path => (
        Array.from(path.getAttribute('d').matchAll(/M[\d.]+,([\d.]+)|V([\d.]+)/g),
            ([, start, step]) => Number(start ?? step))
    )));
    expect(new Set(levels).size).toBeGreaterThan(1);
    expect(levels).toEqual([...levels].sort((a, b) => b - a));

    const graph = page.getByRole('img', { name: /^All courses:/ });
    const annotations = '.graph-open-label, .graph-capacity-label, .graph-left, .graph-taken-label, .graph-previous-label, .graph-now-label';
    await expect(graph.locator(annotations)).toHaveCount(6);
    await expect(graph.locator('.graph-deadline-label')).toHaveCount(2);
    const { anchors, collisions } = await graph.evaluate((svg, annotations) => {
        const nowX = Number(svg.querySelector('.graph-now').getAttribute('x1'));
        const labels = [...svg.querySelectorAll('text')].map(node => ({ node, box: node.getBBox() }));
        const verticals = [...svg.querySelectorAll('line')].filter(line => line.x1.baseVal.value === line.x2.baseVal.value);
        const anchors = new Set();
        const collisions = [];

        for (const { node, box } of labels) {
            if (node.matches(annotations)) {
                anchors.add(`${node.getAttribute('text-anchor')} ${node.getAttribute('x')}`);
                if (box.x + box.width > nowX - 4) collisions.push(`${node.textContent} lacks clearance from now`);
            } else if (!node.matches('.graph-deadline-label')) continue;

            for (const { node: other, box: b } of labels) {
                if (node !== other && box.x < b.x + b.width && b.x < box.x + box.width
                    && box.y < b.y + b.height && b.y < box.y + box.height) {
                    collisions.push(`${node.textContent} overlaps ${other.textContent}`);
                }
            }
            for (const line of verticals) {
                const x = line.x1.baseVal.value;
                if (box.x < x && x < box.x + box.width && box.y < line.y2.baseVal.value
                    && line.y1.baseVal.value < box.y + box.height) {
                    collisions.push(`${node.textContent} crosses ${line.getAttribute('class')}`);
                }
            }
        }
        return { anchors: [...anchors], collisions };
    }, annotations);
    expect(anchors).toEqual([expect.stringMatching(/^end /)]);
    expect(collisions).toEqual([]);
});

for (const width of [1280, 390]) {
    test(`Overview reserves room for data during load at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        if (width === 390) await page.clock.setFixedTime(new Date(Date.parse(clocks.live) + 4 * 60 * 60 * 1000));
        await checkOverviewLayoutShift(page, width);
    });
}

async function checkOverviewLayoutShift(page, width) {
    await page.addInitScript(() => {
        window.overviewLayoutShift = 0;
        new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
                if (!entry.hadRecentInput) window.overviewLayoutShift += entry.value;
            }
        }).observe({ type: 'layout-shift', buffered: true });
    });

    const pointer = `**/data/${semester}/manifest.json`;
    let release;
    const loading = new Promise(resolve => { release = resolve; });
    await page.route(pointer, async route => {
        await loading;
        await route.continue();
    });
    await page.goto(overviewRoute);
    try {
        await expect(page.locator('#overview-kpis .skeleton')).toBeVisible();
    } finally {
        release();
    }
    if (width === 1280) await expect(page.locator('.graph-capacity')).toHaveAttribute('d', /^M.+H/);
    else await expect(page.locator('.slot-strip .stale')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => window.overviewLayoutShift)).toBeLessThanOrEqual(0.05);
}
