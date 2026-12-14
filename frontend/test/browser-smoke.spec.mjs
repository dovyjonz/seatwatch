import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { clocks, semester } = JSON.parse(
    readFileSync(new URL('../../output/generated-site-smoke/states.json', import.meta.url), 'utf8'),
);

const overviewRoute = `/semesters/${semester}/`;
const siteDirectory = process.env.SEATWATCH_SITE_DIR || 'public';
const fixtureSlotNames = ['Y4+ P1', 'Y3 P1', 'Y2 P1', 'Y1 P1', 'Y4+ P2', 'Y3 P2', 'Y2 P2', 'Y1 P2', 'ALL P3'];
const fixtureMilestoneNames = [...fixtureSlotNames, 'Drop', 'Close'];

function readSiteJson(relativePath) {
    return JSON.parse(readFileSync(resolve(siteDirectory, relativePath), 'utf8'));
}

async function expectFixtureMilestoneAxis(surface) {
    await expect(surface.locator('.graph-milestone-label')).toHaveText(fixtureMilestoneNames);
    const dates = surface.locator('.graph-milestone-time');
    await expect(dates.nth(-2)).toHaveText(/^Wed(?: 26 Aug)? 12:00$/);
    await expect(dates.nth(-1)).toHaveText(/^Fri(?: 28 Aug)? 17:30$/);
    const columns = await surface.evaluate(svg => {
        const rules = [...svg.querySelectorAll('.graph-milestone-rule')];
        const titles = [...svg.querySelectorAll('.graph-milestone-label')];
        const dates = [...svg.querySelectorAll('.graph-milestone-time')];
        const fullWidth = svg.viewBox.baseVal.width;
        return rules.map((rule, index) => {
            const left = rule.x1.baseVal.value;
            const right = rules[index + 1]?.x1.baseVal.value ?? fullWidth - 24;
            return {
                width: right - left,
                contained: [titles[index], dates[index]].every(text => {
                    const box = text.getBBox();
                    return box.x >= left && box.x + box.width <= right;
                }),
                baseline: titles[index].getAttribute('y'),
            };
        });
    });
    expect(columns).toHaveLength(fixtureMilestoneNames.length);
    for (const column of columns) {
        expect(column.width).toBeCloseTo(columns[0].width, 3);
        expect(column.contained).toBe(true);
        expect(column.baseline).toBe(columns[0].baseline);
    }
}

async function sortEachColumn(page, table, count) {
    const headers = table.locator('thead th:has(button[command="--sort"], button.sort-header)').filter({ visible: true });
    await expect(headers).toHaveCount(count);
    for (const header of await headers.all()) {
        const before = await header.getAttribute('aria-sort');
        expect([null, 'ascending', 'descending']).toContain(before);
        const button = header.getByRole('button');
        await button.click();
        await expect(header).toHaveAttribute('aria-sort', /^(ascending|descending)$/);
        const direction = await header.getAttribute('aria-sort');
        await expect(table.locator('th[aria-sort]')).toHaveCount(1);
        await expect(page.locator('#status')).toHaveText(/^Sorted by /);
        await button.press('Enter');
        await expect(header).toHaveAttribute('aria-sort', direction === 'ascending' ? 'descending' : 'ascending');
    }
}

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(clocks.live));
});

async function recordThemeBeforeDOMContentLoaded(page) {
    await page.addInitScript(() => {
        document.addEventListener('readystatechange', () => {
            if (document.readyState === 'interactive') {
                window.earlyTheme = document.documentElement.dataset.theme ?? null;
            }
        });
    });
}

test('Watching lists browser watches, copies an import, and removes a row on phone', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${overviewRoute}courses/`);
    await page.getByRole('button', { name: 'Watch MATH 161', exact: true }).click();
    await page.getByRole('button', { name: 'Watch KAZ 100', exact: true }).click();
    await page.getByRole('link', { name: 'Overview', exact: true }).click();

    const watching = page.locator('#watching');
    const table = watching.getByRole('table', { name: 'Watched courses' });
    await expect(watching.locator('.watch-caption')).toContainText('2 courses, 0 sections watched.');
    await expect(table.getByRole('columnheader')).toHaveText([
        'Course↑', 'Watching↑', 'Seats left↑', 'In P3 ALL↑', 'Sections↑', 'Seats taken↑', 'Watch↑',
    ]);
    const row = table.getByRole('row').filter({ has: page.getByRole('link', { name: /^MATH 161/ }) });
    await expect(row.getByText('3 of 3 open').filter({ visible: true })).toBeVisible();
    await expect(row.getByRole('img', { name: /^Percent taken by slot:/ })).toBeVisible();
    await expect(row.locator('.secs .section-bars i')).toHaveCount(3);
    await expect(row.locator('.seats')).toContainText(/Rec(?:itation)?:/);
    await sortEachColumn(page, table, 7);
    await watching.getByText('Import in Telegram', { exact: true }).click();
    const copy = watching.getByRole('button', { name: 'Copy watch list' });
    await copy.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-copy-result]')).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('/import\nFall 2026\nKAZ 100\nMATH 161');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(row).toHaveCSS('display', 'grid');
    await expect(row.locator('.hist .spark')).toBeHidden();
    await expect(row.locator('.phone-detail .spark')).toBeVisible();
    await expect(row.getByText('3 of 3 open').filter({ visible: true })).toBeVisible();
    const remove = row.getByRole('button', { name: 'Stop watching MATH 161' });
    expect((await remove.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(row).toHaveCount(0);
    await expect(watching.getByRole('button', { name: 'Stop watching KAZ 100' })).toBeFocused();
    await expect(watching.getByRole('button', { name: 'Copy watch list' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(watching.getByText("Star a course on Courses to watch it here.")).toBeVisible();
    await expect(watching.getByRole('link', { name: 'Courses' })).toHaveAttribute('href', `${overviewRoute}courses/`);
    await expect(watching.getByRole('link', { name: 'Courses' })).toHaveClass(/action/);
});

test('Overview samples opened milestones for Watching and reports department activity', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => {
        localStorage.setItem('courseBookmarks', '["MATH 161"]');
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text());
    });

    // The live fixture's latest snapshot falls on a day without a slot.
    const pointerPath = `/data/${semester}/manifest.json`;
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifestUrl = new URL(pointer.current, new URL(pointerPath, 'http://seatwatch.test'));
    const reference = pointer.currentManifest.summary;
    const summaryPath = new URL(reference.url, manifestUrl).pathname;
    const summary = readSiteJson(summaryPath.slice(1));
    const observed = Date.parse(`${summary.asOf.replace(' ', 'T')}+05:00`);
    const points = summary.milestones.filter(milestone => Date.parse(milestone.time) <= observed).length;

    await page.goto(overviewRoute);
    await expect(page.locator('.registration-strip')).toHaveAttribute('data-term-state', 'live');
    const row = page.getByRole('table', { name: 'Watched courses' }).getByRole('row', { name: /MATH 161/ });
    for (const sparkline of [row.locator('.hist .graph-sparkline-row')]) {
        const coordinates = (await sparkline.locator('polyline').getAttribute('points')).split(' ');
        expect(coordinates).toHaveLength(points);
        expect(coordinates.every(point => point.split(',').every(value => Number.isFinite(Number(value))))).toBe(true);
    }
    expect(errors).toEqual([]);

    await page.clock.setFixedTime(new Date(clocks.ended));
    await page.reload();
    await expect(page.locator('.registration-strip')).toHaveAttribute('data-term-state', 'ended');
    await page.locator('.dept-detail > summary').click();
    await expect(page.getByRole('table', { name: 'Department activity' })).toBeVisible();
    await expect(row.locator('.hist .graph-sparkline-tick')).toHaveCount(points);
});

test('Copy for bot falls back to click when invoker commands are unavailable', async ({ page }) => {
    await page.addInitScript(() => {
        delete HTMLButtonElement.prototype.commandForElement;
        localStorage.setItem('courseBookmarks', '["MATH 161"]');
        window.clipboardWrites = [];
        Object.defineProperty(navigator, 'clipboard', {
            value: { async writeText(value) { window.clipboardWrites.push(value); } },
        });
    });
    await page.goto(overviewRoute);
    await page.getByText('Import in Telegram', { exact: true }).click();
    await page.getByRole('button', { name: 'Copy watch list' }).click();
    await expect(page.locator('[data-copy-result]')).toHaveText('Copied');
    expect(await page.evaluate(() => window.clipboardWrites)).toEqual(['/import\nFall 2026\nMATH 161']);
});

test('Telegram Watch and BackButton work across pages with a synced profile and verdicts', async ({ page, baseURL }) => {
    const initData = 'hash=fixture';
    const launch = `${overviewRoute}#tgWebAppData=${encodeURIComponent(initData)}`;
    const active = 'Fall 2026';
    let watches = ['1L', '1R'].map(section => ({
        id: `math/${section}`, semester: active, course: 'MATH 161', section,
    }));
    let profile = { year: 2, school: 'SCAI', major: 'Computer Science', undeclared: false };
    const removed = [];
    const added = [];
    const headers = {
        'access-control-allow-origin': baseURL,
        'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type',
    };
    await page.emulateMedia({ colorScheme: 'light' });
    await recordThemeBeforeDOMContentLoaded(page);
    await page.addInitScript(() => {
        localStorage.setItem('seatwatch.theme', 'light');
        if (localStorage.getItem('seatwatch.profile') === null) {
            localStorage.setItem('seatwatch.profile', JSON.stringify({
                year: 1, school: 'SCAI', major: 'Computer Science', undeclared: false,
            }));
        }
    });
    await routeFixturePriorities(page, { forecast: true });
    await page.clock.setFixedTime(new Date(clocks.before));
    await page.route('https://telegram.org/js/telegram-web-app.js', route => route.fulfill({
        contentType: 'application/javascript',
        body: `
            window.Telegram = { WebApp: {
                initData: new URLSearchParams(location.hash.slice(1)).get('tgWebAppData') || '',
                colorScheme: 'dark', ready() { this.isReady = true; }, expand() { this.expanded = true; },
                onEvent(event, callback) { this[event] = callback; },
                setHeaderColor(color) { this.headerColor = color; },
                setBackgroundColor(color) { this.backgroundColor = color; },
                BackButton: {
                    show() { this.visible = true; },
                    hide() { this.visible = false; },
                    onClick(callback) { this.click = callback; },
                },
            } };
        `,
    }));
    await page.route('https://bot.smoke.test/miniapp/profile', async route => {
        const request = route.request();
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        expect(request.headers().authorization).toBe(`tma ${initData}`);
        if (request.method() === 'PUT') profile = JSON.parse(request.postData());
        return route.fulfill({ headers, json: { profile } });
    });
    await page.route('https://bot.smoke.test/miniapp/watches**', async route => {
        const request = route.request();
        const method = request.method();
        if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
        expect(request.headers().authorization).toBe(`tma ${initData}`);
        if (method === 'POST') {
            const target = request.postDataJSON();
            added.push(target);
            watches = [...watches, { id: 'added', section: '', ...target }];
        } else if (method === 'DELETE') {
            const id = decodeURIComponent(new URL(request.url()).pathname.split('/').at(-1));
            removed.push(id);
            watches = watches.filter(watch => watch.id !== id);
        }
        const predictions = watches.map(watch => {
            if (watch.course !== 'MATH 161' || !profile) {
                return { ...watch, slot: null, verdict: null, fillsBy: null };
            }
            return {
                ...watch,
                slot: `P2 Y${profile.year}`,
                verdict: watch.section === '1L' ? 'risky' : profile.year === 3 ? 'likely open' : 'likely full',
                fillsBy: watch.section === '1R' ? 'P2 Y4+' : null,
                reasons: ['40 seats, down from 50 last Fall'],
                forecastTimestamp: 'Updated 5 Aug 09:30',
            };
        });
        return route.fulfill({ headers, json: { semester: active, watches: predictions } });
    });

    await page.goto(`${courseRoute}#tgWebAppData=${encodeURIComponent(initData)}`);
    expect(await page.evaluate(() => window.earlyTheme)).toBeNull();
    await expect(page.getByRole('group', { name: 'Theme' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Watching MATH 161' })).toBeVisible();
    expect(await page.evaluate(() => window.Telegram.WebApp.BackButton.visible)).toBe(false);

    await page.goto(launch);
    const watching = page.locator('#watching');
    await expect(watching.locator('.watch-caption')).toContainText('1 course, 2 sections watched.');
    await expectAlignedTitleRows(page);
    await expect(watching.getByText('1L, 1R', { exact: true })).toBeVisible();
    await expect(watching.getByRole('button', { name: /Copy.*for bot/ })).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const strip = page.locator('.registration-strip');
    const storedProfile = () => page.evaluate(() => JSON.parse(localStorage.getItem('seatwatch.profile')));
    const verdict = watching.locator('td.verdict-c');
    await expect(verdict).toContainText('Not open to you');
    await expect(watching.getByText('40 seats, down from 50 last Fall')).toHaveCount(0);
    const courseHeader = watching.getByRole('columnheader', { name: 'Course', exact: true });
    await courseHeader.getByRole('button').click();
    await expect(courseHeader).toHaveAttribute('aria-sort', 'descending');
    await page.locator('#profile > summary').click();
    await page.getByRole('button', { name: 'Edit profile' }).click();
    expect(await storedProfile()).toEqual(profile);
    const dialog = page.locator('#profile .profile-body');
    await expect(dialog.getByRole('combobox', { name: 'Year' })).toHaveValue('2');
    await dialog.getByRole('combobox', { name: 'Year' }).selectOption('3');
    await dialog.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.locator('#profile > summary')).toBeFocused();
    expect(profile.year).toBe(3);
    expect(await storedProfile()).toEqual(profile);
    await strip.locator('summary').click();
    await expect(strip.locator('.slot-desktop [data-you]')).toBeVisible();
    await expect(verdict).toContainText('Likely full');
    await expect(verdict).toContainText('P2 Y3');
    await expect(courseHeader).toHaveAttribute('aria-sort', 'descending');
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    const why = watching.locator('.mini-watch-why');
    await why.locator('summary').click();
    await expect(why).toContainText('Usually fills by');
    await expect(why.getByText(/Forecast|Updated/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.setViewportSize(desktop);
    const courseLink = watching.getByRole('link', { name: /^MATH 161/ });
    await courseLink.evaluate(link => link.setAttribute('referrerpolicy', 'no-referrer'));
    await courseLink.click();
    await expect(page).toHaveURL(/\/courses\/fall-2026\/math-161\/$/);
    await expect(page.getByRole('button', { name: 'Watching MATH 161' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#course-register .register-slot')).toHaveText(/^P2 Y3 · .*11:00$/);
    await expect(page.locator('#course-heatmap .heat-slot-header.heat-selected')).toHaveText('P2 Y3');
    const panel = page.locator('#course-register');
    await panel.getByText('Not right? Set your round').click();
    await panel.getByRole('button', { name: 'P1', exact: true }).click();
    await expect(panel.locator('.register-slot')).toHaveText(/^P1 Y3 · .*11:00$/);
    expect(await storedProfile()).toEqual(profile);
    expect(await page.evaluate(() => document.referrer)).toBe('');
    expect(await page.evaluate(() => window.Telegram.WebApp.BackButton.visible)).toBe(true);
    await page.reload();
    expect(await page.evaluate(() => window.earlyTheme)).toBe('dark');
    await expect(page.getByRole('button', { name: 'Watching MATH 161' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expectAlignedTitleRows(page);
    await expectCentred(page.locator('.course-title-row h1'), page.locator('.course-actions'));
    expect(await page.evaluate(() => {
        const { WebApp } = window.Telegram;
        return [WebApp.isReady, WebApp.expanded, WebApp.BackButton.visible, WebApp.headerColor, WebApp.backgroundColor];
    })).toEqual([true, true, true, '#212121', '#212121']);
    await page.evaluate(() => {
        const { WebApp } = window.Telegram;
        WebApp.colorScheme = 'light';
        WebApp.themeChanged();
    });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => {
        const { headerColor, backgroundColor } = window.Telegram.WebApp;
        return [headerColor, backgroundColor];
    })).toEqual(['#ffffff', '#ffffff']);
    await page.evaluate(() => window.Telegram.WebApp.BackButton.click());
    await expect(watching.getByText('1L, 1R', { exact: true })).toBeVisible();
    await expect(verdict).toContainText('P1 Y3 ★');

    await page.getByRole('link', { name: 'Courses', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Watch MATH 161', exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.Telegram.WebApp.BackButton.visible)).toBe(true);
    await page.getByRole('button', { name: 'Watch KAZ 100', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Watching KAZ 100' })).toBeVisible();
    expect(added).toEqual([{ semester: active, course: 'KAZ 100' }]);
    await page.getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(watching.locator('tbody .course-code')).toHaveText(['KAZ 100', 'MATH 161']);
    await watching.getByRole('button', { name: 'Stop watching MATH 161 (2 watches)' }).click();
    await expect(watching.getByRole('link', { name: /^MATH 161/ })).toHaveCount(0);
    expect(removed).toEqual(['math/1L', 'math/1R']);
    expect(await page.evaluate(() => localStorage.getItem('courseBookmarks'))).toBeNull();
    await page.locator('#profile > summary').click();
    await page.getByRole('button', { name: 'Edit profile' }).click();
    await dialog.getByRole('button', { name: 'Clear' }).click();
    await expect(page.locator('#profile > summary')).toBeFocused();
    expect(profile).toBeNull();
    expect(await storedProfile()).toBeNull();

    await page.goto('/semesters/fall-2025/');
    const notice = watching.getByText('Your Telegram watches are for Fall 2026.');
    await expect(notice).toBeVisible();
    await expect(notice.getByRole('link', { name: active })).toHaveAttribute('href', overviewRoute);
    await expect(watching.getByRole('table')).toHaveCount(0);
});

for (const [state, time] of Object.entries(clocks)) {
    test(`Overview renders at the fixture's ${state} clock`, async ({ page, baseURL }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.clock.setFixedTime(new Date(time));
        const offOriginRequests = [];
        const errors = [];
        page.on('request', request => {
            if (new URL(request.url()).origin !== baseURL) {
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
        await expect(page.locator('h1')).toHaveText(['Fall 2026 overview']);
        await expect(page.locator('#overview-content h2')).toHaveText(state === 'before'
            ? ['Watching', 'Seats taken by slot', 'Slots so far', 'Section changes today']
            : state === 'live' ? ['Slots so far', 'Section changes today', 'Seats taken by slot', 'Watching']
                : ['Seats taken by slot', 'Slots so far', 'Watching']);
        await expect(page.locator('#seats-by-slot .graph-legend > span')).toHaveText(
            state === 'before' ? ['Capacity', 'Fall 2025'] : ['Taken', 'Capacity', 'Fall 2025'],
        );
        await expect(page.locator('.registration-strip')).toHaveAttribute('data-term-state', state);
        await expect(page.locator('#seats-by-slot .section-caption')).toContainText('208 of');
        const stripCells = page.locator('.slot-desktop li');
        await expect(stripCells).toHaveCount(11);
        await expect(stripCells.nth(-2)).toContainText('Drop');
        await expect(stripCells.last()).toContainText('Close');
        await expect(page.locator('.slot-desktop [aria-current="step"]')).toHaveCount(state === 'live' ? 1 : 0);
        await expect(page.locator('.slot-desktop .past')).toHaveCount(state === 'ended' ? 11 : state === 'live' ? 8 : 0);
        if (state === 'before') await expect(page.locator('.slot-text')).toContainText('First slot');
        if (state === 'live') await expect(stripCells.nth(8)).toHaveAttribute('aria-current', 'step');

        const graph = page.getByRole('img', { name: /^All courses:/ });
        await expect(graph.locator('.graph-capacity')).toHaveAttribute('d', /^M.+H/);
        const strip = await page.locator('#slot-shell').boundingBox();
        const top = await page.locator('#overview-content').boundingBox();
        expect(top.y - strip.y - strip.height).toBeGreaterThanOrEqual(32);
        if (state === 'before') {
            await expect(graph.getByText('No seats taken yet')).toBeVisible();
            await expect(graph.locator('.graph-taken, .graph-open')).toHaveCount(0);

        } else {
            await expect(graph).toHaveAccessibleName(/Fall 2025 shown for comparison/);
            await expect(graph.locator('.graph-previous').first()).toHaveAttribute('d', /^M.+H/);
            await expect(graph.locator('.graph-taken')).toHaveAttribute('d', /^M.+H/);
            if (state === 'live') {
                await expect(graph.getByText('Open now')).toBeVisible();
                await expect(page.locator('.slot-desktop [aria-current="step"]')).toHaveCount(1);
                await expect(page.locator('#seats-by-slot .section-caption')).toContainText('1 of 27 sections full');
            } else {
                await expect(page.locator('.slot-text')).toContainText('Registration closed');
                await expect(page.locator('#slots-so-far')).toContainText('Registration closed.');
                await expect(graph.locator('.graph-open')).toHaveCount(0);
            }
        }
        expect(await page.evaluate(() => new Date().toISOString())).toBe(new Date(time).toISOString());
        expect(offOriginRequests).toEqual([]);
        expect(errors).toEqual([]);
    });
}

async function expectShellMargins(page) {
    const main = page.getByRole('main');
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
}

async function expectAlignedTitleRows(page) {
    const offsets = await page.locator('main .h2:visible').evaluateAll(rows => rows.flatMap(row => {
        const title = row.querySelector('h2').getBoundingClientRect();
        return [...row.children].filter(child => child.localName !== 'h2' && child.checkVisibility())
            .flatMap(child => {
                const box = child.getBoundingClientRect();
                // A title and its companion can wrap to different lines on a phone.
                return box.top < title.bottom && box.bottom > title.top
                    ? [Math.abs(box.y + box.height / 2 - title.y - title.height / 2)] : [];
            });
    }));
    for (const offset of offsets) expect(offset).toBeLessThanOrEqual(2);
}

async function expectCentred(first, second) {
    const [a, b] = await Promise.all([first.boundingBox(), second.boundingBox()]);
    expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThanOrEqual(2);
}

test('404 has a single heading and keeps the shared shell margins', async ({ page }) => {
    expect((await page.goto('/404.html'))?.ok()).toBe(true);
    await expect(page.locator('h1')).toHaveText(['Page not found']);
    await expectShellMargins(page);
});

test('Overview margins and controls reflow on desktop and phone', async ({ page }) => {
    await page.goto(overviewRoute);
    await expect(page.locator('.registration-strip')).toBeVisible();
    await expectShellMargins(page);
    await page.setViewportSize({ width: 390, height: 800 });
    const details = page.locator('.slot-toggle');
    if (!(await details.evaluate(element => element.open))) await details.locator('summary').click();
    await expect(page.locator('.slot-mobile td[data-milestone]')).toHaveCount(11);
    await expect(page.locator('#seats-by-slot')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Main' });
    const brand = page.locator('.top .brand');
    await expectCentred(brand, nav);
    await expectCentred(brand, page.locator('#profile summary'));
    expect((await nav.getByRole('link', { name: 'Overview' }).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.locator('#theme summary').click();
    const right = await page.getByRole('group', { name: 'Theme' }).boundingBox();
    expect(right.x + right.width).toBeLessThanOrEqual(390);
    await expect(page.locator('.header-term')).toHaveText('Fall 2026');
});

test('Overview resolves theme overrides and an exact course search', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(overviewRoute);
    await expect(page.locator('html')).toHaveCSS('--paper', 'oklch(20% 0 0)');
    await expect(page.locator('body')).toHaveCSS('color', 'oklch(0.938 0 0)');
    await page.locator('#theme summary').click();
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await expect(page.locator('body')).toHaveCSS('color', 'oklch(0.195 0 0)');
    const search = page.getByRole('combobox', { name: 'Search courses' });
    await search.fill(' mAth   161 ');
    await search.press('Enter');
    await expect(page).toHaveURL(/\/courses\/fall-2026\/math-161\//);
});

test('The site applies a saved theme before DOMContentLoaded and follows System changes', async ({ page }) => {
    await recordThemeBeforeDOMContentLoaded(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(overviewRoute);
    const theme = page.getByRole('group', { name: 'Theme' });
    const dark = theme.getByRole('button', { name: 'Dark' });
    const system = theme.getByRole('button', { name: 'System' });
    const root = page.locator('html');
    const themeColors = page.locator('meta[name="theme-color"]');
    await page.locator('#theme summary').click();
    await expect(system).toHaveAttribute('aria-pressed', 'true');
    await expect(root).toHaveCSS('--paper', 'oklch(100% 0 0)');
    await dark.click();
    await expect(themeColors.first()).toHaveAttribute('media', 'not all');
    await expect(themeColors.last()).toHaveAttribute('media', 'all');
    await page.reload();
    expect(await page.evaluate(() => window.earlyTheme)).toBe('dark');
    await page.locator('#theme summary').click();
    await expect(dark).toHaveAttribute('aria-pressed', 'true');
    await expect(root).toHaveCSS('--paper', 'oklch(20% 0 0)');
    await system.click();
    await expect(root).not.toHaveAttribute('data-theme');
    await expect(themeColors.first()).toHaveAttribute('media', '(prefers-color-scheme: light)');
    await expect(themeColors.last()).toHaveAttribute('media', '(prefers-color-scheme: dark)');
    await expect(root).toHaveCSS('--paper', 'oklch(100% 0 0)');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(root).toHaveCSS('--paper', 'oklch(20% 0 0)');
});

test('Overview announces a load error and offers to reload', async ({ page }) => {
    const pointer = `**/data/${semester}/manifest.json`;
    await page.route(pointer, route => route.fulfill({ status: 503 }));
    await page.goto(overviewRoute);
    const message = 'Fall 2026. Registration data could not load.';
    await expect(page.locator('#status')).toHaveText(message);
    await expect(page.getByRole('paragraph').filter({ hasText: 'Registration data could not load.' })).toBeVisible();
    await page.unroute(pointer);
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.locator('.registration-strip')).toBeVisible();
});

test('Overview shows the stale line for an older observation during registration', async ({ page }) => {
    const staleTime = new Date(Date.parse(clocks.live) + 4 * 60 * 60 * 1000);
    await page.clock.setFixedTime(staleTime);
    await page.goto(overviewRoute);
    await expect(page.locator('.registration-strip .slot-stale')).toHaveText(
        'Data as of 12:00. Seats update here when the registrar file changes.',
    );
});

test('Live pages show one stale line after falling back to a recent manifest', async ({ page }) => {
    const pointerPath = `/data/${semester}/manifest.json`;
    const pointer = readSiteJson(pointerPath.slice(1));
    pointer.previous = pointer.current;
    pointer.current = 'manifests/unavailable.json';
    delete pointer.currentManifest;
    await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
    await page.route('**/manifests/unavailable.json', route => route.fulfill({ json: {} }));

    for (const path of [overviewRoute, `${overviewRoute}courses/`, courseRoute]) {
        await page.goto(path);
        await expect(page.locator('.registration-strip')).toHaveAttribute('data-term-state', 'live');
        await expect(page.locator('.registration-strip .slot-stale')).toHaveText([
            'Data as of 12:00. Seats update here when the registrar file changes.',
        ]);
    }
});

test('Overview graph supports pointer and keyboard scrubbing', async ({ page }) => {
    await page.goto(overviewRoute);
    const graph = page.getByRole('img', { name: /^All courses:/ });
    await expect(graph.locator('.graph-capacity')).toHaveAttribute('d', /^M.+H/);
    await page.evaluate(() => document.fonts.ready);
    await graph.scrollIntoViewIfNeeded();
    const activity = page.locator('#watching');
    const beforeHover = await activity.boundingBox();
    const scrollBeforeHover = await page.evaluate(() => scrollY);
    await graph.hover({ position: { x: 100, y: 100 } });
    const readout = page.locator('.step-graph-readout');
    await expect(readout).toContainText(/of [\d,]+ taken/);
    expect(await activity.boundingBox()).toEqual(beforeHover);
    expect(await page.evaluate(() => scrollY)).toBe(scrollBeforeHover);
    await graph.press('ArrowRight');
    await expect(readout).toContainText('P1 Y4+');
    await graph.press('ArrowRight');
    await expect(readout).toContainText('P1 Y3');
    await graph.press('Escape');
    await expect(readout).toBeHidden();
    await expect(page.locator('#seats-by-slot .graph-legend')).toBeVisible();
});

test('the phone strip advances through Drop and Close as current milestones', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    const strip = page.locator('.registration-strip');
    for (const [time, label, index] of [
        ['2026-08-26T11:30:00+05:00', 'P3 ALL open now', 8],
        ['2026-08-26T12:00:00+05:00', 'Drop now', 9],
        ['2026-08-28T17:30:00+05:00', 'Close now', 10],
    ]) {
        await page.clock.setFixedTime(new Date(time));
        await page.goto(overviewRoute);
        await expect(strip.locator('.slot-text')).toContainText(label);
        await strip.locator('summary').click();
        await expect(strip.locator('.slot-mobile [aria-current="step"]')).toHaveAttribute('data-milestone', String(index));
        await expect(strip.locator('.slot-mobile [data-milestone].past')).toHaveCount(index);
    }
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
    const annotations = '.graph-open-label, .graph-capacity-label, .graph-left, .graph-taken-label, .graph-now-label';
    await expect(graph.locator(annotations)).toHaveCount(5);
    await expectFixtureMilestoneAxis(graph);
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
            } else continue;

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
    expect(anchors).toEqual([expect.stringMatching(/^(?:start|end) /)]);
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
        await expect(page.locator('#overview-loading .loading-line')).toBeVisible();
    } finally {
        release();
    }
    if (width === 1280) await expect(page.locator('.graph-capacity')).toHaveAttribute('d', /^M.+H/);
    else await expect(page.locator('.registration-strip .slot-stale')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => window.overviewLayoutShift)).toBeLessThanOrEqual(0.05);
}

const courseRoute = '/courses/fall-2026/math-161/';

for (const [state, time] of Object.entries(clocks)) {
    test(`Course shows the ${state} sections and KPIs`, async ({ page }) => {
        await page.clock.setFixedTime(new Date(time));
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => {
            if (message.type() === 'error') errors.push(message.text());
        });
        const response = await page.goto(courseRoute);
        expect(response?.ok()).toBe(true);
        await expect(page).toHaveURL(courseRoute);
        const main = page.getByRole('main');
        await expect(page.locator('h1')).toHaveText([/MATH 161\s+Calculus I\s+(Open|Few left|Full)/]);
        await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Courses' })).toHaveAttribute('aria-current', 'page');
        await expect(main.getByRole('navigation', { name: 'Breadcrumb' })).toHaveText(/Courses\s*\/\s*MATH/);
        const ended = state === 'ended';
        const heading = ended ? 'Sections at end of term' : 'Sections now';
        await expect(main.locator('.h2 h2')).toHaveText([
            'Seats taken by slot', heading, 'Professors', 'Seats left at each slot',
        ]);
        await expect(page.locator('.registration-strip')).toHaveAttribute('data-term-state', state);
        await expect(main.locator('.kf dt')).toHaveText(
            ended ? ['Sections', 'Seats left', 'Full by', 'Changes'] : ['Sections', 'Seats left', 'Taken'],
        );
        await expect(main.locator('#course-kpis .grp .tl')).toHaveText(['Lec', 'Rec']);
        await expect(main.locator('#course-kpis .kf').filter({ has: page.getByText('Seats left', { exact: true }) })
            .locator('small')).toHaveText(/ · Rec$/);
        const headers = ['Sec', 'Professor', 'Taken', 'Taken by slot', 'Left'];
        if (state !== 'before') headers.push(ended ? 'Full by' : 'P3 slot');
        headers.push('Status');
        await expect(main.getByRole('table', { name: heading }).getByRole('columnheader')).toHaveText(headers.map(label => (
            label === 'Left' ? /^Left/ : label
        )));
        expect(await main.locator(':scope > *:visible').evaluateAll(nodes => nodes.map(node => node.id || node.className))).toEqual([
            'course-intro', 'course-kpis', 'course-graph', 'course-section-pair', 'changes', 'course-heatmap',
        ]);
        expect(await main.locator('.course-section-pair > *').evaluateAll(nodes => nodes.map(node => node.id))).toEqual([
            'course-sections', 'course-professors',
        ]);
        const professors = main.getByRole('region', { name: 'Professors', exact: true });
        const professorTable = professors.getByRole('table', { name: 'Professors', exact: true });
        await expect(professorTable.getByRole('columnheader')).toHaveText(['Name', 'Sections', 'Left', 'Full by in Fall 2025']);
        await expect(professorTable.getByRole('rowheader', { name: 'Test Instructor' })).toBeVisible();
        await expect(professorTable.getByRole('cell', { name: 'never' })).toBeVisible();
        const heatmap = main.locator('#course-heatmap');
        await expect(main.getByRole('button', { name: 'Set your year and major' })).toHaveCount(0);
        const column = { before: 'P1 Y4+', live: 'P3 ALL', ended: 'Close' }[state];
        await expect(heatmap.locator('.heat-slot-header.heat-selected')).toHaveText(column);
        await expect(heatmap.getByRole('complementary', { name: `At ${column}` })).toBeVisible();
        await expect(heatmap.locator('.heat-legend:visible li')).toHaveText([
            'empty', 'filling', 'full', 'new professor', 'seats added', 'seats cut',
        ]);
        await expect(heatmap.getByRole('columnheader')).toHaveText([
            'Sec', 'Professor', 'P1 Y4+', 'P1 Y3', 'P1 Y2', 'P1 Y1', 'P2 Y4+', 'P2 Y3', 'P2 Y2', 'P2 Y1', 'P3 ALL', 'Drop', 'Close',
        ]);
        await expect(heatmap.getByRole('table', { name: 'Seats left at each slot, Fall 2026' })).toBeVisible();
        await expect(heatmap.getByRole('rowheader', { name: 'With seats' })).toHaveCount(1);
        await expect(heatmap.locator('.heat-other-term')).toHaveText(
            ended ? 'Fall 2025: no matching slot' : /^Fall 2025: \d+ of \d+ sections had seats at this slot$/,
        );
        const graph = main.getByRole('region', { name: 'Seats taken by slot' });
        await expect(graph.getByRole('img', { name: /^MATH 161:/ })).toBeVisible();
        await expect(graph.locator('.graph-capacity')).toHaveAttribute('d', /^M.+H/);
        await expect(graph.locator('.graph-legend > span')).toHaveText(
            state === 'before' ? ['Capacity'] : ['Taken', 'Capacity', 'Fall 2025'],
        );
        if (state === 'before') {
            await expect(graph.getByText('No seats taken yet')).toBeVisible();
            await expect(graph.locator('.graph-taken, .graph-previous')).toHaveCount(0);
        } else {
            await expect(graph.locator('.graph-previous').first()).toBeVisible();
            await expect(graph.getByText('Open now', { exact: true })).toHaveCount(ended ? 0 : 1);
            await expect(graph.getByRole('img').getByText('Fall 2025')).toHaveCount(0);
            await expect(graph.locator('.graph-capacity-label')).toHaveText('Capacity 20');
            await expect(graph.locator('.graph-left')).toHaveText('10 left');
            await expect(graph.locator('.graph-taken-label')).toHaveText('Taken 10');
            await page.evaluate(() => document.fonts.ready);
            await expect.poll(() => graph.getByRole('img').evaluate(svg => {
                const callouts = [
                    '.graph-open-label', '.graph-capacity-label', '.graph-left', '.graph-taken-label',
                    '.graph-now-label', '.graph-event-label',
                ].join(', ');
                const labels = [...svg.querySelectorAll('text')].filter(label => getComputedStyle(label).display !== 'none')
                    .map(label => ({ text: label.textContent, box: label.getBBox(), callout: label.matches(callouts) }));
                const strokes = [];
                for (const path of svg.querySelectorAll('path:is(.graph-capacity, .graph-taken, .graph-previous)')) {
                    const radius = parseFloat(getComputedStyle(path).strokeWidth) / 2;
                    const name = path.getAttribute('class');
                    let x = 0;
                    let y = 0;
                    // These step paths use absolute M, H and V commands.
                    for (const [, command, coordinates] of path.getAttribute('d').matchAll(/([MHV])([^MHV]+)/g)) {
                        const [value, startY] = coordinates.split(',').map(Number);
                        const endX = command === 'V' ? x : value;
                        const endY = command === 'M' ? startY : command === 'V' ? value : y;
                        if (command !== 'M' && (endX !== x || endY !== y)) {
                            strokes.push({ name, box: {
                                x: Math.min(x, endX) - radius, y: Math.min(y, endY) - radius,
                                width: Math.abs(endX - x) + 2 * radius, height: Math.abs(endY - y) + 2 * radius,
                            } });
                        }
                        x = endX;
                        y = endY;
                    }
                }
                const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width
                    && a.y < b.y + b.height && b.y < a.y + a.height;
                const collisions = [];
                for (const [index, label] of labels.entries()) {
                    const { text, box } = label;
                    for (const other of labels.slice(index + 1)) {
                        // The fixed axis baselines are 13px apart. SVG font boxes
                        // are taller than that even when the letters have clearance.
                        if (!label.callout && !other.callout) continue;
                        if (overlaps(box, other.box)) collisions.push(`${text} overlaps ${other.text}`);
                    }
                    const crossing = strokes.find(stroke => overlaps(box, stroke.box));
                    if (crossing) collisions.push(`${text} crosses ${crossing.name}`);
                }
                return collisions;
            })).toEqual([]);
        }
        await expect(main.locator('#changes > summary')).toHaveText('All changes');
        await expect(main.locator('#changes')).toHaveJSProperty('open', false);
        await expect(main.locator('.kf').filter({ hasText: 'Seats left' })).toContainText(
            ended ? /of \d+ at end/ : /of \d+/,
        );
        expect(errors).toEqual([]);
    });
}

test('Course graph defaults to the limiting type and scrubs with pointer and keyboard', async ({ page }) => {
    await page.goto(courseRoute);
    const graph = page.getByRole('region', { name: 'Seats taken by slot' });
    const types = graph.getByRole('group', { name: 'Section type' });
    const recitation = types.getByRole('button', { name: 'Rec' });
    const lecture = types.getByRole('button', { name: 'Lec' });
    await expect(recitation).toHaveAttribute('aria-pressed', 'true');
    const surface = graph.getByRole('img', { name: /^MATH 161:/ });
    await expect(surface).toHaveAccessibleName(/10 of 20 seats taken/);
    await expectFixtureMilestoneAxis(surface);
    const rules = surface.locator('.graph-milestone-rule');
    const firstX = Number(await rules.first().getAttribute('x1'));
    const columnWidth = Number(await rules.nth(1).getAttribute('x1')) - firstX;
    const dropX = Number(await rules.nth(fixtureSlotNames.length).getAttribute('x1'));
    const fiveMinuteX = Number(await surface.getByText('+5m', { exact: true }).getAttribute('x'));
    expect(fiveMinuteX).toBeCloseTo(firstX + 0.2 * columnWidth);
    expect(dropX).toBeCloseTo(firstX + fixtureSlotNames.length * columnWidth);
    await expect(graph.getByText('10 left', { exact: true })).toBeVisible();
    await lecture.click();
    await expect(lecture).toHaveAttribute('aria-pressed', 'true');
    await expect(recitation).toHaveAttribute('aria-pressed', 'false');
    await expect(surface).toHaveAccessibleName(/20 of 40 seats taken/);
    await expect(graph.getByText('10 left', { exact: true })).toBeVisible();
    await recitation.click();

    const readout = graph.locator('.step-graph-readout');
    const scrubLine = graph.locator('.graph-scrub');
    await page.evaluate(() => document.fonts.ready);
    const { x, y } = await surface.boundingBox();
    const beforeHover = await page.locator('#course-sections').boundingBox();
    await page.mouse.move(x + fiveMinuteX + 1, y + 120);
    await expect(readout).toBeVisible();
    await expect(readout).toHaveText(/09:05, P1 Y4\+ \+5 min, 7 of 20 taken, Fall 2025 6/);
    await expect(readout).not.toContainText(/Drop|Close/);
    expect(await page.locator('#course-sections').boundingBox()).toEqual(beforeHover);
    // Playwright treats the vertical SVG line's zero-width box as hidden.
    await expect(scrubLine).toHaveCSS('stroke', await surface.evaluate(svg => getComputedStyle(svg).fill));
    await expect(scrubLine).toHaveCSS('stroke-width', '1px');
    await page.mouse.move(x + dropX + 0.25 * columnWidth, y + 120);
    await expect(readout).toContainText('P3 ALL');
    await expect(readout).not.toContainText(/Drop|Close/);
    await graph.getByRole('heading').hover();
    await expect(readout).toBeHidden();
    await expect(scrubLine).toHaveCount(0);

    await surface.focus();
    await page.keyboard.press('ArrowRight');
    await expect(readout).toHaveText(/09:00, P1 Y4\+, 6 of 20 taken, Fall 2025 6/);
    await page.keyboard.press('ArrowRight');
    await expect(readout).toHaveText(/11:00, P1 Y3, 7 of 20 taken/);
    await page.keyboard.press('ArrowLeft');
    await expect(readout).toContainText('P1 Y4+');
    await page.keyboard.press('Escape');
    await expect(readout).toBeHidden();
    await expect(scrubLine).toHaveCount(0);
});

test('Professors who did not teach the course in the prior term have a dash and an explanation', async ({ page }) => {
    await page.goto('/courses/fall-2026/kaz-368/');
    const table = page.getByRole('table', { name: /^Professors/ });
    const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'New Instructor' }) });
    await expect(row.getByRole('cell', { name: '—', exact: true }))
        .toHaveAttribute('title', "Didn't teach it in Fall 2025");
    await expect(table.locator('caption')).toContainText("— didn't teach it in Fall 2025");
    await expect(table.getByRole('cell', { name: 'new', exact: true })).toHaveCount(0);
});

test('Course handles a missing comparison type or course detail', async ({ page }) => {
    const pointerPath = '/data/fall-2025/manifest.json';
    const pointer = readSiteJson(pointerPath.slice(1));
    const reference = pointer.currentManifest.departments.MATH;
    const manifestUrl = new URL(pointer.current, new URL(pointerPath, 'http://seatwatch.test'));
    const blobPath = new URL(reference.url, manifestUrl).pathname;
    const detail = readSiteJson(blobPath.slice(1));
    const course = detail.courses['MATH 161'];
    for (const code of ['1L', '3L']) {
        delete course.sections[code];
        delete course.sectionHistory[code];
    }
    function updatePayload() {
        const body = JSON.stringify(detail);
        reference.sha256 = createHash('sha256').update(body).digest('hex');
        reference.bytes = Buffer.byteLength(body);
        return body;
    }
    let body = updatePayload();
    await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
    await page.route(`**${blobPath}`, route => route.fulfill({ body, contentType: 'application/json' }));
    await page.goto(courseRoute);
    const graph = page.locator('#course-graph');
    await expect(graph.locator('.graph-previous').first()).toBeVisible();
    await graph.getByRole('button', { name: 'Lec' }).click();
    await expect(graph.locator('.graph-previous')).toHaveCount(0);
    await expect(graph.locator('.graph-legend > span')).toHaveText(['Taken', 'Capacity']);
    await graph.getByRole('button', { name: 'Rec' }).click();
    await expect(graph.locator('.graph-previous').first()).toBeVisible();
    delete detail.courses['MATH 161'];
    body = updatePayload();
    await page.reload();
    await expect(page.locator('.heat-other-term')).toHaveText('Not offered in Fall 2025');
    await expect(graph.locator('.graph-legend > span')).toHaveText(['Taken', 'Capacity']);
    await expect(page.locator('#course-professors')).toHaveCount(0);
});

test('Course term, Watch and sort controls preserve their selected state', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(courseRoute);
    const terms = page.getByRole('group', { name: 'Term', exact: true });
    await expect(terms.getByRole('button')).toHaveText(['Fall 2025', 'Fall 2026']);
    await expect(terms.getByRole('button', { name: 'Fall 2026' })).toHaveAttribute('aria-pressed', 'true');
    const watch = page.getByRole('button', { name: 'Watch MATH 161', exact: true });
    await expect(watch).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#course-graph [role="img"]')).toBeVisible();
    const focusable = await page.locator('main :is(a, button, select, summary, [tabindex="0"]):visible').count();
    const visited = new Set();
    for (let step = 0; step < focusable + 10 && visited.size < focusable; step++) {
        await page.keyboard.press('Tab');
        const focused = await page.evaluate(() => {
            const node = document.activeElement;
            if (!node.closest('main')) return null;
            const index = [...document.querySelectorAll('main *')].indexOf(node);
            const { outlineWidth, outlineColor } = getComputedStyle(node);
            return { index, outlineWidth, outlineColor };
        });
        if (focused) {
            expect(focused.outlineWidth).toBe('2px');
            expect(focused.outlineColor).toBe('oklch(0.195 0 0)');
            visited.add(focused.index);
        }
    }
    expect(visited.size).toBe(focusable);
    await watch.click();
    await expect(page.getByRole('button', { name: 'Watching MATH 161' })).toHaveAttribute('aria-pressed', 'true');

    const table = page.getByRole('table', { name: 'Sections now' });
    const active = table.locator('th[aria-sort]');
    await expect(active).toHaveAttribute('aria-sort', 'ascending');
    await expect(table.locator('tbody th')).toHaveText(['1L', '3L', '1R']);
    await table.getByRole('button', { name: 'Left', exact: true }).click();
    const sectionSort = table.getByRole('button', { name: 'Sec', exact: true });
    await sectionSort.focus();
    await page.keyboard.press('Enter');
    await expect(sectionSort).toBeFocused();
    await expect(sectionSort).toHaveCSS('outline-width', '2px');
    await expect(sectionSort).toHaveCSS('outline-color', 'oklch(0.195 0 0)');
    await expect(sectionSort.locator('..')).toHaveAttribute('aria-sort', 'ascending');
    await expect(active).toHaveCount(1);
    await expect(page.locator('#status')).toHaveText('Sorted by Section, ascending, 3 rows');
    await expect(table.locator('tbody th')).toHaveText(['1L', '3L', '1R']);
    await expect(page.getByRole('group', { name: 'Sort sections' })).toHaveCount(0);
    expect(await page.locator('*').evaluateAll(nodes => (
        nodes.every(node => getComputedStyle(node).transitionDuration === '0s')
    ))).toBe(true);

    await terms.getByRole('button', { name: 'Fall 2025' }).click();
    await expect(page).toHaveURL(`${courseRoute}?term=fall-2025`);
    await expect(terms.getByRole('button', { name: 'Fall 2025' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Sections at end of term' })).toBeVisible();
    const past = page.getByRole('region', { name: 'Seats taken by slot' });
    await expect(past.locator('.graph-legend > span')).toHaveText(['Taken', 'Capacity']);
    await expect(past.locator('.graph-previous')).toHaveCount(0);
    await expect(past.locator('.graph-milestone-label')).toHaveText(fixtureSlotNames);
    await expect(page.locator('#course-professors')).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Seats left at each slot, Fall 2025' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Heatmap term' })).toHaveCount(0);
    await expect(page.locator('.kf').filter({ hasText: 'Seats left' })).toContainText(/of \d+ at end/);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Sections now' })).toBeVisible();
    const watching = page.getByRole('button', { name: 'Watching MATH 161' });
    await expect(watching).toHaveAttribute('aria-pressed', 'true');
    await watching.click();
    await expect(watch).toHaveAttribute('aria-pressed', 'false');
});

async function routeFixtureBlob(page, reference, url, payload) {
    const body = JSON.stringify(payload);
    Object.assign(reference, { bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex') });
    await page.route(`**${url}`, route => route.fulfill({ body, contentType: 'application/json' }));
}

async function routeFixturePriorities(page, { forecast = false, full = false, live = false, tags = false } = {}) {
    const pointerPath = `/data/${semester}/manifest.json`;
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifest = pointer.currentManifest;
    const fetchedAt = '2026-08-01T09:00:00+05:00';
    const priorities = {
        schemaVersion: 1, semester: manifest.semester, fetchedAt,
        programs: { SCAI: ['Computer Science', 'Robotics Engineering'], SSH: ['Physics'] },
        rules: [
            { school: 'SCAI', major: 'Computer Science', year: 3, undeclared: false },
            { school: 'SSH', major: null, year: null, undeclared: false },
        ],
        courses: {
            'MATH 161': {
                permission: false, tiers: [[], [0], [], []],
                rawTiers: ['', '3 year UG SCAI Computer Science', '', ''],
            },
            'KAZ 368': { permission: true, tiers: [[], [], [], []], rawTiers: ['Permission only', '', '', ''] },
            'ANT 101': { permission: false, tiers: [[1], [], [], []], rawTiers: ['SSH', '', '', ''] },
        },
    };
    const url = '/data/blobs/fixture-priorities.json';
    manifest.priorities = { schemaVersion: 1, url };
    if (tags) {
        const tagsUrl = '/data/blobs/fixture-tags.json';
        manifest.tags = { schemaVersion: 1, url: tagsUrl };
        await routeFixtureBlob(page, manifest.tags, tagsUrl, {
            schemaVersion: 1, semester: manifest.semester,
            profileYears: [2026, 2025, null, null, null],
            profileMap: {
                2026: { 'Computer Science': 'Computer Science' },
                2025: { Physics: 'Physics' },
            },
            programs: {
                2026: { 'Computer Science': { tags: ['Tech elective'], courses: { 'MATH 161': [0] } } },
                2025: { Physics: { tags: ['NatSci elective'], courses: { 'PHYS 101': [0] } } },
            },
        });
    }
    if (forecast || live) {
        const builtAt = '2026-08-01T10:00:00+05:00';
        priorities.courses['KAZ 100'] = priorities.courses['MATH 161'];
        const forecastUrl = '/data/blobs/fixture-forecast.json';
        manifest.forecast = { schemaVersion: 1, url: forecastUrl };
        const open = { p: Array(8).fill(0.1), reasons: [] };
        const likelyFull = {
            p: [0.1, 0.2, 0.3, 0.55, 0.8, 0.8, 0.85, 0.9],
            reasons: [{ code: 'history', term: 'Fall 2025', match: 'instructor', prof: 'Test Instructor', fullBy: 'P2 Y4+' }],
        };
        const record = sections => ({ permission: false, changed: false, p1: [10, 0, 0, 0], p2: [0, 0, 0, 0], sections });
        await routeFixtureBlob(page, manifest.forecast, forecastUrl, {
            schemaVersion: 1, semester: manifest.semester, builtAt, model: 'v8',
            thresholds: { 1: [0.15, null], 2: [0.2, 0.7], 3: [0.2, 0.7], fillsBy: 0.5 },
            slots: ['P1 Y3', 'P1 Y2', 'P1 Y1', 'P2 Y4+', 'P2 Y3', 'P2 Y2', 'P2 Y1', 'P3'], programs: {},
            courses: {
                'MATH 161': { ...record({ '1L': likelyFull, '1R': likelyFull, '3L': open }), tiersChanged: true },
                'KAZ 100': record({ '001': open }),
                'KAZ 368': { ...record({ '001': open }), permission: true },
                'ANT 101': record({ '001': likelyFull }),
                'ANT 233': record({ '001': likelyFull }),
            },
        });
        if (live) {
            const liveUrl = '/data/blobs/fixture-forecast-live.json';
            manifest.forecastLive = { schemaVersion: 1, url: liveUrl };
            await routeFixtureBlob(page, manifest.forecastLive, liveUrl, {
                schemaVersion: 1,
                semester: manifest.semester,
                forecastBuiltAt: builtAt,
                asOf: { slot: 'P1 Y4+', snapshotAt: '2026-08-05T09:30:00+05:00' },
                courses: {
                    'MATH 161': {
                        '1R': { fill: 0.47, sibFull: 0, siblings: 1, p: { 'P2 Y4+': 0.08, 'P2 Y3': 0.1 } },
                    },
                },
            });
        }
    }
    if (full) {
        const manifestUrl = new URL(pointer.current, `http://seatwatch.test${pointerPath}`);
        const department = manifest.departments.MATH;
        const detailUrl = new URL(department.url, manifestUrl).pathname;
        const detail = readSiteJson(detailUrl.slice(1));
        const section = detail.courses['MATH 161'].sections['1R'];
        section.currentEnrollment = section.currentCapacity;
        await routeFixtureBlob(page, department, detailUrl, detail);

        const summaryUrl = new URL(manifest.summary.url, manifestUrl).pathname;
        const summary = readSiteJson(summaryUrl.slice(1));
        const course = summary.courses['MATH 161'];
        // The published course row packs enrolled, capacity and left at indices 7–9.
        course.splice(7, 3, course[8], course[8], 0);
        await routeFixtureBlob(page, manifest.summary, summaryUrl, summary);
    }
    await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
    await routeFixtureBlob(page, manifest.priorities, url, priorities);
}

test('Counts as follows the profile and lets readers browse a different handbook', async ({ page }) => {
    await routeFixturePriorities(page, { tags: true });
    const chipRow = page.locator('#course-handbook-tags');
    await page.goto(courseRoute);
    await expect(chipRow).toBeHidden();

    await page.goto(`${overviewRoute}courses/`);
    const filter = page.getByLabel('Counts as', { exact: true });
    const advanced = page.locator('.more-filters > summary');
    const reveal = async () => {
        await expect(page.locator('#courses-body')).toBeVisible();
        if (await advanced.isVisible()) await advanced.click();
    };
    await reveal();
    await expect(filter).toBeVisible();
    await expect(filter).toHaveAttribute('placeholder', 'Set your year and major');
    await page.getByRole('button', { name: 'Set profile…' }).click();
    const dialog = page.locator('#profile .profile-body');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Year' }).selectOption('1');
    await dialog.getByRole('combobox', { name: 'Major' }).selectOption({ label: 'Computer Science' });
    await dialog.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByRole('button', { name: 'Other program…' })).toBeFocused();

    const courseLinks = page.locator('[data-course-row] .course-code');
    await filter.fill('Tech elective');
    await filter.press('Enter');
    await expect(courseLinks).toHaveText(['MATH 161']);
    await expect(page).toHaveURL(/\?tag=Tech\+elective$/);
    await page.reload();
    await expect(page.locator('.active-filters')).toContainText('Counts as Tech elective');
    await expect(courseLinks).toHaveText(['MATH 161']);
    await courseLinks.first().click();
    await expect(chipRow).toBeVisible();
    await expect(chipRow.getByText('Tech elective', { exact: true })).toBeVisible();

    await page.goto(`${overviewRoute}courses/`);
    await reveal();
    await page.getByRole('button', { name: 'Other program…' }).click();
    const browse = page.getByRole('dialog', { name: 'Browse another program' });
    await browse.getByRole('combobox', { name: 'Entry year' }).selectOption('2025');
    await browse.getByRole('combobox', { name: 'Program' }).selectOption('Physics');
    await browse.getByRole('button', { name: 'Apply' }).click();
    await filter.fill('NatSci elective');
    await filter.press('Enter');
    await expect(courseLinks).toHaveText(['PHYS 101']);
    await page.reload();
    await expect(page.locator('.active-filters')).toContainText('Counts as NatSci elective');
    await expect(courseLinks).toHaveText(['PHYS 101']);
    await expect(page.locator('#profile > summary')).toBeVisible();
    await courseLinks.first().click();
    await expect(page.locator('#course-tag .tag')).toBeVisible();
    await expect(chipRow).toBeHidden();
});

test('Profile, course registration and overrides work across the Course and Courses pages', async ({ page }) => {
    await routeFixturePriorities(page);
    await page.clock.setFixedTime(new Date(clocks.before));
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    const strip = page.locator('.registration-strip');
    const profileButton = page.locator('#profile > summary');
    await expect(panel).toContainText('Set your year and major to see your slot');
    await expect(strip.locator('.slot-desktop [data-you]')).toHaveCount(0);
    await profileButton.click();
    await page.getByRole('button', { name: 'Set profile' }).click();
    const dialog = page.locator('#profile .profile-body');
    await expect(dialog.getByRole('combobox', { name: 'Year' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(profileButton).toBeFocused();

    await profileButton.click();
    await page.getByRole('button', { name: 'Set profile' }).click();
    await dialog.getByRole('combobox', { name: 'Year' }).selectOption('3');
    await dialog.getByRole('combobox', { name: 'Major' }).selectOption({ label: 'Computer Science' });
    await dialog.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.locator('#profile > summary')).toBeFocused();
    await expect(panel.locator('.register-slot')).toHaveText(/^P2 Y3 · .*11:00$/);
    await expect(panel.locator('.forecast-tag')).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'At your slot' })).toHaveCount(0);
    await expect(panel).toContainText('Why P2: 2nd priority — 3 year UG SCAI Computer Science');
    await expect(strip.locator('.slot-desktop [data-you]')).toContainText('You');
    const heatmap = page.locator('#course-heatmap');
    await expect(heatmap.locator('.heat-slot-header.heat-selected')).toHaveText('P2 Y3');

    await panel.getByText('Not right? Set your round').click();
    await panel.getByRole('button', { name: 'P1', exact: true }).click();
    await expect(panel).toContainText('set by you');
    await expect(panel.locator('.register-slot')).toHaveText(/^P1 Y3 · .*11:00$/);
    await expect(heatmap.locator('.heat-slot-header.heat-selected')).toHaveText('P1 Y3');
    await page.reload();
    await expect(panel).toContainText('set by you');

    const coursesRoute = `${overviewRoute}courses/`;
    await page.goto(coursesRoute);
    await expect(page.getByRole('button', { name: 'Likely open', exact: true })).toHaveCount(0);
    const math = page.locator('[data-course-row="MATH 161"]');
    await expect(math.locator('td.verdict-c')).toContainText('P1 Y3 ★');
    await page.goto(courseRoute);
    await panel.getByRole('button', { name: 'Reset' }).click();
    await expect(panel.locator('.register-slot')).toHaveText(/^P2 Y3 · .*11:00$/);
    await expect(panel.getByText('set by you')).toHaveCount(0);

    await page.getByRole('button', { name: 'Watch MATH 161', exact: true }).click();
    await page.goto(overviewRoute);
    await expect(page.getByRole('table', { name: 'Watched courses' }).locator('td.verdict-c')).toContainText('P2 Y3');
    await expect(page.locator('#watching .forecast-tag')).toHaveCount(0);

    await page.goto('/courses/fall-2026/kaz-368/');
    await expect(panel.getByRole('heading', { name: 'Permission only' })).toBeVisible();
    await page.goto('/courses/fall-2026/ant-101/');
    await expect(panel.getByRole('heading', { name: 'Not open to you' })).toBeVisible();
    await expect(panel.getByText('SSH', { exact: true })).toBeVisible();

    await page.goto(coursesRoute);
    await expect(math.locator('td.verdict-c')).toContainText('P2 Y3');
    await page.getByRole('button', { name: 'At your slot', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: 'At your slot' })).toHaveAttribute('aria-sort', 'ascending');
    const advanced = page.locator('.more-filters > summary');
    if (await advanced.isVisible()) await advanced.click();
    await page.getByRole('button', { name: 'Open to me' }).click();
    await expect(page).toHaveURL(/slot=open/);
    await expect(page.locator('[data-course-row="ANT 101"]')).toHaveCount(0);
    await expect(page.locator('[data-course-row="KAZ 368"] .verdict-c')).toHaveText('Permission only');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(math.locator('.phone-verdict')).toContainText('P2 Y3');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.goto(courseRoute);
    await expect(panel.locator('.register-slot')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.clock.setFixedTime(new Date(clocks.live));
    await page.reload();
    await expect(panel).toContainText(/opened .*11:00/);
    await page.clock.setFixedTime(new Date(clocks.ended));
    await page.reload();
    await expect(panel).toBeHidden();

    await page.goto('/courses/summer-2026/math-161/');
    await expect(page.locator('#profile > summary')).toBeVisible();
    await expect(strip.locator('.slot-text')).toContainText('Registration closed');
    await expect(panel).toBeHidden();
});

async function saveForecastProfile(page) {
    await page.addInitScript(() => {
        localStorage.setItem('seatwatch.profile', JSON.stringify({
            year: 3, school: 'SCAI', major: 'Computer Science', undeclared: false,
        }));
    });
    await page.clock.setFixedTime(new Date(clocks.before));
}

test('Forecast uses the reader slot, overrides, and the limiting section type', async ({ page }) => {
    await routeFixturePriorities(page, { forecast: true });
    await saveForecastProfile(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    const table = page.getByRole('table', { name: 'Sections now' });
    const section = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '1R', exact: true }) });
    await expect(panel.getByRole('heading', { name: 'Likely full' })).toBeVisible();
    await expect(panel.locator('.forecast-tag')).toHaveCount(1);
    await expect(panel.getByText('Usually fills by P2 Y4+ · often full by the time your slot opens')).toBeVisible();
    await expect(panel.getByRole('listitem')).toHaveText('Last Fall with Test Instructor: full by P2 Y4+');
    await expect(panel.getByText('Priority list updated since forecast — slot is current, forecast may lag')).toBeVisible();
    await panel.getByRole('link', { name: 'Forecast from 1 Aug' }).click();
    await expect(panel.getByText(/Round 1 caps at Risky/)).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'At your slot' })).toBeVisible();
    await expect(section.getByText('Likely full', { exact: true })).toBeVisible();
    await expect(section.getByText('Usually fills by P2 Y4+', { exact: true })).toBeVisible();

    await panel.getByText('Not right? Set your round').click();
    await panel.getByRole('button', { name: 'P1', exact: true }).click();
    await expect(panel.getByRole('heading', { name: 'Likely open' })).toBeVisible();
    await expect(section.getByText('Likely open', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Reset' }).click();
    await expect(panel.getByRole('heading', { name: 'Likely full' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    const left = await section.locator('.course-left').boundingBox();
    const tag = await section.getByText('Likely full', { exact: true }).boundingBox();
    expect(tag.y).toBeGreaterThanOrEqual(left.y + left.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.goto('/courses/fall-2026/kaz-368/');
    await expect(panel.getByRole('heading', { name: 'Permission only' })).toBeVisible();
    await page.goto('/courses/fall-2026/ant-101/');
    await expect(panel.getByRole('heading', { name: 'Not open to you' })).toBeVisible();
    await expect(panel.getByText(/Usually fills by/)).toHaveCount(0);
    await page.goto('/courses/fall-2026/ant-233/');
    await expect(panel.getByRole('heading', { name: 'Not in the priority list' })).toBeVisible();
    await expect(panel.getByText('Usually fills by P2 Y4+', { exact: true })).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(coursesRoute);
    await expect(page.locator('[data-course-row="MATH 161"] .verdict-c')).toContainText('Likely full');
    const likely = page.getByRole('button', { name: 'Likely open', exact: true });
    await likely.click();
    await expect(page).toHaveURL(/likely=1/);
    await expect(page.locator('tr[data-course-row]')).toHaveCount(1);
    await expect(page.locator('[data-course-row="KAZ 100"] .verdict-c')).toContainText('Likely open');
    await page.reload();
    await expect(likely).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('tr[data-course-row]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Watch KAZ 100', exact: true }).click();
    await page.goto(overviewRoute);
    const watching = page.locator('#watching');
    const watched = watching.getByRole('row').filter({ hasText: 'KAZ 100' });
    await expect(watched.getByText('Likely open', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(watching.getByRole('link', { name: 'Forecast from 1 Aug' })).toBeVisible();
});

test('Live forecasts update the verdict and source on Course, Courses and Watching', async ({ page }) => {
    await routeFixturePriorities(page, { live: true });
    await saveForecastProfile(page);
    await page.clock.setFixedTime(new Date('2026-08-05T10:00:00+05:00'));
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    const section = page.getByRole('table', { name: 'Sections now' }).getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: '1R', exact: true }) });
    await expect(panel.getByRole('heading', { name: 'Likely open' })).toBeVisible();
    await expect(panel.getByRole('listitem').first()).toHaveText('Now 47% full; 0 of 1 sections full');
    await expect(panel.getByRole('link', { name: 'Updated 5 Aug 09:30' })).toBeVisible();
    await expect(section.getByText('Likely open', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Watch MATH 161', exact: true }).click();
    await page.goto(`${overviewRoute}courses/?likely=1`);
    const math = page.locator('[data-course-row="MATH 161"] .verdict-c');
    await expect(math).toContainText('Likely open');
    await expect(page.getByRole('link', { name: 'Updated 5 Aug 09:30' })).toBeVisible();

    await page.goto(overviewRoute);
    const watching = page.locator('#watching');
    const watched = watching.getByRole('row').filter({ hasText: 'MATH 161' });
    await expect(watched.getByText('Likely open', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(watching.getByRole('link', { name: 'Updated 5 Aug 09:30' })).toBeVisible();
});

test('Current seats and opened slots take precedence over a forecast', async ({ page }) => {
    await routeFixturePriorities(page, { forecast: true, full: true });
    await saveForecastProfile(page);
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    const section = page.getByRole('table', { name: 'Sections now' }).getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: '1R', exact: true }) });
    await expect(panel.getByRole('heading', { name: 'Full', exact: true })).toBeVisible();
    await expect(panel.locator('.forecast-tag')).toHaveCount(0);
    await expect(section.getByText('Full', { exact: true })).toBeVisible();
    await expect(section.locator('.forecast-tag')).toHaveCount(0);

    await page.clock.setFixedTime(new Date(clocks.live));
    await page.reload();
    await expect(panel.getByRole('heading', { name: 'Your slot has opened' })).toBeVisible();
    await expect(panel.getByText('Full', { exact: true })).toBeVisible();
    await expect(page.locator('.course-forecast-cell .forecast-tag')).toHaveCount(0);
});

test('Courses and Course hide registration features without a priorities blob', async ({ page }) => {
    await page.goto(`${overviewRoute}courses/?slot=open`);
    await expect(page.getByRole('table', { name: 'Course results' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'At your slot' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'My slot' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Set your year and major' })).toHaveCount(0);
    await page.goto(courseRoute);
    await expect(page.getByRole('heading', { name: 'Sections now' })).toBeVisible();
    await expect(page.locator('#course-register')).toBeHidden();
});

test('Course heatmap outlines populated cells and labels slots before a section was offered', async ({ page }) => {
    const pointerPath = '/data/fall-2026/manifest.json';
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifestUrl = new URL(pointer.current, `http://seatwatch.test${pointerPath}`);
    const reference = pointer.currentManifest.departments.MATH;
    const blobPath = new URL(reference.url, manifestUrl).pathname;
    const detail = readSiteJson(blobPath.slice(1));
    const course = detail.courses['MATH 161'];
    const timestampIdx = detail.timestamps.findIndex(time => time.startsWith('2026-08-14'));
    expect(timestampIdx).toBeGreaterThan(0);
    course.sections['5L'] = { ...course.sections['1L'] };
    course.sectionHistory['5L'] = [[timestampIdx, ...course.sectionHistory['1L'].at(-1).slice(1)]];
    course.events.push({ eventType: 'section_added', sectionCode: '5L', timestampIdx });
    detail.changes.push({ course: 'MATH 161', section: '5L', kind: 'added', value: 20, t: timestampIdx });
    const body = JSON.stringify(detail);
    reference.sha256 = createHash('sha256').update(body).digest('hex');
    reference.bytes = Buffer.byteLength(body);
    await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
    await page.route(`**${blobPath}`, route => route.fulfill({ body, contentType: 'application/json' }));
    await page.goto(courseRoute);

    const heatmap = page.locator('#course-heatmap');
    const lateSection = heatmap.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '5L', exact: true }) });
    await heatmap.getByRole('button', { name: 'P1 Y4+', exact: true }).click();
    const early = lateSection.getByRole('cell', { name: 'not offered yet', exact: true }).first();
    await expect(early).toHaveText('—');
    await expect(early).toHaveCSS('outline-style', 'none');
    await expect(heatmap.locator('.heat-cell[data-column="0"].heat-selected').first()).toHaveCSS('outline-style', 'solid');
    await heatmap.getByRole('button', { name: 'P3 ALL', exact: true }).click();
    const marked = lateSection.locator('.heat-added');
    await expect(marked).toHaveCSS('outline-style', 'none');
    await expect(marked.getByRole('button')).toHaveAccessibleName(/not offered yet/);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(early).toHaveText('—');
    await expect(marked).toHaveCSS('outline-style', 'none');

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/courses/summer-2026/math-161/');
    await expect(heatmap.getByRole('button', { name: /Cap\+/ })).toHaveCount(0);
});

test('Course tables share headers and keep professors on one line at 1440 px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(courseRoute);
    const sections = page.getByRole('table', { name: 'Sections now' });
    const professors = page.getByRole('table', { name: /^Professors/ });
    expect(await professors.evaluate(table => table.scrollWidth - table.parentElement.clientWidth)).toBeLessThanOrEqual(0);
    const heatmap = page.locator('#heat-table');
    await sortEachColumn(page, sections, 7);
    await sortEachColumn(page, professors, 4);
    await sortEachColumn(page, heatmap, 2);
    for (const name of await page.locator('table.t :is(.table-professor, .course-professor-heading) .table-ellipsis').all()) {
        const lines = await name.evaluate(node => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getClientRects().length;
        });
        expect(lines).toBe(1);
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await sortEachColumn(page, sections, 5);
    await sortEachColumn(page, heatmap, 1);
});

test('Course reflows to sortable section rows on phone', async ({ page }) => {
    await page.goto(courseRoute);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'Sections now' })).toBeVisible();
    await expect(main.getByRole('group', { name: 'Sort sections' })).toHaveCount(0);
    await main.locator('#course-heatmap').getByRole('button', { name: 'P1 Y4+', exact: true }).click();
    for (const width of [320, 390, 768, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 844 });
        const geometry = await main.evaluate(element => {
            const box = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return {
                left: box.left + parseFloat(style.paddingLeft),
                right: box.right - parseFloat(style.paddingRight),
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
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(main.locator('.course-phone-caption')).toHaveText('Left');
    await expect(main.locator('.course-phone-caption')).toBeVisible();
    await expect(main.locator('.course-table').getByRole('columnheader')).toHaveCount(5);
    await expect(main.locator('.course-sort')).toHaveCount(0);
    await expect(main.locator('.course-table thead th').first()).toHaveAttribute('aria-sort', 'ascending');
    await expect(main.locator('#course-graph')).toBeHidden();
    await expect(main.locator('.kf:visible dt')).toHaveText(['Sections', 'Seats left']);
    await expect(main.locator('.course-table tbody tr').first()).toHaveCSS('display', 'grid');
    await expect(main.locator('#changes > summary')).toBeVisible();
    const heatmap = main.locator('#course-heatmap');
    await expect(heatmap.locator('#heat-title')).toHaveText(/Seats left at each slot/, { useInnerText: true });
    await expect(heatmap.getByRole('toolbar')).toHaveCount(0);
    await expect(heatmap.getByRole('button', { name: 'Professor' })).toBeHidden();
    await expect(heatmap.getByRole('columnheader')).toHaveCount(fixtureMilestoneNames.length + 1);
    const slotHeader = await heatmap.locator('thead [data-column="0"]').boundingBox();
    const slotCell = await heatmap.locator('tbody [data-column="0"]').first().boundingBox();
    expect(slotHeader.x).toBeCloseTo(slotCell.x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await expect(heatmap.getByRole('button', { name: 'Sec', exact: true })).toBeVisible();
    await expect(heatmap.getByRole('complementary')).toBeVisible();
    await expect(heatmap.locator('.heat-slot-header.heat-selected')).toHaveText('P1 Y4+');
    await expect(heatmap.locator('.heat-legend:visible li')).toHaveText(['new professor', 'seats added', 'seats cut']);
    await expect(main.locator('#course-professors')).toBeHidden();
    await main.locator('.course-table').getByRole('button', { name: 'Left', exact: true }).click();
    const left = await main.locator('.course-left').evaluateAll(cells => cells.map(cell => Number(cell.dataset.value)));
    expect(left).toEqual(left.toSorted((a, b) => b - a));
    for (const control of await main.locator('.course-actions button').all()) {
        expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
});

test('slot strip keeps each time on one line at tablet width', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto(courseRoute);
    await page.locator('.slot-toggle summary').click();
    const times = page.locator('.slot-time:visible');
    await expect(times.first()).toBeVisible();
    const tallest = await times.evaluateAll(nodes => Math.max(...nodes.map(node => node.getBoundingClientRect().height)));
    expect(tallest).toBeLessThan(40);
});

test('Course handles absent terms and load errors', async ({ page }) => {
    await page.goto('/courses/spring-2026/math-161/');
    await expect(page.getByRole('group', { name: 'Term', exact: true }).getByRole('button')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Sections at end of term' })).toBeVisible();
    await expect(page.locator('.graph-legend > span')).toHaveText(['Taken', 'Capacity']);
    await expect(page.getByRole('table', { name: 'Seats left at each slot, Spring 2026' })).toBeVisible();
    await expect(page.locator('.heat-other-term')).toBeHidden();
    await expect(page.locator('#course-professors')).toHaveCount(0);

    await page.goto('/courses/fall-2026/ant-233/');
    await expect(page.locator('.graph-legend > span')).toHaveText(['Taken', 'Capacity']);
    await expect(page.getByRole('group', { name: 'Section type' })).toHaveCount(0);
    await expect(page.locator('.heat-other-term')).toHaveText('Not offered in Fall 2025');
    await expect(page.locator('#course-professors')).toHaveCount(0);

    await page.goto('/courses/fall-2026/ant-233/?term=fall-2025');
    await expect(page.locator('#course-unavailable')).toContainText("ANT 233 isn't offered in Fall 2025.");
    await expect(page.locator('#course-unavailable a')).toHaveAttribute('href', '/semesters/fall-2025/courses/');

    await page.route('**/data/fall-2026/manifest.json', route => route.abort());
    await page.goto(courseRoute);
    await expect(page.locator('#status')).toHaveText('Fall 2026. Registration data could not load.');
    await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('Course uses classified chips and keeps removed rows after live rows', async ({ page }) => {
    const pointerPath = '/data/fall-2026/manifest.json';
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifest = pointer.currentManifest;
    const manifestUrl = new URL(pointer.current, new URL(pointerPath, 'http://seatwatch.test'));
    const { MATH: reference } = manifest.departments;
    const blobPath = new URL(reference.url, manifestUrl).pathname;
    const detail = readSiteJson(blobPath.slice(1));
    const course = detail.courses['MATH 161'];
    const removedAt = detail.timestamps.length - 1;
    detail.extraChangeTimestamps = ['2026-08-14 09:04:00'];
    detail.changes = [
        { course: 'MATH 161', section: '1L', t: removedAt, kind: 'profReplaced', old: 'Former Professor', new: 'Test Instructor' },
        { course: 'MATH 161', section: '1L', t: removedAt, kind: 'capRaised', value: 1 },
        { course: 'MATH 161', section: '1L', t: removedAt, kind: 'capCut', value: -2 },
        { course: 'MATH 161', section: '1R', t: removedAt, kind: 'removed', value: -20 },
        { course: 'MATH 161', section: '1L', t: 0, kind: 'capRaised', value: 1 },
        { course: 'MATH 161', section: '3L', t: removedAt, kind: 'capRaised', value: 5 },
        { course: 'MATH 161', section: '3L', t: detail.timestamps.length, kind: 'filled' },
    ];
    delete course.sections['1R'];
    await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
    await page.route(`**${blobPath}`, route => {
        const body = JSON.stringify(detail);
        return route.fulfill({ body, contentType: 'application/json' });
    });
    function updateBlobReference() {
        const body = JSON.stringify(detail);
        reference.sha256 = createHash('sha256').update(body).digest('hex');
        reference.bytes = Buffer.byteLength(body);
    }
    updateBlobReference();
    await page.goto(courseRoute);
    const firstLecture = page.locator('.course-table').getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: '1L', exact: true }) });
    await expect(firstLecture.locator('.chg')).toHaveCount(3);
    await expect(firstLecture.locator('s')).toHaveText('Former Professor');
    const more = firstLecture.getByRole('link', { name: '+1 more for section 1L' });
    await expect(more).toHaveAttribute('href', '#changes-1L');
    const history = page.locator('#changes');
    const marked = page.locator('#course-heatmap').getByRole('button', { name: /^1L, P3 ALL, Fall 2026/ });
    await marked.hover();
    await expect(page.locator('.heat-event')).toContainText('New professor, Test Instructor, was Former Professor');
    await page.locator('#heat-title').hover();
    await expect(page.locator('.heat-event')).toHaveText('Hover a marked cell for the event.');
    await marked.focus();
    await expect(page.locator('.heat-event')).toContainText('Cut −2');
    await expect(history).toHaveJSProperty('open', false);
    await more.click();
    await expect(page).toHaveURL(`${courseRoute}#changes-1L`);
    await expect(history).toHaveJSProperty('open', true);
    await expect(history.locator('#changes-1L')).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(courseRoute);
    await history.evaluate(details => { details.open = false; });
    await page.goForward();
    await expect(page).toHaveURL(`${courseRoute}#changes-1L`);
    await expect(history).toHaveJSProperty('open', true);
    await expect(history.locator('#changes-1L')).toBeFocused();
    await expect(history.locator('ol')).toHaveCount(2);
    const slotChanges = history.getByRole('list', { name: 'P3 ALL', exact: true });
    await expect(history.locator('ol').last()).toHaveAccessibleName('Before P1');
    await expect(history.getByRole('listitem')).toHaveCount(7);
    const raised = slotChanges.getByRole('listitem').filter({ hasText: /3L\s*Raised \+5/ });
    await expect(raised.locator('time')).toHaveText('Thu 20 Aug 12:00');
    const filled = slotChanges.getByRole('listitem').filter({ hasText: /3L\s*filled/ });
    await expect(filled.locator('time')).toHaveText('+4 min');
    await expect(history.locator('#changes-1L')).toContainText('New professor');
    await expect(history.locator('s')).toHaveText('Former Professor');
    await page.reload();
    await expect(history.locator('#changes-1L')).toBeInViewport();
    const lastSection = page.locator('.course-table tbody tr').last();
    await expect(lastSection).toContainText('1R');
    await expect(lastSection).toContainText('−20');

    delete course.sections['1L'];
    delete course.sections['3L'];
    detail.changes.splice(5);
    const finalRemoval = removedAt - 1;
    for (const change of detail.changes) {
        if (change.t === removedAt) change.t = finalRemoval;
    }
    detail.changes.push(...['1L', '3L'].map(section => ({
        course: 'MATH 161', section, t: finalRemoval, kind: 'removed', value: -20,
    })));
    updateBlobReference();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Gone');
    const seatsLeft = page.locator('.kf').filter({ hasText: 'Seats left' });
    await expect(seatsLeft.locator('.display')).toHaveText('0');
    await expect(seatsLeft.locator('small')).toHaveText('all sections removed');
    const graph = page.locator('#course-graph');
    await expect(graph.locator('.graph-event-label')).toHaveText(['+1', '6 changes']);
    const end = await graph.locator('.graph-now').getAttribute('x1');
    await expect(graph.locator('.graph-event-line').last()).toHaveAttribute('x1', end);

    await page.clock.setFixedTime(new Date(clocks.ended));
    await page.reload();
    await expect(history.locator('ol').first()).toHaveAccessibleName('P3 ALL');
    await expect(history.locator('ol').last()).toHaveAccessibleName('Before P1');
    await expect(graph.locator('.graph-event-label')).toHaveText(['+1', '6 changes']);
    await expect(graph.locator('.graph-now-label')).toHaveText('End');
});

const coursesRoute = '/semesters/fall-2026/courses/';

test('Drop has a recap window and Close stays pending in the course heatmap', async ({ page }) => {
    const pointerPath = `/data/${semester}/manifest.json`;
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifestUrl = new URL(pointer.current, new URL(pointerPath, 'http://seatwatch.test'));
    const reference = pointer.currentManifest.summary;
    const summaryPath = new URL(reference.url, manifestUrl).pathname;
    const summary = readSiteJson(summaryPath.slice(1));
    const drop = summary.milestones.find(milestone => milestone.label === 'Drop');
    drop.time = '2026-08-14T10:00:00+05:00';
    summary.slotRecap.at(-1).taken = 25;
    summary.slotRecap.push({ slotIndex: summary.slotRecap.length, taken: 25, filled: 0, seatsLeftDelta: -25 });
    for (const department of Object.values(summary.departments)) department.spark.push(department.spark.at(-1));
    const body = JSON.stringify(summary);
    reference.bytes = Buffer.byteLength(body);
    reference.sha256 = createHash('sha256').update(body).digest('hex');
    await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
    await page.route(`**${summaryPath}`, route => route.fulfill({ body, contentType: 'application/json' }));

    await page.goto(overviewRoute);
    const recap = page.getByRole('table', { name: 'Slots so far' });
    const dropRow = recap.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^Drop/ }) });
    await expect(dropRow.locator('[aria-current=step]')).toBeVisible();
    await expect(dropRow.getByRole('cell')).toHaveText(['−25', '0']);
    await expect(recap.getByRole('rowheader', { name: /^Close/ })).toHaveCount(0);

    await page.goto(courseRoute);
    const heatmap = page.locator('#course-heatmap');
    await expect(heatmap.locator('.heat-slot-header').nth(-2)).toHaveText('Drop');
    await expect(heatmap.locator('.heat-slot-header').last()).toHaveText('Close');
    await expect(heatmap.getByRole('heading', { name: 'At Drop' })).toBeVisible();
    const current = heatmap.locator('tbody').last();
    await expect(current.locator('.heat-count').nth(-2)).toHaveText(/^\d+\/\d+$/);
    await expect(current.locator('.heat-count').last()).toBeEmpty();
    await expect(current.locator('.heat-cell[data-column="10"]').first()).toBeEmpty();
});

for (const width of [390, 1440]) {
    for (const colorScheme of ['light', 'dark']) {
        test(`centres title rows and badge labels at ${width}px in ${colorScheme}`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await page.emulateMedia({ colorScheme });
            await page.goto(coursesRoute);
            await page.getByRole('button', { name: 'Watch MATH 161' }).click();
            await page.evaluate(() => document.fonts.ready);
            await expect(page.locator('#courses-terms button:visible')).toHaveText(['Summer 2026', 'Fall 2026']);
            await expectAlignedTitleRows(page);
            if (width === 1440) {
                await expect(page.locator('#courses-terms')).toBeVisible();
            }
            const courseBadge = page.locator('[data-course-row] .kit-tag:visible').first();
            await expect(courseBadge).toHaveCSS('font-weight', '600');

            await page.goto(overviewRoute);
            const watchingBadge = page.locator('#watching .kit-tag:visible').first();
            await expect(watchingBadge).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            await expectAlignedTitleRows(page);
            await expect(watchingBadge).toHaveCSS('font-weight', '600');

            // A longer course name exercises the space reserved for desktop controls.
            await page.goto('/courses/fall-2026/kaz-368/');
            const title = page.locator('.course-title-row h1');
            const actions = page.locator('.course-actions');
            const badge = title.locator('.tag');
            await expect(badge).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            await expectAlignedTitleRows(page);
            if (width === 1440) {
                await expectCentred(title, actions);
                await expectCentred(title.locator('#course-title'), badge);
            } else {
                const [titleBox, actionBox] = await Promise.all([title.boundingBox(), actions.boundingBox()]);
                expect(actionBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
            }
            await expectCentred(actions.locator('.course-terms'), actions.locator('#course-watch button'));
            await expectCentred(badge, badge.locator('span'));

            await page.goto('/404.html');
            await expect(page.locator('main h1')).toHaveText(['Page not found']);
            await expect(page.locator('main .h2, main .tag')).toHaveCount(0);
        });
    }
}

test.describe('Courses redesign', () => {
    for (const [state, time] of Object.entries(clocks)) {
        test(`matches the Courses block order and copy in ${state}`, async ({ page }) => {
            await page.clock.setFixedTime(new Date(time));
            await page.setViewportSize({ width: 1280, height: 900 });
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            page.on('console', message => {
                if (message.type() === 'error') errors.push(message.text());
            });
            expect((await page.goto(coursesRoute))?.ok()).toBe(true);
            const main = page.getByRole('main');
            await expect(page.locator('.registration-strip')).toHaveAttribute('data-term-state', state);
            await expect(page.locator('h1')).toHaveText(['Courses']);
            expect(await main.locator(':scope > :visible').evaluateAll(blocks => blocks.map(block => block.id)))
                .toEqual(['', 'courses-body']);
            await expect(main.getByRole('heading', { level: 2 })).toHaveText(/^\d+ courses$/);
            await expect(main.locator('#results .section-caption')).toContainText(state === 'ended' ? 'with seats at close' : 'with seats');
            const headers = main.getByRole('columnheader');
            await expect(headers).toHaveText([
                'Course↑', 'Seats left↑', ...(state === 'live' ? ['In P3 ALL↑'] : []),
                'Sections↑', ...(state !== 'before' ? ['Seats taken↑'] : []),
                ...(state === 'ended' ? ['Full by↑'] : []), 'Watch↑',
            ]);
            await expect(main.getByRole('navigation', { name: 'Departments' }).getByRole('button').first())
                .toHaveAttribute('aria-pressed', 'true');
            expect(errors).toEqual([]);
        });
    }

    test('filters and sorts courses, restores URL state, and resets the slot sort on term change', async ({ page }) => {
        await page.goto(coursesRoute);
        const rows = page.locator('[data-course-row]');
        const filter = page.getByRole('searchbox', { name: 'Filter course results' });
        await filter.fill('fixture');
        await expect(page).toHaveURL(/q=fixture/);
        await expect(rows.first()).toBeVisible();
        const filteredCount = await rows.count();
        await page.getByRole('checkbox', { name: 'With seats' }).check();
        await expect(page).toHaveURL(/seats=1/);
        expect(await rows.count()).toBeLessThan(filteredCount);
        await page.getByRole('button', { name: '500+', exact: true }).click();
        await expect(page).toHaveURL(/level=500/);
        await expect(page.getByRole('heading', { level: 2 })).toHaveText('0 courses');
        const anyLevel = page.getByRole('group', { name: 'Level' }).getByRole('button', { name: 'Any' });
        await anyLevel.click();
        await expect(anyLevel).toHaveAttribute('aria-pressed', 'true');
        expect(new URL(page.url()).searchParams.has('level')).toBe(false);
        await expect(rows.first()).toBeVisible();
        await page.getByRole('button', { name: 'Clear filters' }).click();
        await expect(filter).toBeFocused();
        await expect(page).toHaveURL(coursesRoute);

        await page.getByRole('navigation', { name: 'Departments' }).getByRole('button', { name: /^MATH / }).click();
        await expect(page).toHaveURL(/d=MATH/);
        await expect(page.getByRole('heading', { level: 2 })).toHaveText('1 course in Mathematics');
        await page.reload();
        await expect(page.getByRole('heading', { level: 2 })).toHaveText('1 course in Mathematics');
        await page.getByRole('navigation', { name: 'Departments' }).getByRole('button').first().click();

        const left = page.getByRole('columnheader', { name: 'Seats left', exact: true });
        const before = await page.locator('[data-course-row="MATH 161"]').elementHandle();
        await left.getByRole('button').focus();
        await page.keyboard.press('Enter');
        await expect(left).toHaveAttribute('aria-sort', 'descending');
        await expect(left.getByRole('button')).toBeFocused();
        await expect(page.locator('#status')).toContainText('Sorted by Seats left, descending');
        expect(await before.evaluate(row => row === document.querySelector('[data-course-row="MATH 161"]'))).toBe(true);
        await expect(page.locator('.dept-row')).toHaveCount(0);

        await page.getByRole('button', { name: /In P3 ALL/ }).click();
        await expect(page).toHaveURL(/sort=gain/);
        await page.getByRole('group', { name: 'Term', exact: true }).getByRole('button', { name: 'Summer 2026' }).click();
        await expect(page).toHaveURL(/\?term=summer-2026$/);
        await expect(page.getByRole('columnheader', { name: 'Full by' })).toBeVisible();
        await expect(page.getByRole('columnheader', { name: 'Seats taken' })).toBeVisible();
        await expect(page.getByRole('columnheader', { name: 'Course', exact: true })).toHaveAttribute('aria-sort', 'ascending');
        await expect(page.getByRole('link', { name: /^MATH 161/ })).toHaveAttribute('href', '/courses/summer-2026/math-161/');
    });

    test('filters professor and capacity changes against the prior same-season term', async ({ page }) => {
        const pointerPath = '/data/fall-2025/manifest.json';
        const pointer = readSiteJson(pointerPath.slice(1));
        const manifestUrl = new URL(pointer.current, `http://seatwatch.test${pointerPath}`);
        const { summary, courseIndex } = pointer.currentManifest;
        const summaryPath = new URL(summary.url, manifestUrl).pathname;
        const indexPath = new URL(courseIndex.url, manifestUrl).pathname;
        const priorSummary = readSiteJson(summaryPath.slice(1));
        const priorIndex = readSiteJson(indexPath.slice(1));
        priorSummary.courses['MATH 161'][2] = ['Prior Instructor'];
        priorIndex.courses['MATH 161'][0][0][3] += 10;
        await routeFixtureBlob(page, summary, summaryPath, priorSummary);
        await routeFixtureBlob(page, courseIndex, indexPath, priorIndex);
        await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));

        await page.goto(`${coursesRoute}?q=MATH+161`);
        await expect(page.locator('#courses-table')).toBeVisible();
        const advanced = page.locator('.more-filters > summary');
        if (await advanced.isVisible()) await advanced.click();
        await expect(page.getByText('Professor and capacity changes compare Fall 2026 with Fall 2025.')).toBeVisible();
        await page.getByRole('checkbox', { name: 'New professor' }).check();
        await page.getByRole('button', { name: 'Fewer seats', exact: true }).click();
        await expect(page).toHaveURL(/newProfessor=1&capacity=fewer/);
        await expect(page.locator('[data-course-row]')).toHaveCount(1);
        await expect(page.locator('[data-course-row="MATH 161"]')).toBeVisible();
        await page.getByRole('button', { name: 'More seats', exact: true }).click();
        await expect(page).toHaveURL(/capacity=fewer&capacity=more/);
        await page.reload();
        await expect(page.locator('[data-course-row="MATH 161"]')).toBeVisible();
        if (await advanced.isVisible()) await advanced.click();
        await page.getByRole('button', { name: 'Fewer seats', exact: true }).click();
        await expect(page.locator('#courses-empty')).toContainText('No courses match “MATH 161”.');
    });

    test('each Courses column sorts before pagination and exposes its direction', async ({ page }) => {
        await page.goto(coursesRoute);
        await sortEachColumn(page, page.locator('#courses-table'), 6);
    });

    test('header search opens an exact course or reaches the Courses empty state', async ({ page }) => {
        await page.goto(overviewRoute);
        const search = page.getByRole('combobox', { name: 'Search courses' });
        await search.fill(' mAtH   161 ');
        await search.press('Enter');
        await expect(page).toHaveURL(/\/courses\/fall-2026\/math-161\//);

        await page.goto(overviewRoute);
        await search.fill('MATH 999');
        await search.press('Enter');
        await expect(page).toHaveURL(/\/semesters\/fall-2026\/courses\/\?q=MATH\+999/);
        await expect(page.locator('#courses-empty')).toContainText('No courses match “MATH 999”.');
        await expect(page.locator('#status')).toHaveText('No courses match “MATH 999”.');
    });

    test('maintains the shell margins and uses the phone row and department controls', async ({ page }) => {
        await page.goto(coursesRoute);
        await expect(page.getByRole('heading', { level: 2 })).toHaveText(/^\d+ courses$/);
        await expectShellMargins(page);
        await page.setViewportSize({ width: 390, height: 800 });
        const department = page.getByRole('combobox', { name: 'Department' });
        await page.locator('.all-filters > summary').click();
        await department.selectOption('MATH');
        await expect(page.getByRole('heading', { level: 2 })).toHaveText('1 course in Mathematics');
        await expect(page.locator('[data-course-row]').first()).toHaveCSS('display', 'grid');
        await expect(page.locator('[data-course-row] .hist').first()).toBeHidden();
        const bar = page.locator('.top');
        const strip = page.locator('.slot-toggle');
        const search = page.getByRole('searchbox', { name: 'Filter course results' });
        expect((await search.boundingBox()).width).toBeGreaterThan(350);
        const theme = page.locator('#theme summary');
        await theme.click();
        const menu = await page.getByRole('group', { name: 'Theme' }).boundingBox();
        expect(menu.x + menu.width).toBeLessThanOrEqual(390);
        await theme.click();
        const chromeHeight = async () => (await bar.boundingBox()).height + (await strip.boundingBox()).height;
        expect(await chromeHeight()).toBeLessThanOrEqual(150);
        await strip.locator('summary').click();
        expect(await chromeHeight()).toBeLessThanOrEqual(260);
        await strip.locator('summary').click();
        await expect(page.getByRole('columnheader', { name: 'Professors' })).toBeHidden();

        const watch = page.getByRole('button', { name: 'Watch MATH 161' });
        expect((await watch.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await watch.click();
        await page.reload();
        const watching = page.getByRole('button', { name: 'Watching MATH 161' });
        await expect(watching).toHaveAttribute('aria-pressed', 'true');
        await page.evaluate(() => document.fonts.ready);
        const label = await watching.evaluate(button => {
            const range = document.createRange();
            range.selectNodeContents(button);
            const text = range.getBoundingClientRect();
            const control = button.getBoundingClientRect();
            return { lines: range.getClientRects().length, fits: text.left >= control.left && text.right <= control.right };
        });
        expect(label).toEqual({ lines: 1, fits: true });
        await watching.click();
        await expect(watch).toHaveAttribute('aria-pressed', 'false');
    });
});

test.describe('Overview activity and departments', () => {
    for (const [state, time] of Object.entries(clocks)) {
        test(`matches the desktop and phone sections in ${state}`, async ({ page }) => {
            await page.setViewportSize({ width: 1280, height: 900 });
            await page.clock.setFixedTime(new Date(time));
            await page.goto(overviewRoute);

            const recap = page.locator('#slots-so-far');
            const changes = page.locator('#changes');
            const departments = page.locator('.dept-detail');
            if (state === 'before') {
                await expect(departments).toHaveCount(0);
                await expect(recap).toContainText('Starts Wed 5 Aug 09:00.');
                await expect(changes).toContainText('No changes since the timetable was published');
                await expect(recap.getByRole('table')).toHaveCount(0);
            } else {
                await departments.locator('summary').click();
                await expect(departments.getByRole('rowheader').first()).toHaveText('All');
                await expect(departments.getByRole('link', { name: 'Anthropology' }))
                    .toHaveAttribute('href', `${overviewRoute}courses/?d=ANT`);
                await expect(departments.locator('.recap-bar i').first()).toBeVisible();
                await expect(recap.getByRole('columnheader')).toHaveText(['Slot', 'Seats left change', 'Sections filled']);
                await expect(recap.locator('[aria-current=step]')).toHaveCount(state === 'live' ? 1 : 0);
                if (state === 'live') {
                    await expect(changes.getByRole('heading')).toHaveText('Section changes today');
                    await expect(changes).toContainText('Seat changes are totalled per slot');
                    await expect(changes.getByRole('button', { name: 'Seats taken 25' })).toBeVisible();
                } else {
                    await expect(recap).toContainText('Registration closed.');
                    await expect(changes).toHaveCount(0);
                }
            }

            await page.setViewportSize({ width: 390, height: 844 });
            await expect(recap).toBeVisible();
            if (state !== 'before') await expect(departments.getByRole('link', { name: 'Anthropology' })).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
        });
    }

    test('department headers sort the rows and keep All first', async ({ page }) => {
        await page.goto(overviewRoute);
        await page.locator('.dept-detail > summary').click();
        const departments = page.getByRole('table', { name: 'Department activity' });
        await expect(page.getByRole('toolbar', { name: 'Sort departments' })).toHaveCount(0);
        const fill = departments.getByRole('button', { name: '% taken', exact: true });
        await fill.click();
        await expect(fill).toBeFocused();
        const row = departments.locator('tbody tr').nth(1);
        await expect(row.getByRole('rowheader')).not.toHaveText('TEST');
        await fill.press('Space');
        await expect(row.getByRole('rowheader')).toHaveText('TEST');
        await expect(departments.getByRole('rowheader').first()).toHaveText('All');
        await page.setViewportSize({ width: 390, height: 844 });
        const bar = departments.locator('tbody .recap-bar i').first();
        await expect(bar).toBeVisible();
        expect((await bar.boundingBox()).width).toBeGreaterThan(0);
        expect(await fill.locator('.sort-label').evaluate(label => label.getClientRects().length)).toBe(1);
        await sortEachColumn(page, departments, 5);
    });

    test('groups changes on a quiet day and expands the remaining changes in a slot', async ({ page }) => {
        // The generated fixture has no events in its latest day window. Replace just
        // the summary and its integrity metadata to exercise a representative batch.
        const site = new URL('../../output/generated-site-smoke/site/', import.meta.url);
        const pointerPath = `/data/${semester}/manifest.json`;
        const pointerUrl = new URL(pointerPath.slice(1), site);
        const pointer = JSON.parse(readFileSync(pointerUrl, 'utf8'));
        const reference = pointer.currentManifest.summary;
        const summaryUrl = new URL(reference.url, new URL(pointer.current, pointerUrl));
        const summary = JSON.parse(readFileSync(summaryUrl, 'utf8'));
        summary.timestamps = ['2026-08-20T10:42:00', '2026-08-20T11:09:00'];
        summary.seatMovements = [[1, 8, 'MATH 161', '1R', -5, 8]];
        summary.recentEvents = [
            { t: 1, course: 'MATH 161', section: '1L', kind: 'capRaised', value: 3 },
            ...Array.from({ length: 6 }, (_, index) => ({
                t: 0, course: 'ANT 101', section: `${index + 1}L`, kind: 'added', value: 20,
            })),
        ];
        const body = JSON.stringify(summary);
        reference.bytes = Buffer.byteLength(body);
        reference.sha256 = createHash('sha256').update(body).digest('hex');
        await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
        await page.route(`**/${summaryUrl.pathname.split('/').at(-1)}`, route => route.fulfill({
            contentType: 'application/json', body,
        }));
        await page.clock.setFixedTime(new Date('2026-08-21T09:00:00+05:00'));
        await page.goto(overviewRoute);

        const changes = page.locator('#changes');
        await expect(changes.getByRole('heading')).toHaveText('Section changes, Thu 20 Aug');
        await expect(changes.getByRole('cell', { name: 'Seats taken', exact: true })).toBeVisible();
        await expect(changes.getByRole('cell', { name: '−5', exact: true })).toBeVisible();
        await expect(changes.getByRole('cell', { name: 'Raised' })).toBeVisible();
        await expect(changes.getByRole('cell', { name: '+3', exact: true })).toBeVisible();
        const rows = changes.getByRole('link', { name: /^ANT 101/ });
        await expect(rows.first()).toBeVisible();
        await expect(changes.locator('.activity-extra').first()).toBeHidden();
        await changes.locator('.activity-more summary').click();
        await expect(rows).toHaveCount(6);
        await changes.getByRole('button', { name: 'Seats taken 1' }).click();
        await expect(changes.getByRole('cell', { name: '−5', exact: true })).toHaveCount(0);
        await page.reload();
        await expect(changes.getByRole('button', { name: 'Seats taken 1' })).toHaveAttribute('aria-pressed', 'false');
    });
});

/** Give two courses one assigned professor and one capacity increase. */
async function routeCourseChanges(page) {
    const pointerPath = '/data/fall-2026/manifest.json';
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifestUrl = new URL(pointer.current, `http://seatwatch.test${pointerPath}`);
    for (const [department, course] of [['MATH', 'MATH 161'], ['ANT', 'ANT 233']]) {
        const reference = pointer.currentManifest.departments[department];
        const blobPath = new URL(reference.url, manifestUrl).pathname;
        const detail = readSiteJson(blobPath.slice(1));
        const t = detail.timestamps.length - 1;
        const codes = Object.keys(detail.courses[course].sections);
        detail.changes = [
            { course, section: codes[0], t, kind: 'profAssigned', new: 'Test Instructor' },
            { course, section: codes.at(-1), t, kind: 'capRaised', value: 5 },
        ];
        const body = JSON.stringify(detail);
        reference.sha256 = createHash('sha256').update(body).digest('hex');
        reference.bytes = Buffer.byteLength(body);
        await page.route(`**${blobPath}`, route => route.fulfill({ body, contentType: 'application/json' }));
    }
    await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
}

test('Heatmap column and term picks stay local, and a filter change keeps them', async ({ page }) => {
    await routeCourseChanges(page);
    await page.goto(courseRoute);
    const heatmap = page.locator('#course-heatmap');
    const picked = heatmap.locator('.heat-slot-header.heat-selected');
    const answer = heatmap.getByRole('complementary');
    await expect(heatmap.locator('tbody')).toHaveCount(1);
    for (const [index, name] of [[9, 'Drop'], [2, 'P1 Y2']]) {
        const header = heatmap.locator('.heat-slot-header button').nth(index);
        await header.focus();
        await page.keyboard.press('Enter');
        await expect(header).toBeFocused();
        await expect(header).toHaveAttribute('aria-pressed', 'true');
        await expect(picked).toHaveText(name);
        await expect(answer.getByRole('heading')).toHaveText(`At ${name}`);
    }
    expect(await page.evaluate(() => localStorage.getItem('seatwatch.profile'))).toBeNull();

    await heatmap.getByRole('button', { name: 'Sec', exact: true }).click();
    const codes = heatmap.locator('th.code');
    const descending = await codes.allTextContents();
    const chip = page.getByRole('button', { name: 'Seats added 1' });
    await expect(heatmap.locator('td.heat-added')).toHaveCount(1);
    await chip.click();
    await expect(chip).toBeFocused();
    await expect(heatmap.locator('td.heat-added')).toHaveCount(0);
    expect(await codes.allTextContents()).toEqual(descending);
    await expect(heatmap.locator('th.heat-section-code')).toHaveAttribute('aria-sort', 'descending');
    await expect(picked).toHaveText('P1 Y2');

    const terms = heatmap.getByRole('group', { name: 'Heatmap term' }).getByRole('button');
    await expect(terms).toHaveText(['Fall 2025', 'Fall 2026']);
    await terms.first().click();
    await expect(heatmap.getByRole('table', { name: 'Seats left at each slot, Fall 2025' })).toBeVisible();
    await expect(heatmap.locator('tbody')).toHaveCount(1);
    await expect(picked).toHaveText('P1 Y2');
    await expect(heatmap.locator('.heat-other-term')).toHaveText(/^Fall 2026: /);
});

test('Assigned professors are hidden by default, and the change filter follows the reader', async ({ page }) => {
    await routeCourseChanges(page);
    await page.goto(courseRoute);
    const sections = page.getByRole('table', { name: 'Sections now' });
    const assigned = page.getByRole('button', { name: 'Professor assigned 1' });
    await expect(sections.locator('.chg')).toHaveText([/^Cap \+5/]);
    await expect(assigned).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#course-heatmap td.heat-professor-mark')).toHaveCount(0);
    await assigned.click();
    await expect(sections.locator('.chg')).toHaveText([/^Assigned/, /^Cap \+5/]);
    await expect(page.locator('#course-heatmap td.heat-professor-mark')).toHaveCount(1);
    await expect(page.locator('#changes li')).toHaveCount(2);

    await page.goto('/courses/fall-2026/ant-233/');
    await expect(page.locator('h1')).toContainText('ANT 233');
    await expect(assigned).toHaveAttribute('aria-pressed', 'true');
    await page.goto(overviewRoute);
    await expect(page.getByText('since 08:00')).toHaveCount(0);
});
