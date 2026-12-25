import { clocks, semester, longTitle, longInstructors, readSiteJson, routeFixtureBlob, routeFixturePriorities } from './browser-fixtures.mjs';
import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const overviewRoute = `/semesters/${semester}/`;
const fixtureSlotNames = ['Y4+ P1', 'Y3 P1', 'Y2 P1', 'Y1 P1', 'Y4+ P2', 'Y3 P2', 'Y2 P2', 'Y1 P2', 'ALL P3'];
const fixtureMilestoneNames = [...fixtureSlotNames, 'Drop', 'Close'];

async function expectTouchTarget(control) {
    const hit = await control.evaluate(button => {
        button.scrollIntoView({ block: 'center', inline: 'nearest' });
        const box = button.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        const points = [-21.5, 0, 21.5];
        return points.every(dx => points.every(dy => button.contains(document.elementFromPoint(x + dx, y + dy))));
    });
    expect(hit).toBe(true);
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

test('Watching lists browser watches and removes a row on phone', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${overviewRoute}courses/`);
    await page.getByRole('button', { name: 'Watch MATH 161', exact: true }).click();
    await page.getByRole('button', { name: 'Watch KAZ 100', exact: true }).click();
    await page.getByRole('link', { name: 'Overview', exact: true }).click();

    const watching = page.locator('#watching');
    const table = watching.getByRole('table', { name: 'Watched courses' });
    await expect(watching.locator('.watch-caption')).toContainText('2 courses, 0 sections watched.');
    await expect(table.getByRole('columnheader')).toHaveText([
        'Course↑', 'Watching↑', 'Seats left↑', 'In P3↑', 'Sections↑', 'Seats taken↑', 'Watch↑',
    ]);
    const row = table.getByRole('row').filter({ has: page.getByRole('link', { name: /^MATH 161/ }) });
    await expect(row.getByText('3 of 3 open').filter({ visible: true })).toBeVisible();
    await expect(row.getByRole('img', { name: /^Percent taken by slot:/ })).toBeVisible();
    await expect(row.locator('.secs .section-bars i')).toHaveCount(3);
    await expect(row.locator('.seats')).toContainText(/Rec(?:itation)?:/);
    await sortEachColumn(page, table, 7);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(row).toHaveCSS('display', 'grid');
    await expect(row.locator('.hist .spark')).toBeHidden();
    await expect(row.locator('.phone-detail .spark')).toBeVisible();
    await expect(row.getByText('3 of 3 open').filter({ visible: true })).toBeVisible();
    const remove = row.getByRole('button', { name: 'Stop watching MATH 161' });
    await expectTouchTarget(remove);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(row).toHaveCount(0);
    await expect(watching.getByRole('button', { name: 'Stop watching KAZ 100' })).toBeFocused();
    await expect(watching.getByRole('button', { name: 'Connect Telegram' })).toBeVisible();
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

const connectHeaders = baseURL => ({
    'access-control-allow-origin': baseURL,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type',
});

/** A bot with one account. `bot.down` drops requests, `bot.hang` never answers them. */
async function routeBot(page, baseURL, bot) {
    const headers = connectHeaders(baseURL);
    const state = () => ({ semester: 'Fall 2026', watches: bot.watches });
    bot.requests = [];
    await page.route('https://bot.smoke.test/**', async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const method = request.method();
        if (path.startsWith('/preview/')) return route.abort();
        bot.requests.push(`${method} ${path}`);
        if (bot.hang) return undefined;
        if (bot.down) return route.abort();
        if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
        if (path === '/connect/start') {
            const target = new URL(request.url()).searchParams.get('return');
            return route.fulfill({ status: 303, headers: { location: `${baseURL}${target}#telegram=${bot.login ?? 'verified'}` } });
        }
        if (path === '/connect') {
            if (method === 'DELETE') return route.fulfill({ status: 204, headers });
            const body = request.postDataJSON();
            bot.sent = body;
            if (bot.choose && !body.choice) return route.fulfill({ headers, json: { choose: bot.choose } });
            bot.watches = bot.settled ?? bot.watches;
            return route.fulfill({ headers, json: { ...state(), missing: bot.missing ?? [], alerts: true, profile: bot.profile } });
        }
        if (method === 'POST') await bot.answer;
        if (method === 'POST' && bot.refuse) return route.fulfill({ status: 409, headers, json: {} });
        if (bot.ended) return route.fulfill({ status: 401, headers, json: {} });
        if (path === '/miniapp/profile') return route.fulfill({ headers, json: { profile: bot.profile } });
        if (method === 'POST') {
            const body = request.postDataJSON();
            bot.watches = [...bot.watches, { section: '', ...body, id: `${body.course}/${body.section ?? ''}` }];
        }
        return route.fulfill({ headers, json: state() });
    });
}

const botWatch = (course, section = '') => ({ id: `${course}/${section}`, semester: 'Fall 2026', course, section });
const botProfile = { year: 2, school: 'SCAI', major: 'Computer Science', undeclared: false };

async function startConnected(page, watches) {
    await page.addInitScript(([saved, profile]) => {
        if (localStorage.getItem('seatwatch.telegram') !== null) return;
        localStorage.setItem('seatwatch.telegram', JSON.stringify({
            id: 'browser', semester: 'Fall 2026', watches: saved, loadedAt: Date.parse('2026-08-12T04:30:00Z'),
        }));
        localStorage.setItem('seatwatch.profile', JSON.stringify(profile));
    }, [watches, botProfile]);
}

test('Connecting Telegram asks once when the lists differ, then shares the list and profile', async ({ page, baseURL }) => {
    const bot = {
        watches: [botWatch('KAZ 100')], profile: botProfile, missing: ['OLD 1'],
        choose: { browser: ['MATH 161'], telegram: ['KAZ 100'] },
        settled: [botWatch('KAZ 100'), botWatch('MATH 161')],
    };
    await routeBot(page, baseURL, bot);
    await page.addInitScript(() => {
        if (localStorage.getItem('courseBookmarks') === null) localStorage.setItem('courseBookmarks', '["MATH 161"]');
    });
    await page.goto(overviewRoute);
    const watching = page.locator('#watching');
    await expect(watching.locator('tbody .course-code')).toHaveText(['MATH 161']);
    expect(bot.requests).toEqual([]);

    // Cancel first: nothing changes.
    await watching.getByRole('button', { name: 'Connect Telegram' }).click();
    const dialog = page.getByRole('dialog', { name: 'Choose your watches' });
    await expect(dialog.getByRole('radio', { name: 'Combine both' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.locator('#telegram-notice')).toHaveText('Telegram isn’t connected. Your watches didn’t change.');
    await expect(watching.locator('tbody .course-code')).toHaveText(['MATH 161']);
    expect(await page.evaluate(() => [localStorage.getItem('seatwatch.telegram'), location.hash])).toEqual([null, '']);
    await expect.poll(() => bot.requests).toContain('DELETE /connect');

    await watching.getByRole('button', { name: 'Connect Telegram' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await dialog.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('#telegram-notice')).toHaveText('Telegram is connected. Skipped, not in Fall 2026: OLD 1.');
    expect(bot.sent).toEqual({ watches: [{ course: 'MATH 161', section: '' }], profile: null, choice: 'both' });
    await expect(watching.locator('tbody .course-code')).toHaveText(['KAZ 100', 'MATH 161']);
    await expect(watching.getByRole('button', { name: 'Disconnect Telegram' })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('courseBookmarks')))).toEqual([]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('seatwatch.profile')))).toEqual(botProfile);

    // A watch stopped in the bot is gone after a reload, and one added here reaches the bot.
    bot.watches = [botWatch('KAZ 100')];
    await page.reload();
    await expect(watching.locator('tbody .course-code')).toHaveText(['KAZ 100']);
    await page.goto(`${overviewRoute}courses/`);
    await page.getByRole('button', { name: 'Watch MATH 161', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop watching MATH 161' })).toBeVisible();
    expect(bot.watches.map(watch => watch.course)).toEqual(['KAZ 100', 'MATH 161']);

    await page.goto(overviewRoute);
    await watching.getByRole('button', { name: 'Disconnect Telegram' }).click();
    await expect(page.locator('#telegram-notice')).toHaveText('Telegram is disconnected. Your watches are still in the bot.');
    await expect(watching.getByText('Star a course on Courses to watch it here.')).toBeVisible();
    expect(await page.evaluate(() => [localStorage.getItem('seatwatch.telegram'), localStorage.getItem('seatwatch.profile')]))
        .toEqual(['null', 'null']);
});

for (const [login, message] of [
    ['cancelled', 'Telegram isn’t connected. Your watches didn’t change.'], ['failed', 'Couldn’t connect Telegram. Try again.'],
]) {
    test(`A ${login} Telegram login changes nothing`, async ({ page, baseURL }) => {
        const bot = { watches: [], login };
        await routeBot(page, baseURL, bot);
        await page.goto(overviewRoute);
        await page.getByRole('button', { name: 'Connect Telegram' }).click();
        await expect(page.locator('#telegram-notice')).toHaveText(message);
        expect(bot.requests).toEqual(['GET /connect/start']);
        expect(await page.evaluate(() => localStorage.getItem('seatwatch.telegram'))).toBeNull();
    });
}

test('A connected browser shows its saved list and profile while the bot is down or hanging', async ({ page, baseURL }) => {
    const bot = { watches: [botWatch('KAZ 100')], profile: botProfile, hang: true };
    await routeBot(page, baseURL, bot);
    await startConnected(page, [botWatch('MATH 161')]);
    for (const route of [overviewRoute, `${overviewRoute}courses/`, courseRoute]) {
        await page.goto(route);
        // Well under the 10 second request limit.
        await expect(page.locator('#profile').getByText('Loading profile…')).toHaveCount(0, { timeout: 4000 });
        await expect(page.getByRole('button', { name: /^(Stop watching|Watching) MATH 161$/ })).toBeVisible({ timeout: 4000 });
    }

    Object.assign(bot, { hang: false, down: true });
    await page.goto(overviewRoute);
    const notice = page.locator('#telegram-notice');
    await expect(notice).toContainText('Couldn’t load your watches from Telegram. Showing the list from Wed 12 Aug 09:30.');
    await expect(page.getByRole('button', { name: 'Stop watching MATH 161' })).toBeDisabled();
    await page.getByRole('button', { name: 'Disconnect Telegram' }).click();
    await expect(page.getByText('Couldn’t disconnect Telegram. Try again.')).toBeVisible();
    await page.locator('#profile > summary').click();
    await expect(page.locator('#profile .profile-body')).toContainText('Computer Science');
    await page.keyboard.press('Escape');

    bot.down = false;
    await notice.getByRole('button', { name: 'Try again' }).click();
    await expect(notice).toBeHidden();
    await expect(page.locator('#watching tbody .course-code')).toHaveText(['KAZ 100']);
    await expect(page.getByRole('button', { name: 'Stop watching KAZ 100' })).toBeEnabled();
});

test('A star fills before the bot answers, and empties with the reason if it is refused', async ({ page, baseURL }) => {
    let answer;
    const bot = { watches: [], answer: new Promise(resolve => { answer = resolve; }) };
    await routeBot(page, baseURL, bot);
    await startConnected(page, []);
    await page.goto(`${overviewRoute}courses/`);
    await page.getByRole('button', { name: 'Watch MATH 161', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop watching MATH 161' })).toHaveText('★');
    expect(bot.watches).toEqual([]);
    answer();
    await expect.poll(() => bot.watches.length).toBe(1);
    await expect(page.getByRole('button', { name: 'Stop watching MATH 161' })).toHaveText('★');

    bot.refuse = true;
    await page.getByRole('button', { name: 'Watch KAZ 100', exact: true }).click();
    await expect(page.locator('#watch-undo')).toHaveText('Couldn’t update your watches. Try again.');
    await expect(page.getByRole('button', { name: 'Watch KAZ 100', exact: true })).toHaveText('☆');
});

test('A browser that blocks saved data never starts connecting', async ({ page, baseURL }) => {
    const bot = { watches: [] };
    await routeBot(page, baseURL, bot);
    await page.addInitScript(() => {
        Storage.prototype.setItem = () => { throw new DOMException('blocked', 'QuotaExceededError'); };
    });
    await page.goto(overviewRoute);
    await page.getByRole('button', { name: 'Connect Telegram' }).click();
    await expect(page.locator('.telegram-status')).toContainText('This browser blocks saved data');
    expect(bot.requests).toEqual([]);
});

test('A session ended in the bot clears its watches and profile from the browser', async ({ page, baseURL }) => {
    await routeBot(page, baseURL, { watches: [], ended: true });
    await startConnected(page, [botWatch('MATH 161')]);
    await page.goto(overviewRoute);
    await expect(page.locator('#telegram-notice')).toHaveText('Your Telegram connection ended. Connect again to see your watches.');
    await expect(page.getByRole('button', { name: 'Connect Telegram' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('seatwatch.profile'))).toBe('null');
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
                disableVerticalSwipes() { this.swipesDisabled = true; },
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
    await expect(page.getByRole('button', { name: 'Watching 2 sections of MATH 161. Watch the whole course', exact: true }))
        .toHaveText('Watching 2 sections');
    expect(await page.evaluate(() => window.Telegram.WebApp.BackButton.visible)).toBe(false);
    const contact = page.getByRole('contentinfo');
    await expect(contact.getByRole('link')).toHaveCount(0);
    await contact.getByText('Telegram and contact').click();
    await expect(contact.getByRole('link', { name: 'Telegram bot' })).toBeVisible();
    await expect(contact.getByRole('link', { name: 'Telegram channel' })).toBeVisible();
    const watchSection = page.getByRole('button', { name: 'Watch MATH 161 3L', exact: true });
    await watchSection.click();
    const watchingSection = page.getByRole('button', { name: 'Watching MATH 161 3L', exact: true });
    await expect(watchingSection).toHaveAttribute('aria-pressed', 'true');
    await watchingSection.click();
    await expect(watchSection).toHaveAttribute('aria-pressed', 'false');

    await page.goto(launch);
    const watching = page.locator('#watching');
    await expect(watching.locator('.watch-caption')).toContainText('1 course, 2 sections watched.');
    await expectAlignedTitleRows(page);
    await expect(watching.getByText('1L, 1R', { exact: true })).toBeVisible();
    await expect(watching.getByRole('button', { name: /Connect|Disconnect/ })).toHaveCount(0);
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
    await expect(why).toContainText('Often full by');
    await expect(why.getByText(/Forecast|Updated/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.setViewportSize(desktop);
    const courseLink = watching.getByRole('link', { name: /^MATH 161/ });
    await courseLink.evaluate(link => link.setAttribute('referrerpolicy', 'no-referrer'));
    await courseLink.click();
    await expect(page).toHaveURL(/\/courses\/fall-2026\/math-161\/\?v=[\w-]{8}$/);
    await expect(page.getByRole('button', { name: 'Watching 2 sections of MATH 161. Watch the whole course', exact: true })).toHaveAttribute('aria-pressed', 'mixed');
    await expect(page.locator('#course-register .verdict-slot')).toHaveText(/^At your slot, P2 Y3, .*11:00 in \d+[dhm](?: \d+[hm])?\.$/);
    const table = page.getByRole('table', { name: 'Sections by slot' });
    const rightGap = await table.evaluate(node => {
        const watch = node.querySelector('tbody td.section-watch');
        return node.getBoundingClientRect().right - watch.getBoundingClientRect().right;
    });
    expect(rightGap).toBeCloseTo(0);
    await everySlot(page);
    await expect(page.locator('#sections-by-slot thead [data-active]')).toHaveText('P2 Y3');
    const panel = page.locator('#course-register');
    await panel.getByRole('button', { name: 'Edit slot' }).click();
    await panel.getByRole('button', { name: 'P1', exact: true }).click();
    await expect(panel.locator('.verdict-slot')).toHaveText(/^At your slot, P1 Y3, .*11:00 in \d+[dhm](?: \d+[hm])?\.$/);
    expect(await storedProfile()).toEqual(profile);
    expect(await page.evaluate(() => document.referrer)).toBe('');
    expect(await page.evaluate(() => window.Telegram.WebApp.BackButton.visible)).toBe(true);
    await page.reload();
    expect(await page.evaluate(() => window.earlyTheme)).toBe('dark');
    await expect(page.getByRole('button', { name: 'Watching 2 sections of MATH 161. Watch the whole course', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expectAlignedTitleRows(page);
    await expectCourseHeaderAligned(page.locator('.course-title'), page.locator('.course-actions'));
    expect(await page.evaluate(() => {
        const { WebApp } = window.Telegram;
        return [WebApp.isReady, WebApp.expanded, WebApp.swipesDisabled, WebApp.BackButton.visible, WebApp.headerColor, WebApp.backgroundColor];
    })).toEqual([true, true, true, true, '#212121', '#212121']);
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
    await expect(verdict).toContainText('P1 Y3');

    await page.getByRole('link', { name: 'Courses', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Watching 2 sections of MATH 161. Watch the whole course', exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.Telegram.WebApp.BackButton.visible)).toBe(true);
    await page.getByRole('button', { name: 'Watch KAZ 100', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Watching KAZ 100' })).toBeVisible();
    expect(added).toEqual([{ semester: active, course: 'MATH 161', section: '3L' }, { semester: active, course: 'KAZ 100' }]);
    await page.getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(watching.locator('tbody .course-code')).toHaveText(['KAZ 100', 'MATH 161']);
    await watching.getByRole('button', { name: 'Stop watching MATH 161 (2 watches)' }).click();
    await expect(watching.getByRole('link', { name: /^MATH 161/ })).toHaveCount(0);
    await expect.poll(() => removed).toEqual(['added', 'math/1L', 'math/1R']);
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
            ? ['Watching', 'Seats taken by slot', 'Slots so far', 'Latest section changes']
            : state === 'live' ? ['Slots so far', 'Latest section changes', 'Seats taken by slot', 'Watching']
                : ['Seats taken by slot', 'Slots so far', 'Watching']);
        await expect(page.locator('#registration-graph .chart-legend .legend-series')).toContainText('Fall 2025');
        await expect(page.locator('.registration-strip')).toHaveAttribute('data-term-state', state);
        await expect(page.locator('#registration-graph .section-caption')).toContainText('188 of');
        const stripCells = page.locator('.slot-desktop li');
        await expect(stripCells).toHaveCount(11);
        await expect(stripCells.nth(-2)).toContainText('Drop');
        await expect(stripCells.last()).toContainText('Close');
        await expect(page.locator('.slot-desktop [aria-current="step"]')).toHaveCount(state === 'live' ? 1 : 0);
        await expect(page.locator('.slot-desktop .past')).toHaveCount(state === 'ended' ? 11 : state === 'live' ? 8 : 0);
        if (state === 'before') await expect(page.locator('.slot-text')).toContainText('First slot');
        if (state === 'live') await expect(stripCells.nth(8)).toHaveAttribute('aria-current', 'step');

        const graph = page.locator('#registration-graph');
        await expect(graph.getByRole('tab', { name: 'Share' })).toHaveAttribute('aria-selected', 'true');
        await expect(graph.locator('.prior-line')).toHaveAttribute('d', /^M.+H/);
        await graph.getByRole('tab', { name: 'Seats' }).click();
        await expect(graph.locator('.capacity-line')).toHaveAttribute('d', /^M.+H/);
        const strip = await page.locator('#slot-shell').boundingBox();
        const top = await page.locator('#overview-content').boundingBox();
        expect(top.y - strip.y - strip.height).toBeGreaterThanOrEqual(32);
        if (state === 'before') {
            await expect(graph.locator('.current-line')).toHaveCount(0);
            await graph.getByRole('tab', { name: 'Share' }).click();
            await expect(graph.locator('.chart-point').first()).toBeVisible();
        } else {
            await expect(graph.locator('.chart-legend')).toContainText('Fall 2026');
            await expect(graph.locator('.current-line')).toHaveAttribute('d', /^M.+H/);
            if (state === 'live') {
                await expect(graph.locator('.chart-now')).toHaveCount(1);
                await expect(page.locator('.slot-desktop [aria-current="step"]')).toHaveCount(1);
                await expect(page.locator('#registration-graph .section-caption')).toContainText('1 of 27 sections full');
            } else {
                await expect(page.locator('.slot-text')).toContainText('Registration closed');
                await expect(page.locator('#slots-so-far')).toContainText('Registration closed.');
                await expect(graph.locator('.chart-now')).toHaveCount(0);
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

async function expectCourseHeaderAligned(title, controls) {
    const [a, b] = await Promise.all([title.boundingBox(), controls.boundingBox()]);
    // The page head aligns text baselines across the title, status and controls.
    expect(Math.abs(a.y + a.height - b.y - b.height)).toBeLessThanOrEqual(8);
}

test('Profile stays closed until clicked and opens straight after a page change', async ({ page }) => {
    await page.addInitScript(() => addEventListener('pagereveal', event => { window.pageTransition = Boolean(event.viewTransition); }));
    await page.goto(overviewRoute);
    const body = page.locator('#profile .profile-body');
    await expect(page.locator('.registration-strip')).toBeVisible();
    await page.mouse.click(5, 400);
    expect(await body.evaluate(node => node.checkVisibility())).toBe(false);
    await page.locator('#profile > summary').click();
    await expect(body).toBeVisible();
    await page.mouse.click(5, 400);
    await expect(body).toBeHidden();

    await page.locator('nav[aria-label="Main"] a', { hasText: 'Courses' }).click();
    await page.waitForURL('**/courses/');
    // A page transition covers the page while it runs and swallows clicks.
    expect(await page.evaluate(() => window.pageTransition)).toBe(false);
    await page.locator('#profile > summary').click();
    await expect(body).toBeVisible();
});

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
    const everyYear = page.locator('.slot-mobile td[colspan="4"]');
    await expect(everyYear).toHaveText([/^All years \d/, /^All years \d/, /^All years \d/]);
    await expect(page.locator('#registration-graph')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Main' });
    const brand = page.locator('.top .brand');
    await expectCentred(brand, nav);
    await expectCentred(brand, page.locator('#profile summary'));
    expect((await nav.getByRole('link', { name: 'Overview' }).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.locator('#theme summary').click();
    const right = await page.getByRole('group', { name: 'Theme' }).boundingBox();
    expect(right.x + right.width).toBeLessThanOrEqual(390);
    await expect(page.locator('.header-term summary')).toHaveText('Fall 2026');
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
    const message = 'Fall 2026. Couldn’t load registration data.';
    await expect(page.locator('#status')).toHaveText(message);
    await expect(page.getByRole('paragraph').filter({ hasText: 'Couldn’t load registration data.' })).toBeVisible();
    await page.unroute(pointer);
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.locator('.registration-strip')).toBeVisible();
});

test('Overview shows the stale line for an older observation during registration', async ({ page }) => {
    const staleTime = new Date(Date.parse(clocks.live) + 4 * 60 * 60 * 1000);
    await page.clock.setFixedTime(staleTime);
    await page.goto(overviewRoute);
    await expect(page.locator('.registration-strip .slot-stale')).toHaveText(
        'Data as of 12:00. Seat counts update when the registrar publishes a new file.',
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
            'Data as of 12:00. Seat counts update when the registrar publishes a new file.',
        ]);
    }
});

test('Overview graph supports pointer and keyboard scrubbing', async ({ page }) => {
    await page.goto(overviewRoute);
    const graph = page.locator('#registration-graph .chart-plot svg');
    await expect(graph.locator('.current-line')).toHaveAttribute('d', /^M.+H/);
    await page.evaluate(() => document.fonts.ready);
    await graph.scrollIntoViewIfNeeded();
    const activity = page.locator('#watching');
    const beforeHover = await activity.boundingBox();
    const scrollBeforeHover = await page.evaluate(() => scrollY);
    await graph.hover({ position: { x: 100, y: 100 } });
    const readout = page.locator('.chart-readout');
    await expect(readout).toContainText(/\d[\d,]*\/[\d,]+ taken/);
    expect(await activity.boundingBox()).toEqual(beforeHover);
    expect(await page.evaluate(() => scrollY)).toBe(scrollBeforeHover);
    await graph.press('Home');
    await expect(readout).toContainText('P1 Y4+');
    await graph.press('ArrowRight');
    await expect(readout).toContainText('5 Aug 09:05');
    await graph.press('ArrowRight');
    await expect(readout).toContainText('P2 Y4+');
    await graph.press('Escape');
    await expect(readout).toBeEmpty();
    await expect(page.locator('#registration-graph .chart-legend')).toBeVisible();
});

test('the strip says when a slot really closes', async ({ page }) => {
    for (const [time, text] of [
        ['2026-08-05T10:00:00+05:00', /P1 open to Y4\+\s*Y3 opens 11:00/],
        ['2026-08-12T20:00:00+05:00', /P1 open now\s*closes Thu 08:00/],
        ['2026-08-13T08:30:00+05:00', /P1 closed\s*P2 Y4\+ opens 09:00/],
        ['2026-08-15T09:00:00+05:00', /P3 open now\s*Drop 26 Aug 12:00/],
    ]) {
        await page.clock.setFixedTime(new Date(time));
        await page.goto(overviewRoute);
        await expect(page.locator('.registration-strip .slot-text')).toHaveText(text);
    }
});

test('an open page moves to the next slot by itself, but not while a field is in use', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-08-05T10:59:00+05:00') });
    await page.goto(`${overviewRoute}courses/`);
    const text = page.locator('.registration-strip .slot-text');
    await expect(text).toContainText('P1 open to Y4+');
    const search = page.locator('#global-search');
    await search.focus();
    await page.clock.runFor(120_000);
    await expect(text).toContainText('P1 open to Y4+');
    await search.blur();
    await page.clock.runFor(1000);
    await expect(text).toContainText('P1 open to Y3+');
});

test('the phone strip advances through Drop and Close as current milestones', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    const strip = page.locator('.registration-strip');
    for (const [time, label, index] of [
        ['2026-08-26T11:30:00+05:00', 'P3 open now', 8],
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

test('Overview keeps the current slot separate from the reader’s slot', async ({ page }) => {
    await saveForecastProfile(page);
    await page.clock.setFixedTime(new Date(clocks.live));
    await page.goto(overviewRoute);
    const graph = page.locator('#registration-graph');
    await expect(graph.locator('.chart-legend')).toContainText('The yellow band marks your slot, P3.');
    await page.clock.setFixedTime(new Date('2026-08-12T10:00:00+05:00'));
    await page.reload();
    await expect(graph.locator('.chart-legend')).toContainText('The yellow band marks your slot, P1 Y3.');
    await expect(graph.locator('.chart-legend span:has(> [data-now])')).toHaveText('Now');
    await expect(graph.locator('svg .chart-now[data-now]')).toHaveCount(1);
});

test('Overview plots the prior term in equal milestone columns with a phone-size plot', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(overviewRoute);
    const graph = page.locator('#registration-graph');
    await expect(graph.locator('.chart-plot')).toHaveCSS('height', '180px');
    await expect(graph.locator('.chart-rounds > span')).toHaveText(['P1', 'P2', 'P3', 'Drop', 'Close']);
    await expect(graph.locator('.chart-rounds time')).toHaveText(['26 Aug', '28 Aug']);
    const comparison = graph.locator('.prior-line');
    await expect(comparison).toHaveAttribute('d', /^M.+H/);
    const levels = await comparison.evaluate(path =>
        Array.from(path.getAttribute('d').matchAll(/M[\d.]+ ([\d.]+)|V([\d.]+)/g),
            ([, start, step]) => Number(start ?? step)));
    expect(new Set(levels).size).toBeGreaterThan(1);
    expect(levels).toEqual([...levels].sort((a, b) => b - a));

    const guides = graph.locator('svg .chart-guide');
    const columns = await guides.evaluateAll(lines => lines.filter(line => line.x1.baseVal.value === line.x2.baseVal.value)
        .map(line => line.x1.baseVal.value));
    expect(columns).toEqual(fixtureMilestoneNames.map((_, index) => index * 100));
    await expect(graph.locator('.chart-now')).toHaveCount(1);
    await graph.getByRole('tab', { name: 'Seats' }).click();
    await expect(graph.locator('.capacity-line')).toHaveAttribute('d', /^M.+H/);
    await graph.getByText('Graph data', { exact: true }).click();
    await expect(graph.getByRole('table')).toBeVisible();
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
    if (width === 1280) await expect(page.locator('#registration-graph .current-line')).toHaveAttribute('d', /^M.+H/);
    else await expect(page.locator('.registration-strip .slot-stale')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => window.overviewLayoutShift)).toBeLessThanOrEqual(0.05);
}

const courseRoute = '/courses/fall-2026/math-161/';

/** The address people copy: the canonical link, which names the preview version. */
async function sharedAddress(page) {
    const { pathname, search } = new URL(await page.locator('link[rel=canonical]').getAttribute('href'));
    expect(search).toMatch(/^\?v=[\w-]{8}$/);
    return pathname + search;
}

test('A copied address carries the preview version and keeps its other parts', async ({ page }) => {
    for (const route of [overviewRoute, courseRoute]) {
        await page.goto(`${route}?v=outdated#main-content`);
        await expect(page).toHaveURL(`${await sharedAddress(page)}#main-content`);
    }
    await page.goto('/courses/fall-2025/math-161/');
    await expect(page.locator('#registration-graph')).toBeVisible();
    await expect(page).toHaveURL('/courses/fall-2025/math-161/');
});

test('A course links to its Nuspace page', async ({ page }) => {
    await page.goto(courseRoute);
    const link = page.getByRole('link', { name: 'MATH 161 on Nuspace' });
    await expect(link).toHaveAttribute('href', 'https://courses.nuspace.kz/stats?course=MATH+161');
    await expect(link).toHaveAttribute('target', '_blank');
});

async function everySlot(page) {
    const root = page.locator('#sections-by-slot');
    await root.getByRole('tab', { name: 'Every slot' }).click();
    return root;
}

async function heatSwatchStops(page) {
    return page.locator('.heat-swatch').evaluate(element =>
        [...getComputedStyle(element).backgroundImage.matchAll(/oklch\(([\d.]+)/g)].map(match => Number(match[1])));
}

test('The heatmap legend swatch follows the cell shading in both themes', async ({ page }) => {
    for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await page.goto(courseRoute);
        const root = await everySlot(page);
        await expect(root.locator('.legend')).toContainText('Stronger shading means');
        const stops = await heatSwatchStops(page);
        expect(stops).toHaveLength(2);
        if (colorScheme === 'light') expect(stops[0]).toBeGreaterThan(stops[1]);
        else expect(stops[0]).toBeLessThan(stops[1]);
    }
});

for (const [state, time] of Object.entries(clocks)) {
    test(`Course shows the approved ${state} blocks and seat counts`, async ({ page }) => {
        await page.clock.setFixedTime(new Date(time));
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        expect((await page.goto(courseRoute))?.ok()).toBe(true);
        await expect(page).toHaveURL(await sharedAddress(page));
        const main = page.getByRole('main');
        await expect(main.getByRole('heading', { level: 1 })).toHaveText(/MATH 161\s+Calculus I\s+(Open|Few left|Full)/);
        const breadcrumbs = main.getByRole('navigation', { name: 'Breadcrumb' });
        await expect(breadcrumbs).toHaveText(/Courses\s*\/\s*MATH/);
        await expect(breadcrumbs.getByRole('link', { name: 'MATH' })).toHaveAttribute('href', `${coursesRoute}?d=MATH`);
        await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Courses' })).toHaveAttribute('aria-current', 'page');
        await expect(page.locator('.registration-strip')).toHaveAttribute('data-term-state', state);
        const expected = {
            before: ['sections-by-slot', 'professors', 'registration-graph', 'changes'],
            live: ['sections-by-slot', 'registration-graph', 'changes', 'professors'],
            ended: ['registration-graph', 'sections-by-slot', 'professors', 'changes'],
        }[state];
        await expect.poll(() => main.locator(':scope > section:visible').evaluateAll(nodes => nodes.map(node => node.id))).toEqual(expected);
        const sections = main.locator('#sections-by-slot');
        const table = sections.getByRole('table', { name: 'Sections by slot' });
        await expect(table.getByRole('rowgroup').filter({ hasText: 'Lecture' })).toHaveCount(1);
        await expect(table.getByRole('rowgroup').filter({ hasText: 'Recitation' })).toHaveCount(1);
        await expect(sections.locator('.section-caption')).toContainText(/\d+ of \d+ seats left.*\d+ of \d+ sections? open/);
        const headers = ['Section', 'Professor', 'Seats', 'Status', state === 'live' ? 'In P3' : 'Full by', 'Watch'];
        await expect(table.getByRole('columnheader')).toHaveCount(headers.length);
        for (const [index, name] of headers.entries()) {
            await expect(table.getByRole('columnheader').nth(index)).toHaveAccessibleName(name);
        }
        const professors = main.getByRole('region', { name: 'Professors', exact: true });
        await professors.locator('summary').click();
        const professorTable = professors.getByRole('table', { name: 'Professors', exact: true });
        for (const [index, name] of ['Professor', 'Sections', 'Seats left', 'Fall 2025'].entries()) {
            await expect(professorTable.getByRole('columnheader').nth(index)).toHaveAccessibleName(name);
        }
        await expect(professorTable.getByRole('link', { name: 'Test Instructor' })).toHaveAttribute('href', `${coursesRoute}?q=Test%20Instructor`);
        await expect(professorTable.getByRole('cell', { name: 'Never full' })).toBeVisible();
        await sections.getByRole('tab', { name: 'Every slot' }).click();
        await expect(sections.locator('thead .heat-cell')).toHaveText([
            'P1 Y4+', 'P1 Y3', 'P1 Y2', 'P1 Y1', 'P2 Y4+', 'P2 Y3', 'P2 Y2', 'P2 Y1', 'P3', 'Drop', 'Close',
        ]);
        const column = { before: 'P1 Y4+', live: 'P3', ended: 'Close' }[state];
        await expect(sections.locator('thead [data-active]')).toHaveText(column);
        await expect(sections.locator('.heat-readout')).toContainText(`${column}:`);
        await expect(sections.locator('.heat-readout')).toContainText('Fall 2025:');
        await expect(sections.getByRole('rowheader', { name: 'With seats' })).toHaveCount(1);
        const graph = main.locator('#registration-graph');
        await expect(graph.locator('svg')).toBeVisible();
        await expect(graph.locator('.prior-line')).toHaveAttribute('d', /^M.*H/);
        await expect(graph.locator('.current-line')).toHaveCount(state === 'before' ? 0 : 1);
        await expect(graph.locator('.chart-now')).toHaveCount(state === 'live' ? 1 : 0);
        await graph.getByRole('tab', { name: 'Seats' }).click();
        await expect(graph.locator('.capacity-line')).toHaveAttribute('d', /^M.*H/);
        await graph.getByText('Graph data', { exact: true }).click();
        await expect(graph.getByRole('table')).toBeVisible();
        await expect(main.locator('#changes details.all-changes')).toHaveJSProperty('open', false);
        expect(errors).toEqual([]);
    });
}

test('Course graph deadline labels and dates stay aligned at 390 px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(courseRoute);
    const professors = page.getByRole('region', { name: 'Professors', exact: true });
    await professors.locator('summary').click();
    await expect(professors.getByRole('table')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const badge = page.locator('.course-title .kit-tag');
    await expect(badge).toHaveCSS('font-size', '15px');
    await expect(badge).toHaveCSS('font-weight', '600');

    const rounds = page.locator('#registration-graph .chart-rounds');
    const labels = rounds.locator(':scope > span:not(.chart-dates)');
    await expect(labels.filter({ hasText: 'Drop' })).toHaveCount(1);
    // Every word in every column label renders on a single line box.
    const broken = await labels.evaluateAll(spans => spans.flatMap(span => {
        const words = [];
        const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            for (const match of node.textContent.matchAll(/\S+/g)) {
                const range = document.createRange();
                range.setStart(node, match.index);
                range.setEnd(node, match.index + match[0].length);
                const tops = new Set([...range.getClientRects()].map(rect => Math.round(rect.top)));
                if (tops.size > 1) words.push(match[0]);
            }
        }
        return words;
    }));
    expect(broken).toEqual([]);
    const dates = rounds.locator('time');
    await expect(dates.first()).not.toContainText(':');
    const deadlines = await rounds.evaluate(rounds => {
        const dates = [...rounds.querySelectorAll('time')];
        const labels = [...rounds.querySelectorAll(':scope > span:not(.chart-dates)')].slice(-dates.length);
        return dates.map((time, index) => {
            const range = document.createRange();
            range.selectNodeContents(labels[index]);
            const title = range.getBoundingClientRect();
            range.selectNodeContents(time);
            const date = range.getBoundingClientRect();
            const dateLines = new Set([...range.getClientRects()].map(rect => rect.top)).size;
            return { text: labels[index].textContent, dateLines, titleLeft: title.left, titleRight: title.right,
                dateLeft: date.left, dateRight: date.right };
        });
    });
    const plot = await page.locator('#registration-graph .chart-plot').boundingBox();
    const columnWidth = plot.width / fixtureMilestoneNames.length;
    for (const [index, deadline] of deadlines.entries()) {
        const columnStart = plot.x + (fixtureMilestoneNames.length - deadlines.length + index) * columnWidth;
        const centre = (deadline.titleLeft + deadline.titleRight) / 2;
        expect(centre, deadline.text).toBeGreaterThan(columnStart);
        expect(centre, deadline.text).toBeLessThan(columnStart + columnWidth);
        expect(deadline.dateLines, deadline.text).toBe(1);
        if (index === 0) continue;
        expect(deadline.titleLeft, deadline.text).toBeGreaterThan(deadlines[index - 1].titleRight);
        expect(deadline.dateLeft, deadline.text).toBeGreaterThan(deadlines[index - 1].dateRight);
    }
});

test('a finger scrubs the graph smoothly, and scrolling keeps the reading', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(courseRoute);
    const graph = page.locator('#registration-graph');
    const surface = graph.locator('.chart-plot svg');
    const line = graph.locator('.chart-selection');
    await surface.evaluate(node => node.scrollIntoView({ block: 'center' }));
    const { x, y } = await surface.boundingBox();
    const cdp = await context.newCDPSession(page);
    const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

    await touch('touchStart', { x: x + 20, y: y + 60 });
    const positions = [];
    for (let step = 1; step <= 30; step++) {
        // The finger starts sideways, then wanders down the page.
        await touch('touchMove', { x: x + 20 + step * 8, y: y + 60 + Math.max(0, step - 5) * 4 });
        positions.push(Number(await line.getAttribute('x1')));
        expect((await surface.boundingBox()).y).toBe(y);
    }
    // The browser holds back the first few pixels until it knows the finger isn't tapping.
    const steady = positions.slice(3);
    const moves = steady.slice(1).map((position, index) => position - steady[index]);
    expect(Math.max(...moves) - Math.min(...moves)).toBeLessThan(0.1);
    expect(Math.min(...moves)).toBeGreaterThan(0);
    await touch('touchEnd');

    const reading = await line.getAttribute('x1');
    const told = await graph.locator('.chart-readout').textContent();
    await touch('touchStart', { x: x + 100, y: y + 100 });
    for (let step = 1; step <= 15; step++) await touch('touchMove', { x: x + 100, y: y + 100 - step * 10 });
    await expect.poll(async () => (await surface.boundingBox()).y).toBeLessThan(y);
    await touch('touchEnd');
    await expect(line).toHaveAttribute('visibility', 'visible');
    await expect(line).toHaveAttribute('x1', reading);
    await expect(graph.locator('.chart-readout')).toHaveText(told);

    const moved = await surface.boundingBox();
    await touch('touchStart', { x: x + 60, y: moved.y + 100 });
    await touch('touchEnd');
    await expect(line).not.toHaveAttribute('x1', reading);
    await context.close();
});

test('a section code in the table opens that section’s graph', async ({ page }) => {
    await page.goto(courseRoute);
    const code = page.getByRole('table', { name: 'Sections by slot' }).getByRole('button', { name: '1L', exact: true });
    await code.click();
    const graph = page.locator('#registration-graph');
    await expect(graph.getByRole('button', { name: 'Lectures' })).toHaveAttribute('aria-pressed', 'true');
    await expect(graph.getByRole('combobox', { name: 'Section' })).toHaveValue('1L');
    await expect(graph.locator('.chart-plot svg')).toBeInViewport();
    await expect(graph.locator('.chart-plot svg')).toBeFocused();
});

test('Course graph shows one section at a time', async ({ page }) => {
    await page.goto(courseRoute);
    const graph = page.locator('#registration-graph');
    await graph.getByRole('button', { name: 'Lectures' }).click();
    const section = graph.getByRole('combobox', { name: 'Section' });
    const total = await graph.locator('.current-line').getAttribute('d');
    await expect(graph.locator('.prior-line')).toHaveCount(1);
    const code = await section.locator('option').nth(1).textContent();
    await section.selectOption(code);
    await expect(graph.locator('.current-line')).not.toHaveAttribute('d', total);
    await expect(graph.locator('.prior-line')).toHaveCount(0);
    await expect(graph.getByRole('button', { name: 'Lectures' })).toHaveAttribute('aria-pressed', 'true');
    await graph.getByRole('button', { name: 'Recitations' }).click();
    await graph.getByRole('button', { name: 'Lectures' }).click();
    await expect(section).toHaveValue('');
    await expect(graph.locator('.current-line')).toHaveAttribute('d', total);
});

test('Course graph defaults to the limiting type and scrubs with pointer and keyboard', async ({ page }) => {
    await page.goto(courseRoute);
    const graph = page.locator('#registration-graph');
    const types = graph.getByRole('group', { name: 'Section type' });
    const recitation = types.getByRole('button', { name: 'Recitations' });
    const lecture = types.getByRole('button', { name: 'Lectures' });
    await expect(recitation).toHaveAttribute('aria-pressed', 'true');
    const surface = graph.locator('svg');
    await expect(surface).toHaveAccessibleName(/Use the arrow keys/);
    await expect(surface.locator('.chart-guide.major')).toHaveCount(4);
    await expect(graph.locator('.chart-rounds > span')).toHaveText(['P1', 'P2', 'P3', /Drop/, /Close/]);
    await surface.scrollIntoViewIfNeeded();
    const readout = graph.locator('.chart-readout');
    const scrub = graph.locator('.chart-selection');
    const { x, y, width } = await surface.boundingBox();
    const before = await page.locator('#professors').boundingBox();
    await page.mouse.move(x + width / 22, y + 30);
    await expect(readout).toHaveText(/P1 Y4\+ \d+ \w+ \d\d:\d\d\. \d+\/20 taken.*Fall 2025/);
    await expect(scrub).toHaveAttribute('visibility', 'visible');
    expect(await page.locator('#professors').boundingBox()).toEqual(before);
    await expect(readout).not.toContainText('Scheduled');
    await page.mouse.move(x + width * 0.95, y + 30);
    await expect(readout).toContainText('Scheduled');
    await page.mouse.move(x + width * 0.75, y + 30);
    await expect(readout).toContainText(/Taken (up|down) \d+ since the last check/);
    await graph.getByRole('heading').hover();
    await expect(readout).toBeEmpty();
    await expect(scrub).toHaveAttribute('visibility', 'hidden');

    await lecture.click();
    await expect(lecture).toHaveAttribute('aria-pressed', 'true');
    await expect(recitation).toHaveAttribute('aria-pressed', 'false');
    await surface.focus();
    await surface.press('Home');
    await expect(readout).toHaveText(/P1 Y4\+.*\d+\/40 taken/);
    await recitation.click();
    await surface.focus();
    await surface.press('Home');
    await expect(readout).toHaveText(/P1 Y4\+.*\d+\/20 taken/);
    await surface.press('ArrowRight');
    await expect(readout).toHaveText(/P1 Y4\+ 5 Aug 09:05\. \d+\/20 taken/);
    await surface.press('ArrowRight');
    await expect(readout).toHaveText(/P2 Y4\+ \d+ \w+ \d\d:\d\d\. \d+\/20 taken/);
    await surface.press('ArrowLeft');
    await expect(readout).toContainText('P1 Y4+');
    await surface.press('End');
    await expect(readout).toContainText('P3');
    await surface.press('Escape');
    await expect(readout).toBeEmpty();
    await expect(scrub).toHaveAttribute('visibility', 'hidden');
});

test('Professors who did not teach the course in the prior term have a label and an explanation', async ({ page }) => {
    await page.goto('/courses/fall-2026/kaz-368/');
    await page.locator('#professors summary').click();
    const table = page.getByRole('table', { name: 'Professors' });
    const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'New Instructor' }) });
    await expect(row.getByRole('cell', { name: "Didn't teach it in Fall 2025" })).toBeVisible();
    await expect(page.locator('#professors .section-caption')).toContainText('Full by is the first slot when all of a professor’s sections were full in Fall 2025.');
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
    const graph = page.locator('#registration-graph');
    await expect(graph.locator('.prior-line').first()).toBeVisible();
    await graph.getByRole('button', { name: 'Lectures' }).click();
    await expect(graph.locator('.prior-line')).toHaveCount(0);
    await expect(graph.locator('.legend-series > span')).toHaveText(['Fall 2026']);
    await graph.getByRole('button', { name: 'Recitations' }).click();
    await expect(graph.locator('.prior-line').first()).toBeVisible();
    delete detail.courses['MATH 161'];
    body = updatePayload();
    await page.reload();
    await everySlot(page);
    await expect(page.locator('.heat-readout')).toContainText('Not offered in Fall 2025');
    await expect(graph.locator('.legend-series > span')).toHaveText(['Fall 2026']);
    await expect(page.locator('#professors')).toHaveCount(0);
});

test('Course term, Watch and sort controls preserve their selected state', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(courseRoute);
    const terms = page.getByRole('group', { name: 'Term', exact: true });
    await expect(terms.getByRole('button')).toHaveText(['Fall 2025', 'Fall 2026']);
    await expect(terms.getByRole('button', { name: 'Fall 2026' })).toHaveAttribute('aria-pressed', 'true');
    const watch = page.getByRole('button', { name: 'Watch MATH 161', exact: true });
    await expect(watch).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#registration-graph svg')).toBeVisible();
    const focusable = await page.locator('main :is(a, button, select, summary, [tabindex="0"]):not([tabindex="-1"]):visible').count();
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
    await expect(page.getByRole('button', { name: 'Watching MATH 161', exact: true })).toHaveAttribute('aria-pressed', 'true');

    const table = page.getByRole('table', { name: 'Sections by slot' });
    const active = table.locator('th[aria-sort]');
    await expect(active).toHaveAttribute('aria-sort', 'ascending');
    await expect(table.locator('tbody th[scope=row]')).toHaveText(['1L', '3L', '1R']);
    await table.getByRole('button', { name: 'Status', exact: true }).click();
    const sectionSort = table.getByRole('button', { name: 'Section', exact: true });
    await sectionSort.focus();
    await page.keyboard.press('Enter');
    await expect(sectionSort).toBeFocused();
    await expect(sectionSort).toHaveCSS('outline-width', '2px');
    await expect(sectionSort).toHaveCSS('outline-color', 'oklch(0.195 0 0)');
    await expect(sectionSort.locator('..')).toHaveAttribute('aria-sort', 'ascending');
    await expect(active).toHaveCount(1);
    await expect(page.locator('#section-slot-panel .sr-only[role=status]')).toHaveText('Sorted by Section, ascending, 3 rows');
    await expect(table.locator('tbody th[scope=row]')).toHaveText(['1L', '3L', '1R']);
    await expect(page.getByRole('group', { name: 'Sort sections' })).toHaveCount(0);
    expect(await page.locator('*').evaluateAll(nodes => (
        nodes.every(node => getComputedStyle(node).transitionDuration === '0s')
    ))).toBe(true);

    await terms.getByRole('button', { name: 'Fall 2025' }).click();
    await expect(page).toHaveURL(new RegExp(`${courseRoute}\\?term=fall-2025&v=[\\w-]{8}$`));
    await expect(terms.getByRole('button', { name: 'Fall 2025' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Sections by slot' })).toBeVisible();
    const past = page.getByRole('region', { name: 'Seats taken by slot' });
    await expect(past.locator('.legend-series > span')).toHaveText(['Fall 2025']);
    await expect(past.locator('.prior-line')).toHaveCount(0);
    await expect(past.locator('.chart-rounds > span')).toHaveText(['P1', 'P2', 'P3']);
    await expect(page.locator('#professors')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'At close' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#sections-by-slot .section-caption')).toContainText(/Fall 2025 at close.*of \d+ seats left/);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Sections by slot' })).toBeVisible();
    const watching = page.getByRole('button', { name: 'Watching MATH 161', exact: true });
    await expect(watching).toHaveAttribute('aria-pressed', 'true');
    await watching.click();
    await expect(watch).toHaveAttribute('aria-pressed', 'false');
    const sectionWatch = page.getByRole('button', { name: 'Watch MATH 161 1R', exact: true });
    await sectionWatch.click();
    const watchingSection = page.getByRole('button', { name: 'Watching MATH 161 1R', exact: true });
    await expect(watchingSection).toHaveAttribute('aria-pressed', 'true');
    await everySlot(page);
    await expect(watchingSection).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(watchingSection).toHaveAttribute('aria-pressed', 'true');
    await watchingSection.click();
    await expect(sectionWatch).toHaveAttribute('aria-pressed', 'false');
});

test('Counts as orders and counts offerings for the profile and lets readers browse a different handbook', async ({ page }) => {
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
    await expect(filter).toHaveAttribute('placeholder', 'Program or requirement');
    await expect(filter).toBeEnabled();
    await expect(page.getByRole('columnheader', { name: 'At your slot' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Your priority', exact: true })).toBeHidden();
    const options = page.locator('#programmes option');
    const optionValues = () => options.evaluateAll(entries => entries.map(option => option.value));
    await expect.poll(optionValues).toEqual(['Other program…']);
    await page.getByRole('button', { name: 'Set profile', exact: true }).click();
    const dialog = page.locator('#profile .profile-body');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Year' }).selectOption('1');
    await dialog.getByRole('combobox', { name: 'Major' }).selectOption({ label: 'Computer Science' });
    await dialog.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByRole('button', { name: 'Set profile', exact: true })).toBeHidden();
    await expect(page.locator('#counts-as-scope')).toHaveText('Computer Science · 2026 entry');
    const allOptions = ['Major requirements (1)', 'Core Curriculum · Kazakh language (2)', 'Electives · Technical elective (1)', 'Other program…'];
    await expect.poll(optionValues).toEqual(allOptions);

    const courseLinks = page.locator('[data-course-row] .course-code');
    await filter.fill('Technical elective');
    await filter.press('Enter');
    await expect(courseLinks).toHaveText(['MATH 161']);
    await expect(page).toHaveURL(/\?tag=Tech\+elective$/);
    await expect.poll(optionValues).toEqual(allOptions);
    const search = page.locator('#global-search');
    await search.fill('KAZ');
    await expect.poll(optionValues).toEqual(['Core Curriculum · Kazakh language (2)', 'Other program…']);
    await expect(page.getByRole('button', { name: 'Remove Counts as Technical elective filter' })).toBeVisible();
    await search.fill('');
    await page.reload();
    await expect(page.locator('.active-filters')).toContainText('Counts as Technical elective');
    await expect(courseLinks).toHaveText(['MATH 161']);
    await courseLinks.first().click();
    await expect(chipRow).toBeVisible();
    await expect(chipRow.getByText('Technical elective', { exact: true })).toBeVisible();

    await page.goto(`${overviewRoute}courses/?tag=Tech+elective`);
    await reveal();
    await expect(page.locator('.active-filters')).toContainText('Counts as Technical elective');
    await page.locator('#profile > summary').click();
    await dialog.getByRole('button', { name: 'Edit profile' }).click();
    await dialog.getByRole('combobox', { name: 'Year' }).selectOption('2');
    await dialog.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.locator('#counts-as-scope')).toHaveText('Computer Science · 2025 entry');
    await expect.poll(optionValues).toEqual(['Electives · Technical elective (1)', 'Other program…']);
    await expect(page.getByRole('button', { name: 'Remove Counts as Technical elective filter' })).toHaveCount(0);

    await page.locator('#profile > summary').click();
    await dialog.getByRole('button', { name: 'Edit profile' }).click();
    await dialog.getByRole('combobox', { name: 'Year' }).selectOption('1');
    await dialog.getByRole('button', { name: 'Save profile' }).click();

    await page.goto(`${overviewRoute}courses/`);
    await reveal();
    await filter.fill('Other program…');
    await filter.press('Enter');
    const browse = page.getByRole('dialog', { name: 'Browse another program' });
    await browse.getByRole('combobox', { name: 'Entry year' }).selectOption('2025');
    await browse.getByRole('combobox', { name: 'Program' }).selectOption('Physics');
    await browse.getByRole('button', { name: 'Apply' }).click();
    await expect(page.locator('#counts-as-scope')).toHaveText('Other program · Physics · 2025 entry');
    await filter.fill('Natural Sciences elective');
    await filter.press('Enter');
    await expect(courseLinks).toHaveText(['PHYS 101']);
    await page.reload();
    await expect(page.locator('.active-filters')).toContainText('Counts as Natural Sciences elective');
    await expect(courseLinks).toHaveText(['PHYS 101']);
    await expect(page.locator('#profile > summary')).toBeVisible();
    await courseLinks.first().click();
    await expect(page.locator('.course-title .kit-tag')).toBeVisible();
    await expect(chipRow.getByText('Major requirements', { exact: true })).toBeVisible();
});

test('Profile, course registration and overrides work across the Course and Courses pages', async ({ page }) => {
    await routeFixturePriorities(page);
    await page.clock.setFixedTime(new Date(clocks.before));
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    const strip = page.locator('.registration-strip');
    const profileButton = page.locator('#profile > summary');
    await expect(panel).toContainText('Set your year and major');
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
    await expect(panel.locator('.verdict-slot')).toHaveText(/^At your slot, P2 Y3, .*11:00 in \d+[dhm](?: \d+[hm])?\.$/);
    await expect(panel.locator('[data-forecast]')).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'At your slot' })).toHaveCount(0);
    await panel.getByRole('button', { name: 'Priority list', exact: true }).click();
    await expect(panel).toContainText('The registrar’s list puts Year 3 Computer Science students in P2');
    await expect(strip.locator('.slot-desktop [data-you]')).toContainText('You');
    const heatmap = await everySlot(page);
    await expect(heatmap.locator('thead [data-active]')).toHaveText('P2 Y3');

    await panel.getByRole('button', { name: 'Edit slot' }).click();
    await panel.getByRole('button', { name: 'P1', exact: true }).click();
    await expect(panel).toContainText('You set this slot.');
    await expect(panel.locator('.verdict-slot')).toHaveText(/^At your slot, P1 Y3, .*11:00 in \d+[dhm](?: \d+[hm])?\.$/);
    await expect(heatmap.locator('thead [data-active]')).toHaveText('P1 Y3');
    await page.reload();
    await panel.getByRole('button', { name: 'Edit slot' }).click();
    await expect(panel).toContainText('You set this slot.');

    const coursesRoute = `${overviewRoute}courses/`;
    await page.goto(coursesRoute);
    await expect(page.getByRole('button', { name: 'Likely open', exact: true })).toHaveCount(0);
    const math = page.locator('[data-course-row="MATH 161"]');
    await expect(math.locator('td.verdict-c')).toContainText('P1 Y3');
    await page.goto(courseRoute);
    await panel.getByRole('button', { name: 'Edit slot' }).click();
    await panel.getByRole('button', { name: 'Reset' }).click();
    await expect(panel.locator('.verdict-slot')).toHaveText(/^At your slot, P2 Y3, .*11:00 in \d+[dhm](?: \d+[hm])?\.$/);
    await expect(panel.getByText('Set by you')).toHaveCount(0);

    await page.getByRole('button', { name: 'Watch MATH 161', exact: true }).click();
    await page.goto(overviewRoute);
    await expect(page.getByRole('table', { name: 'Watched courses' }).locator('td.verdict-c')).toContainText('P2 Y3');
    await expect(page.locator('#watching [data-forecast]')).toHaveCount(0);

    await page.goto('/courses/fall-2026/kaz-368/');
    await expect(panel.getByRole('heading', { name: 'Permission only' })).toBeVisible();
    await panel.locator('.links').getByRole('button', { name: 'Priority list', exact: true }).click();
    await expect(panel.locator('.verdict-detail')).toContainText('Ask the instructor for permission');
    await page.goto('/courses/fall-2026/ant-101/');
    await expect(panel.getByRole('heading', { name: 'Not open to you' })).toBeVisible();
    await panel.getByRole('button', { name: 'Priority list', exact: true }).click();
    await expect(panel).toContainText('no slot');
    await expect(panel).toContainText('PHYS');

    await page.goto(coursesRoute);
    await expect(math.locator('td.verdict-c')).toContainText('P2 Y3');
    await page.getByRole('button', { name: 'At your slot', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: 'At your slot' })).toHaveAttribute('aria-sort', 'ascending');
    const advanced = page.locator('.more-filters > summary');
    if (await advanced.isVisible()) await advanced.click();
    const mySlot = page.getByRole('group', { name: 'Your priority', exact: true });
    await expect(mySlot.getByRole('button')).toHaveText(['Any', 'P1', 'P2', 'P3']);
    await mySlot.getByRole('button', { name: 'P2', exact: true }).click();
    await expect(page).toHaveURL(/slot=p2/);
    await expect(page.locator('[data-course-row="ANT 101"]')).toHaveCount(0);
    await expect(page.locator('[data-course-row="KAZ 368"]')).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(math.locator('.phone-verdict')).toContainText('P2 Y3');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.goto(courseRoute);
    await expect(panel.locator('.verdict-slot')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.clock.setFixedTime(new Date(clocks.live));
    await page.reload();
    await expect(panel).toContainText(/At your slot, P3, .*Your slot has opened\./);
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
    const table = page.getByRole('table', { name: 'Sections by slot' });
    const section = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^1R(?:\b|$)/ }) });
    await expect(panel.getByRole('heading', { name: 'Likely full' })).toBeVisible();
    await expect(panel.locator('.verdict-word [data-tone=full]')).toHaveCount(1);
    await expect(panel.getByText('Often full by P2 Y4+.', { exact: false })).toBeVisible();
    await panel.locator('.links').getByRole('button', { name: 'Priority list', exact: true }).click();
    const priorityList = panel.getByRole('table', { name: 'Priority list for MATH 161' });
    await expect(priorityList.getByRole('columnheader')).toHaveText(['Priority', 'Year', 'Who']);
    await expect(priorityList.getByRole('row', { name: 'P2' })).toHaveText('P2Y3CSCIYou');
    await expect(priorityList.locator('[data-you].hl')).toHaveText('Y3');
    await expect(panel.getByText('Students not listed have no slot.')).toBeVisible();
    await panel.getByRole('button', { name: 'Why', exact: true }).click();
    await expect(panel.getByRole('listitem').first()).toContainText(['In Fall 2025, at least half of the sections taught by Test Instructor were full by P2 Y4+.']);
    await expect(panel.getByText(/The forecast uses an older priority list/)).toBeVisible();
    await panel.getByRole('button', { name: 'How it works' }).click();
    await expect(panel.getByText('Forecast from 1 Aug', { exact: false })).toBeVisible();
    await expect(panel.getByText(/^Each percentage in Every slot/)).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Status' })).toBeVisible();
    await expect(section.getByText('Likely full', { exact: true })).toBeVisible();
    await expect(section.getByRole('cell', { name: 'P2 Y4+', exact: true })).toBeVisible();

    await panel.getByRole('button', { name: 'Edit slot' }).click();
    await panel.getByRole('button', { name: 'P1', exact: true }).click();
    await expect(panel.getByRole('heading', { name: 'Likely open' })).toBeVisible();
    await expect(section.getByText('Likely open', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Reset' }).click();
    await expect(panel.getByRole('heading', { name: 'Likely full' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(section.getByText('Likely full', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.goto('/courses/fall-2026/kaz-368/');
    await expect(panel.getByRole('heading', { name: 'Permission only' })).toBeVisible();
    await expect(panel.getByText('Instructor permission is required.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'How it works' })).toHaveCount(0);
    await expect(table.getByRole('columnheader', { name: 'Full by' })).toBeVisible();
    await panel.getByRole('button', { name: 'View professors' }).click();
    await expect(page.getByRole('table', { name: 'Professors' })).toBeVisible();
    await page.goto('/courses/fall-2026/ant-101/');
    await expect(panel.getByRole('heading', { name: 'Not open to you' })).toBeVisible();
    await expect(panel.getByText(/Often full by/)).toHaveCount(0);
    await page.goto('/courses/fall-2026/ant-233/');
    await expect(panel.getByRole('heading', { name: 'Not in the priority list' })).toBeVisible();
    await expect(page.locator('#sections-by-slot tbody')).toContainText('P2 Y4+');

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
    await watching.getByText('How the forecast works', { exact: true }).click();
    await expect(watching.getByText('Forecast from 1 Aug.', { exact: true })).toBeVisible();
});

test('The graph stays put whatever its reading says', async ({ page }) => {
    await page.goto(courseRoute);
    const graph = page.locator('#registration-graph');
    const readout = graph.locator('.chart-readout');
    await page.evaluate(() => document.fonts.ready);
    const top = () => graph.locator('.chart-readout + *').evaluate(plot => plot.getBoundingClientRect().top + scrollY);
    for (const width of [360, 393, 700, 1000, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        // The section table is redrawn in the next frame when the width crosses a breakpoint.
        await page.evaluate(() => new Promise(done => { requestAnimationFrame(done); }));
        await readout.evaluate(element => element.replaceChildren());
        const empty = await top();
        await readout.evaluate(element => {
            element.textContent = 'P2 Y4+ 22 Dec 21:40. 1,116/1,150 taken (97%). Taken down 11 since the last check. '
                + 'Capacity down 10. Spring 2026 29%, 18 Dec 08:43. A required section type is full.';
        });
        expect(await top(), `${width}px`).toBe(empty);
        // Text is drawn a little wider on some systems, so keep a margin.
        await readout.evaluate(element => { element.style.paddingInlineEnd = '5%'; });
        expect(await top(), `${width}px with wider text`).toBe(empty);
        await readout.evaluate(element => { element.style.paddingInlineEnd = ''; });
    }
});

test('The register controls that expand stay on one line on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 800 });
    await routeFixturePriorities(page, { live: true });
    await page.clock.setFixedTime(new Date('2026-08-05T10:00:00+05:00'));
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    await expect(panel.getByRole('button', { name: 'Set your year and major', exact: true })).toBeVisible();
    const explanation = await panel.getByRole('button', { name: 'How it works', exact: true }).boundingBox({ timeout: 5000 });
    const list = await panel.getByRole('button', { name: 'Priority list', exact: true }).boundingBox({ timeout: 5000 });
    expect(list.y).toBe(explanation.y);
});

test('Live forecasts update the verdict and source on Course, Courses and Watching', async ({ page }) => {
    await routeFixturePriorities(page, { live: true });
    await saveForecastProfile(page);
    await page.clock.setFixedTime(new Date('2026-08-05T10:00:00+05:00'));
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    const section = page.getByRole('table', { name: 'Sections by slot' }).getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: /^1R(?:\b|$)/ }) });
    await expect(panel.getByRole('heading', { name: 'Likely open' })).toBeVisible();
    await panel.getByRole('button', { name: 'Why', exact: true }).click();
    await expect(panel.getByRole('listitem').first()).toHaveText('At the last forecast update, 1R was 47% full and 0 of 1 sections were full.');
    await panel.getByRole('button', { name: 'How it works' }).click();
    await expect(panel.getByText('Updated 5 Aug 09:30', { exact: false })).toBeVisible();
    await expect(section.getByText('Likely open', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Watch MATH 161', exact: true }).click();
    await page.goto(`${overviewRoute}courses/?likely=1`);
    const math = page.locator('[data-course-row="MATH 161"] .verdict-c');
    await expect(math).toContainText('Likely open');
    await page.getByText('How the forecast works', { exact: true }).click();
    await expect(page.getByText('Updated 5 Aug 09:30.', { exact: true })).toBeVisible();

    await page.goto(overviewRoute);
    const watching = page.locator('#watching');
    const watched = watching.getByRole('row').filter({ hasText: 'MATH 161' });
    await expect(watched.getByText('Likely open', { exact: true }).filter({ visible: true })).toBeVisible();
    await watching.getByText('How the forecast works', { exact: true }).click();
    await expect(watching.getByText('Updated 5 Aug 09:30.', { exact: true })).toBeVisible();
});

test('Current seats and opened slots take precedence over a forecast', async ({ page }) => {
    await routeFixturePriorities(page, { forecast: true, full: true });
    await saveForecastProfile(page);
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    const section = page.getByRole('table', { name: 'Sections by slot' }).getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: /^1R(?:\b|$)/ }) });
    await expect(panel.getByRole('heading', { name: 'Recitation: full', exact: true })).toBeVisible();
    await expect(panel.locator('[data-forecast]')).toHaveCount(0);
    await expect(section.getByText('Full', { exact: true })).toBeVisible();
    await expect(section.locator('[data-forecast]')).toHaveCount(0);

    await page.clock.setFixedTime(new Date(clocks.live));
    await page.reload();
    await expect(panel.getByRole('heading', { name: 'Recitation: full', exact: true })).toBeVisible();
    await expect(panel.getByText(/Your slot has opened. Full now./)).toBeVisible();
    await expect(page.locator('#sections-by-slot td.heat-status .kit-tag[data-tone=risky], #sections-by-slot td.heat-status .kit-tag:text-matches("Likely")')).toHaveCount(0);
});

test('Spring ECON 101 opens Priority list directly and keeps it open after setting a profile', async ({ page }) => {
    await routeFixturePriorities(page, { term: 'spring-2027' });
    await page.clock.setFixedTime(new Date('2026-12-15T12:00:00+05:00'));
    expect((await page.goto('/courses/spring-2027/econ-101/')).ok()).toBe(true);
    const panel = page.locator('#course-register');
    const priority = panel.locator('.links').getByRole('button', { name: 'Priority list', exact: true });
    const grid = panel.locator('.priority-grid');
    await priority.click();
    await expect(grid).toBeVisible();
    await panel.getByRole('button', { name: 'Set your year and major', exact: true }).click();
    const profile = page.locator('#profile .profile-body');
    await profile.getByRole('combobox', { name: 'Year' }).selectOption('3');
    await profile.getByRole('combobox', { name: 'Major' }).selectOption({ label: 'Physics' });
    await profile.getByRole('button', { name: 'Save profile' }).click();
    await expect(priority).toHaveAttribute('aria-expanded', 'true');
    await expect(grid.getByRole('row', { name: 'P1' })).toHaveText('P1All yearsPHYSYou');
});

test('Course keeps its published priority list after registration closes without a profile', async ({ page }) => {
    await routeFixturePriorities(page);
    await page.clock.setFixedTime(new Date(clocks.ended));
    await page.goto(courseRoute);
    const panel = page.locator('#course-register');
    await panel.getByText('Priority list', { exact: true }).click();
    const grid = panel.getByRole('table', { name: 'Priority list for MATH 161' });
    await expect(grid.getByRole('row', { name: 'P2' })).toHaveText('P2Y3CSCI');
    await expect(grid.locator('[data-you]')).toHaveCount(0);
    await expect(panel).toContainText('List downloaded 1 Aug 2026.');

    await page.evaluate(() => localStorage.setItem('seatwatch.profile', JSON.stringify({
        year: 2, school: 'SCAI', major: 'Computer Science', undeclared: false,
    })));
    await page.reload();
    await panel.getByText('Priority list', { exact: true }).click();
    await expect(grid.locator('[data-you]')).toHaveCount(0);
    await expect(panel.getByText('The registrar’s list has no slot for Year 2 Computer Science students.')).toBeVisible();
});

test('Courses and Course hide registration features without a priorities blob', async ({ page }) => {
    await page.goto(`${overviewRoute}courses/?slot=open`);
    await expect(page.getByRole('table', { name: 'Course results' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'At your slot' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Your priority' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Set your year and major' })).toHaveCount(0);
    await page.goto(courseRoute);
    await expect(page.getByRole('heading', { name: 'Sections by slot' })).toBeVisible();
    await expect(page.locator('#course-register')).toBeHidden();
});

test('Course heatmap bolds the active column and labels slots before a section was offered', async ({ page }) => {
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

    const heatmap = await everySlot(page);
    const lateSection = heatmap.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^5L(?:\b|$)/ }) });
    await heatmap.locator('thead').getByRole('button', { name: 'P1 Y4+', exact: true }).click();
    const early = lateSection.locator('[data-column="0"]');
    await expect(early).toHaveText('—');
    await expect(heatmap.locator('.heat-readout')).toContainText('5L: No seat count recorded');
    await expect(early).toHaveCSS('box-shadow', 'none');
    const active = heatmap.locator('tbody .heat-cell[data-column="0"][data-active]').filter({ hasText: /\d/ }).first();
    await expect(active).toHaveCSS('font-weight', '600');
    await expect(active).toHaveCSS('box-shadow', 'none');
    await expect(active).toHaveCSS('border-inline-width', '0px');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(early).toHaveText('—');
});

async function sortCourseColumns(table, count) {
    const headers = table.locator('thead th:has(.sort-header)').filter({ visible: true });
    await expect(headers).toHaveCount(count);
    for (const header of await headers.all()) {
        const button = header.getByRole('button');
        await button.click();
        const direction = await header.getAttribute('aria-sort');
        expect(['ascending', 'descending']).toContain(direction);
        await expect(table.locator('th[aria-sort]')).toHaveCount(1);
        await button.press('Enter');
        await expect(button).toBeFocused();
        await expect(header).toHaveAttribute('aria-sort', direction === 'ascending' ? 'descending' : 'ascending');
    }
}

test('Course tables share headers and keep professors on one line at 1440 px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(courseRoute);
    const sections = page.getByRole('table', { name: 'Sections by slot' });
    await sortCourseColumns(sections, 5);
    const expected = await sections.getByRole('columnheader').allTextContents();
    await page.locator('#professors summary').click();
    const professors = page.getByRole('table', { name: 'Professors' });
    await sortCourseColumns(professors, 4);
    const heatmap = (await everySlot(page)).getByRole('table', { name: 'Every slot' });
    expect((await heatmap.getByRole('columnheader').allTextContents()).slice(0, 6)).toEqual(expected);
    await sortCourseColumns(heatmap, 5);
    for (const name of await page.locator('.grid-table :is(.prof-name,.heat-prof .instructor-name):visible').all()) {
        const lines = await name.evaluate(node => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getClientRects().length;
        });
        expect(lines).toBe(1);
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await sortCourseColumns(heatmap, 1);
});

test('Course reflows to sortable section rows on phone', async ({ page }) => {
    await page.goto(courseRoute);
    const main = page.getByRole('main');
    const heatmap = await everySlot(page);
    await heatmap.locator('thead').getByRole('button', { name: 'P1 Y4+', exact: true }).click();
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
        if (width === 1440) {
            expect(geometry.left).toBeGreaterThanOrEqual(112);
            expect(geometry.right - geometry.left).toBeLessThanOrEqual(1200);
            expect(geometry.client - geometry.right).toBeCloseTo(geometry.left, 0);
        }
        if (width === 320) {
            const scroller = heatmap.locator('.heat-scroll');
            expect(await scroller.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true);
        }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(heatmap.getByRole('button', { name: 'Professor' })).toBeHidden();
    await expect(heatmap.getByRole('columnheader')).toHaveCount(fixtureMilestoneNames.length + 1);
    const slotHeader = await heatmap.locator('thead [data-column="0"]').boundingBox();
    const slotCell = await heatmap.locator('tbody [data-column="0"]').first().boundingBox();
    expect(slotHeader.x).toBeCloseTo(slotCell.x);
    await expect(heatmap.locator('thead [data-active]')).toHaveText('P1 Y4+');
    await expect(heatmap.locator('.heat-readout')).toContainText('P1 Y4+:');
    await main.getByRole('tab', { name: 'Current', exact: true }).click();
    const sections = main.getByRole('table', { name: 'Sections by slot' });
    await expect(sections.getByRole('columnheader')).toHaveCount(5);
    await sections.getByRole('button', { name: 'Status', exact: true }).press('Enter');
    await expect(sections.getByRole('columnheader', { name: 'Status' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(main.locator('#registration-graph svg')).toBeVisible();
    await expect(main.locator('#professors summary')).toBeVisible();
    for (const control of await main.locator('.course-actions button').all()) {
        const hitHeight = await control.evaluate(node => {
            const box = node.getBoundingClientRect();
            const pseudo = getComputedStyle(node, '::before');
            return box.height - parseFloat(pseudo.top) - parseFloat(pseudo.bottom);
        });
        expect(hitHeight).toBeGreaterThanOrEqual(44);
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
    await expect(page.getByRole('heading', { name: 'Sections by slot' })).toBeVisible();
    await expect(page.locator('.legend-series > span')).toHaveText(['Spring 2026']);
    await everySlot(page);
    await expect(page.getByRole('table', { name: 'Every slot' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Spring 2025' })).toHaveCount(0);
    await expect(page.locator('#professors')).toHaveCount(0);

    await page.goto('/courses/fall-2026/ant-233/');
    await expect(page.locator('.legend-series > span')).toHaveText(['Fall 2026']);
    await expect(page.getByRole('group', { name: 'Section type' })).toHaveCount(0);
    await everySlot(page);
    await expect(page.locator('.heat-readout')).toContainText('Not offered in Fall 2025');
    await expect(page.locator('#professors')).toHaveCount(0);

    await page.goto('/courses/fall-2026/ant-233/?term=fall-2025');
    await expect(page.locator('#course-unavailable')).toContainText("ANT 233 isn't offered in Fall 2025.");
    await expect(page.locator('#course-unavailable a')).toHaveAttribute('href', '/semesters/fall-2025/courses/');

    await page.route('**/data/fall-2026/manifest.json', route => route.abort());
    await page.goto(courseRoute);
    await expect(page.locator('#status')).toHaveText('Fall 2026. Couldn’t load registration data.');
    await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('Course shows classified changes in the log and keeps removed rows after live rows', async ({ page }) => {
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
    detail.extraChangePreviousSeenAt = ['2026-08-14 09:00:00'];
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
    const history = page.locator('#changes .all-changes');
    const heatmap = await everySlot(page);
    await expect(heatmap.locator('.legend')).not.toContainText(/New professor|Seats added|Seats cut/);
    await expect(heatmap.locator('.heat-mark')).toHaveCount(0);
    await expect(history).toHaveJSProperty('open', false);
    await heatmap.getByRole('tab', { name: 'Current' }).click();
    await history.locator('summary').first().click();
    await history.getByRole('link', { name: 'Changes for 1L', exact: true }).click();
    await expect(page).toHaveURL(`${await sharedAddress(page)}#changes-1L`);
    await expect(history).toHaveJSProperty('open', true);
    await expect(history.locator('#changes-1L')).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(await sharedAddress(page));
    await history.evaluate(details => { details.open = false; });
    await page.goForward();
    await expect(page).toHaveURL(`${await sharedAddress(page)}#changes-1L`);
    await expect(history).toHaveJSProperty('open', true);
    await expect(history.locator('#changes-1L')).toBeFocused();
    const slotChanges = history.getByRole('list', { name: 'P3', exact: true });
    await expect(history.getByRole('list', { name: 'Before P1' })).toBeVisible();
    await expect(history.getByText(/Each slot shows the net change/)).toBeVisible();
    await expect(history.getByRole('listitem').filter({ hasText: /3L\s*Raised \+5/ }).locator('time')).toHaveText('14–20 Aug');
    await expect(history.getByText('Found Thu 20 Aug 12:00. The previous recorded check was Fri 14 Aug 09:05.')).toBeVisible();
    await expect(page.locator('#registration-graph .chart-event title').last()).toContainText('14–20 Aug');
    await expect(history.locator('#changes-1L')).toContainText('New professor');
    await expect(history.locator('s')).toHaveText('Former Professor');
    await expect(slotChanges.getByRole('listitem')).toHaveCount(5);
    await page.reload();
    await expect(history.locator('#changes-1L')).toBeInViewport();
    const lastSection = page.getByRole('table', { name: 'Sections by slot' }).locator('tbody tr').last();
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
    await expect(page.locator('#sections-by-slot .section-caption')).toContainText('All sections removed.');
    const graph = page.locator('#registration-graph');
    await expect(graph.locator('.chart-event title').last()).toContainText(/changes/);
    const end = await graph.locator('.chart-now').getAttribute('x1');
    await expect(graph.locator('.chart-event').last()).toHaveAttribute('x1', end);

    await page.clock.setFixedTime(new Date(clocks.ended));
    await page.reload();
    await expect(history.getByRole('heading', { name: 'P3' })).toBeVisible();
    await expect(history.getByRole('heading', { name: 'Before P1' })).toBeVisible();
    await expect(graph.locator('.chart-event title').last()).toContainText(/changes/);
    await expect(graph.locator('.chart-end')).toHaveCount(1);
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
    const heatmap = await everySlot(page);
    await expect(heatmap.locator('thead .heat-cell').nth(-2)).toHaveText('Drop');
    await expect(heatmap.locator('thead .heat-cell').last()).toHaveText('Close');
    await expect(heatmap.locator('.heat-readout')).toContainText('Drop:');
    await expect(heatmap.locator('tfoot .heat-cell').nth(-2)).toHaveText(/^\d+\/\d+$/);
    await expect(heatmap.locator('tfoot .heat-cell').last()).toHaveText('—');
    await expect(heatmap.locator('tbody .heat-cell[data-column="10"]').first()).toHaveText('—');
});

for (const width of [390, 1440]) {
    for (const colorScheme of ['light', 'dark']) {
        test(`centres title rows and badge labels at ${width}px in ${colorScheme}`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await page.emulateMedia({ colorScheme });
            await page.goto(coursesRoute);
            await page.getByRole('button', { name: 'Watch MATH 161' }).click();
            await page.evaluate(() => document.fonts.ready);
            await expectAlignedTitleRows(page);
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
            const title = page.locator('.course-title');
            const actions = page.locator('.course-actions');
            const badge = title.locator('.kit-tag');
            await expect(badge).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            await expectAlignedTitleRows(page);
            if (width === 1440) {
                await expectCourseHeaderAligned(title, actions);
                await expectCourseHeaderAligned(title.locator('#course-title'), badge);
            } else {
                const [titleBox, actionBox] = await Promise.all([title.boundingBox(), actions.boundingBox()]);
                expect(actionBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
            }
            await expectCentred(actions.locator('.course-terms'), actions.locator('#course-watch button'));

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
                'Course↑', 'Seats left↑', ...(state === 'live' ? ['In P3↑'] : []),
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
        await filter.fill('instructor');
        const taughtBy = rows.first().getByText('Taught by');
        await expect(taughtBy).toBeVisible();
        const title = await rows.first().locator('.course-name').first().boundingBox();
        expect((await taughtBy.boundingBox()).y).toBeGreaterThanOrEqual(title.y + title.height - 1);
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
        await expect(page.getByRole('heading', { level: 2 })).toHaveText('1 course in MATH');
        await page.reload();
        await expect(page.getByRole('heading', { level: 2 })).toHaveText('1 course in MATH');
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

        await page.getByRole('button', { name: /In P3/ }).click();
        await expect(page).toHaveURL(/sort=gain/);
        await page.locator('#terms summary').click();
        await page.getByRole('group', { name: 'All terms' }).getByRole('link', { name: 'Summer 2026' }).click();
        await expect(page).toHaveURL(/\/semesters\/summer-2026\/courses\/$/);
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
        await expect(page.getByText('New professor and Seats changed compare Fall 2026 with Fall 2025.')).toBeVisible();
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
        await expect(page.getByRole('heading', { level: 2 })).toHaveText('1 course in MATH');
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
        const [searchBox, themeBox, termBox] = await Promise.all([
            search.boundingBox(), theme.boundingBox(), bar.locator('.header-term summary').boundingBox(),
        ]);
        expect(themeBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height);
        expect(themeBox.x).toBeLessThan(termBox.x);
        await expectCentred(theme, bar.locator('.header-term summary'));
        expect(themeBox.height).toBe(22);
        const chromeHeight = async () => (await bar.boundingBox()).height + (await strip.boundingBox()).height;
        expect(await chromeHeight()).toBeLessThanOrEqual(172);
        await strip.locator('summary').click();
        expect(await chromeHeight()).toBeLessThanOrEqual(282);
        await strip.locator('summary').click();
        await expect(page.getByRole('columnheader', { name: 'Professors' })).toBeHidden();

        const watch = page.getByRole('button', { name: 'Watch MATH 161' });
        await expectTouchTarget(watch);
        await watch.click();
        await page.reload();
        const watching = page.getByRole('button', { name: 'Stop watching MATH 161', exact: true });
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
                await expect(changes).toContainText('No section changes in this period.');
                await expect(recap.getByRole('table')).toHaveCount(0);
            } else {
                await departments.locator('summary').click();
                await expect(departments.getByRole('rowheader').first()).toHaveText('All');
                await expect(departments.getByRole('link', { name: 'ANT' }))
                    .toHaveAttribute('href', `${overviewRoute}courses/?d=ANT`);
                await expect(departments.locator('.recap-bar i').first()).toBeVisible();
                await expect(recap.getByRole('columnheader')).toHaveText(['Slot', 'Seats left change', 'Sections filled']);
                await expect(recap.locator('[aria-current=step]')).toHaveCount(state === 'live' ? 1 : 0);
                if (state === 'live') {
                    await expect(changes.getByRole('heading')).toHaveText('Latest section changes');
                    await expect(changes).toContainText('Each slot shows the net change');
                    await expect(changes.getByRole('button', { name: 'Seats taken 25' })).toBeVisible();
                } else {
                    await expect(recap).toContainText('Registration closed.');
                    await expect(changes).toHaveCount(0);
                }
            }

            await page.setViewportSize({ width: 390, height: 844 });
            await expect(recap).toBeVisible();
            if (state !== 'before') await expect(departments.getByRole('link', { name: 'ANT' })).toBeVisible();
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
        summary.previousSeenAt = ['2026-08-20T10:37:00', summary.timestamps[0]];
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
        await expect(changes.getByRole('heading')).toHaveText('Latest section changes');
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

test('Sections by slot aligns shared desktop columns and gives phone matrices just a sticky section column', async ({ page }) => {
    for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(courseRoute);
        const section = page.locator('#sections-by-slot');
        const tabs = section.getByRole('tab');
        await expect(tabs).toHaveCount(3);

        const headers = section.locator('thead th:not([aria-hidden])');
        const geometry = () => headers.evaluateAll(cells => cells.flatMap(cell => {
            const { x, width } = cell.getBoundingClientRect();
            return width ? [{ x, width }] : [];
        }));
        const shared = await geometry();
        await tabs.nth(1).click();
        const every = await geometry();
        const leading = width < 600 ? 1 : shared.length;
        if (width >= 600) expect(every.slice(0, leading)).toEqual(shared);
        else await expect(section.locator('thead th[data-sort-key]')).toHaveCount(1);
        const slots = every.slice(leading);
        expect(slots.length).toBeGreaterThan(0);
        for (const slot of slots) expect(Math.abs(slot.width - slots[0].width)).toBeLessThan(0.3);

        await tabs.nth(2).click();
        const prior = await geometry();
        expect(prior.slice(0, leading)).toEqual(every.slice(0, leading));
        for (const [index, slot] of prior.slice(leading).entries()) {
            expect(slot.x - prior[leading].x).toBeCloseTo(every[leading + index].x - every[leading].x);
            expect(Math.abs(slot.width - slots[index].width)).toBeLessThan(0.3);
        }
    }
});

test('Heatmap column and term picks stay local, and a filter change keeps them', async ({ page }) => {
    await routeCourseChanges(page);
    await page.goto(courseRoute);
    const heatmap = await everySlot(page);
    const picked = heatmap.locator('thead [data-active]');
    const answer = heatmap.locator('.heat-readout');
    for (const [index, name] of [[9, 'Drop'], [2, 'P1 Y2']]) {
        const header = heatmap.locator('thead .heat-cell button').nth(index);
        await header.focus();
        await page.keyboard.press('Enter');
        await expect(header).toBeFocused();
        await expect(header).toHaveAttribute('aria-pressed', 'true');
        await expect(picked).toHaveText(name);
        await expect(answer).toContainText(`${name}:`);
    }
    expect(await page.evaluate(() => localStorage.getItem('seatwatch.profile'))).toBeNull();

    await heatmap.getByRole('button', { name: 'Section', exact: true }).click();
    const codes = heatmap.locator('tbody th[scope=row]');
    const descending = await codes.allTextContents();
    await page.locator('#changes .all-changes > summary').click();
    const chip = page.getByRole('button', { name: 'Seats added (1)' });
    await chip.click();
    await expect(chip).toBeFocused();
    expect(await codes.allTextContents()).toEqual(descending);
    await expect(heatmap.locator('th.heat-code[aria-sort]')).toHaveAttribute('aria-sort', 'descending');
    await expect(picked).toHaveText('P1 Y2');

    const tabs = heatmap.getByRole('tablist', { name: 'Sections by slot' }).getByRole('tab');
    await expect(tabs).toHaveText(['Current', 'Every slot', 'Fall 2025']);
    await tabs.last().click();
    await expect(heatmap.getByRole('table', { name: 'Fall 2025' })).toBeVisible();
    await expect(picked).toHaveText('P1 Y2');
    await expect(heatmap.locator('.heat-readout')).toContainText('Fall 2026: ');
});

test('Course change kinds filter the log and follow the reader', async ({ page }) => {
    await routeCourseChanges(page);
    await page.goto(courseRoute);
    const assigned = page.getByRole('button', { name: 'Professor assigned (1)' });
    await page.locator('#changes .all-changes > summary').click();
    const filters = page.getByRole('group', { name: 'Change type', exact: true });
    const all = filters.getByRole('button', { name: 'All', exact: true });
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    await expect(assigned).toHaveAttribute('aria-pressed', 'false');
    await assigned.click();
    await expect(filters.locator('[aria-pressed=true]')).toHaveText('Professor assigned (1)');
    await expect(page.locator('#changes li').filter({ hasText: /Professor assigned/i })).toHaveCount(1);
    await expect(page.locator('#changes li').filter({ hasText: /Raised \+5/ })).toHaveCount(0);

    await page.goto('/courses/fall-2026/ant-233/');
    await expect(page.locator('h1')).toContainText('ANT 233');
    await page.locator('#changes .all-changes > summary').click();
    await expect(assigned).toHaveAttribute('aria-pressed', 'true');
    await all.click();
    await expect(filters.locator('[aria-pressed=true]')).toHaveText('All');
    await page.goto(overviewRoute);
    await expect(page.getByText('since 08:00')).toHaveCount(0);
});

test('long course titles, instructors and cohorts reflow without page overflow', async ({ page }) => {
    await routeFixturePriorities(page, { many: true, forecast: true });
    await saveForecastProfile(page);
    for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        for (const [path, ready] of [
            [overviewRoute, '#watching'],
            [coursesRoute, '#courses-table'],
            [courseRoute, '#sections-by-slot'],
        ]) {
            await page.goto(path);
            await expect(page.locator(ready)).toBeVisible();
            if (path === coursesRoute) {
                await expect(page.locator('[data-course-row="MATH 161"] .course-name')).toHaveText(longTitle);
                await expect(page.locator('[data-course-row="MATH 161"] .phone-verdict').filter({ visible: width < 700 }))
                    .not.toContainText('Often full by');
            }
            if (path === courseRoute) {
                await page.getByRole('button', { name: 'Priority list', exact: true }).click();
                await expect(page.getByRole('table', { name: 'Priority list for MATH 161' })).toBeVisible();
            }
            const layout = await page.locator('main').evaluate((main, phone) => {
                const squeezed = [];
                if (phone) for (const text of main.querySelectorAll('.course-name, .section-instructors-line, .priority-grid .who')) {
                    const bounds = text.getBoundingClientRect();
                    if (!bounds.width || bounds.width >= innerWidth / 2) continue;
                    const range = document.createRange();
                    range.selectNodeContents(text);
                    const lines = new Set([...range.getClientRects()].map(rect => Math.round(rect.top)));
                    if (lines.size > 3) squeezed.push(text.textContent);
                }
                return { overflow: document.documentElement.scrollWidth - innerWidth, squeezed };
            }, width === 360);
            expect(layout, path).toEqual({ overflow: 0, squeezed: [] });
        }
    }
});

test('courses without seats keep the course column wide and the detail readable', async ({ page }) => {
    await routeFixturePriorities(page, { many: true, noSeats: true });

    for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${coursesRoute}?noSeats=1`);
        await expect(page.locator('#courses-table')).toBeVisible();
        await expect(page.getByText('The registrar lists these courses without seats. In past terms, some opened later and others were removed.')).toBeVisible();
        const row = page.locator('[data-course-row="MATH 161"]');
        await expect(row.locator('.course-name')).toHaveText(longTitle);
        await expect(row.locator('.seats')).toHaveText('No seats');
        await expect(row.locator('.no-seats-detail')).toHaveText(`Taught by ${longInstructors.join(', ')}`);
        const layout = await row.evaluate(row => {
            const table = row.closest('table');
            const course = row.querySelector('.course-name');
            const range = document.createRange();
            range.selectNodeContents(course);
            const lines = new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
            return {
                overflow: document.documentElement.scrollWidth - innerWidth,
                lines,
                nameWidth: course.getBoundingClientRect().width,
                rowHeight: row.getBoundingClientRect().height,
                tableWidth: table.getBoundingClientRect().width,
                courseWidth: row.children[0].getBoundingClientRect().width,
            };
        });
        expect(layout.overflow).toBe(0);
        expect(layout.lines).toBeLessThanOrEqual(width < 700 ? 3 : 2);
        expect(layout.courseWidth).toBeGreaterThan(layout.tableWidth * 0.4);
        expect(layout.nameWidth).toBeGreaterThan(width < 700 ? 120 : 260);
        expect(layout.rowHeight).toBeLessThan(width < 700 ? 180 : 100);
    }
});

test('data tables and lists share row padding and line pitch at phone, tablet, and desktop widths', async ({ page }) => {
    test.setTimeout(90000);
    await routeFixturePriorities(page, { many: true, forecast: true });
    await routeFixturePriorities(page, { term: 'fall-2025', older: true });
    await page.addInitScript(() => {
        localStorage.setItem('seatwatch.profile', JSON.stringify({
            year: 3, school: 'SCAI', major: 'Computer Science', undeclared: false,
        }));
        localStorage.setItem('courseBookmarks', JSON.stringify(['MATH 161']));
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    async function openDetails() {
        await page.locator('main details:not([open])').evaluateAll(disclosures => {
            for (const details of disclosures) details.open = true;
        });
        await page.evaluate(() => document.fonts.ready);
    }

    const failures = [];
    async function measureRows(label) {
        const result = await page.getByRole('main').evaluate(main => {
            const failures = [];
            let rows = 0;
            for (const row of main.querySelectorAll('.grid-table tr:not(.row-continuation), .change-list > li, .deps > li')) {
                if (row.closest('.registration-strip') || !row.getClientRects().length) continue;
                const limits = row.getBoundingClientRect();
                if (!limits.height) continue;
                const continuation = row.classList.contains('row-lead') ? row.nextElementSibling : null;
                const textRects = [];
                const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
                const collect = iterator => {
                    for (let node = iterator.nextNode(); node; node = iterator.nextNode()) {
                        const owner = node.parentElement;
                        if (!node.data.trim() || owner.closest('.sr-only, .sort-arrow, .chevron, [hidden]')) continue;
                        const range = document.createRange();
                        range.selectNodeContents(node);
                        const clips = [];
                        for (let ancestor = owner; ancestor && ancestor !== row; ancestor = ancestor.parentElement) {
                            if (getComputedStyle(ancestor).overflowY === 'hidden') clips.push(ancestor.getBoundingClientRect());
                        }
                        const rects = [...range.getClientRects()].filter(rect => rect.width > 1
                            && clips.every(clip => rect.bottom > clip.top && rect.top < clip.bottom));
                        if (!rects.length || getComputedStyle(owner).visibility !== 'visible') continue;
                        textRects.push(...rects);
                        const tops = [...new Set(rects.map(rect => rect.top))];
                        const pitch = Number.parseFloat(getComputedStyle(owner).lineHeight);
                        if (Number.isFinite(pitch) && tops.some((top, i) => i && Math.abs(top - tops[i - 1] - pitch) > 1.5)) {
                            failures.push(`line pitch: ${node.data.trim().slice(0, 50)}`);
                        }
                    }
                };
                collect(walker);
                if (continuation) collect(document.createTreeWalker(continuation, NodeFilter.SHOW_TEXT));
                if (!textRects.length) continue;
                rows++;
                const start = Math.min(...textRects.map(rect => rect.top));
                const end = Math.max(...textRects.map(rect => rect.bottom));
                const bottom = continuation?.getBoundingClientRect().bottom ?? limits.bottom;
                const above = start - limits.top;
                const below = bottom - end;
                const text = row.innerText.trim().replace(/\s+/g, ' ').slice(0, 70);
                if (Math.min(above, below) < 6) failures.push(`row gap ${above.toFixed(1)}/${below.toFixed(1)}: ${text}`);
                const singleLine = Math.max(...textRects.map(rect => rect.top)) - start < 5;
                if (singleLine && Math.abs(above - below) > 3) failures.push(`row balance ${above.toFixed(1)}/${below.toFixed(1)}: ${text}`);
            }
            return { rows, failures: failures.slice(0, 12) };
        });
        expect(result.rows, label).toBeGreaterThan(0);
        if (result.failures.length) failures.push({ label, issues: result.failures });
    }

    for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(coursesRoute);
        await expect(page.locator('#courses-table')).toBeVisible();
        await openDetails();
        await measureRows(`Courses at ${width}`);
        await page.goto(overviewRoute);
        await expect(page.getByRole('table', { name: 'Watched courses' })).toBeVisible();
        await openDetails();
        await measureRows(`Overview and Watching at ${width}`);
        await page.goto(courseRoute);
        await page.getByRole('button', { name: 'Priority list', exact: true }).click();
        await page.locator('.prior-priority-list summary').click();
        await openDetails();
        const tabs = page.locator('#sections-by-slot').getByRole('tab');
        for (const tab of await tabs.all()) {
            await tab.click();
            await measureRows(`Course ${await tab.innerText()} at ${width}`);
        }
    }
    expect(failures).toEqual([]);
});

test('Watching only some sections shows a half star, a section count and an Undo for the whole-course watch', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const watched = JSON.stringify([{ semester: 'Fall 2026', course: 'MATH 161', section: '1L' }]);
    await page.addInitScript(value => localStorage.setItem('courseBookmarks', value), watched);

    await page.goto(`${overviewRoute}courses/?watched=1`);
    const star = page.getByRole('button', { name: 'Watching 1 section of MATH 161. Watch the whole course', exact: true });
    await expect(star).toHaveAttribute('aria-pressed', 'mixed');
    await expect(star.locator('svg.star-half')).toBeVisible();
    await expect(star).toHaveText('1');
    await expect(page.getByRole('link', { name: /^MATH 161/ })).toBeVisible();

    await star.click();
    const whole = page.getByRole('button', { name: 'Stop watching MATH 161', exact: true });
    await expect(whole).toHaveText('★');
    await expect(page.locator('#watch-undo')).toContainText('Watching MATH 161. Replaced 1 section.');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('courseBookmarks')))).toEqual([
        { semester: 'Fall 2026', course: 'MATH 161', section: '' },
    ]);

    await page.locator('#watch-undo').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('button', { name: 'Watching 1 section of MATH 161. Watch the whole course' })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('courseBookmarks')))).toEqual([
        { semester: 'Fall 2026', course: 'MATH 161', section: '1L' },
    ]);

    await page.goto(courseRoute);
    await expect(page.getByRole('button', { name: /^Watching 1 section of MATH 161/ })).toHaveText('Watching 1 section');
});

test('Courses counts each department’s courses and links to the registrar’s files', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const pointerPath = `/data/${semester}/manifest.json`;
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifestUrl = new URL(pointer.current, new URL(pointerPath, 'http://seatwatch.test'));
    const summary = readSiteJson(new URL(pointer.currentManifest.summary.url, manifestUrl).pathname.slice(1));
    const counts = new Map();
    for (const [department] of Object.values(summary.courses)) counts.set(department, (counts.get(department) ?? 0) + 1);

    await page.goto(`${overviewRoute}courses/`);
    const departments = page.getByRole('navigation', { name: 'Departments' });
    await expect(departments.getByText('Courses', { exact: true })).toBeVisible();
    await expect(departments.getByText('Total seats')).toHaveCount(0);
    for (const [department, count] of counts) {
        await expect(departments.locator(`[data-department="${department}"] .num`)).toHaveText(String(count));
    }
    const files = page.locator('#course-results .registrar-files');
    await expect(files).toContainText('Check the registrar’s files: sections (PDF), priorities (PDF). They can be newer than SeatWatch.');
    const base = 'https://registrar.nu.edu.kz/registrar_downloads/json?method=printDocument';
    await expect(files.getByRole('link', { name: 'sections (PDF)' })).toHaveAttribute('href', `${base}&name=school_schedule_by_term&termid=826&academiclevel=1`);

    await page.goto(courseRoute);
    await expect(page.locator('.registrar-files')).toContainText('Check the registrar’s files');
});

test('Profile, Theme and the term menu close on outside click, Escape and focus leaving, and only one stays open', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(overviewRoute);
    const panels = ['Profile', 'Theme', 'Fall 2026'].map(name => page.locator('details').filter({ has: page.locator('summary', { hasText: name }) }));
    const [profile, theme, terms] = panels;
    await expect(terms).toBeVisible();
    for (const panel of panels) {
        await panel.locator('summary').click();
        await expect(panel).toHaveAttribute('open', '');
        await page.locator('h1, h2').first().click({ force: true });
        await expect(panel).not.toHaveAttribute('open', '');
        await panel.locator('summary').click();
        await page.keyboard.press('Escape');
        await expect(panel).not.toHaveAttribute('open', '');
        await expect(panel.locator('summary')).toBeFocused();
        await panel.locator('summary').click();
        for (let step = 0; step < 12; step += 1) {
            if (!(await panel.evaluate(el => el.open))) break;
            await page.keyboard.press('Tab');
        }
        await expect(panel).not.toHaveAttribute('open', '');
    }
    await terms.locator('summary').click();
    await theme.locator('summary').click();
    await expect(terms).not.toHaveAttribute('open', '');
    await profile.locator('summary').click();
    await expect(theme).not.toHaveAttribute('open', '');
    await terms.locator('summary').click();
    await expect(profile).not.toHaveAttribute('open', '');
});

for (const [name, found, previous, now, heading, label] of [
    ['range across days', '2026-12-15T15:20:20', '2026-12-08T21:35:51', '2026-12-16T09:00:00',
        'Latest section changes', '8–15 Dec'],
    ['dated change today', '2026-12-16T10:05:00', '2026-12-16T10:00:00', '2026-12-16T11:00:00',
        'Section changes today', '10:05'],
]) {
    test(`Overview shows a ${name}`, async ({ page }) => {
        const pointerPath = `/data/${semester}/manifest.json`;
        const pointer = readSiteJson(pointerPath.slice(1));
        const reference = pointer.currentManifest.summary;
        const manifestUrl = new URL(pointer.current, `http://seatwatch.test${pointerPath}`);
        const blobPath = new URL(reference.url, manifestUrl).pathname;
        const summary = readSiteJson(blobPath.slice(1));
        const shift = Date.parse(`${found}+05:00`) - Date.parse(`${summary.asOf.replace(' ', 'T')}+05:00`);
        const shifted = time => new Date(Date.parse(time) + shift).toISOString();
        summary.milestones = summary.milestones.map(item => ({ ...item, time: shifted(item.time) }));
        summary.termEnd = shifted(summary.termEnd);
        summary.asOf = found;
        summary.currentSnapshot.observedAt = found;
        summary.timestamps = [found];
        summary.previousSeenAt = [previous];
        summary.dayWindow = { start: `${found.slice(0, 10)}T00:00:00`, end: found };
        summary.snapshotCount = 2;
        summary.semesterHistory.timestamps = summary.semesterHistory.timestamps.map(shifted);
        summary.recentEvents = [{ t: 0, course: 'MATH 161', section: '1L', kind: 'capRaised', value: 3 }];
        summary.seatMovements = [];
        const body = JSON.stringify(summary);
        reference.bytes = Buffer.byteLength(body);
        reference.sha256 = createHash('sha256').update(body).digest('hex');
        await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
        await page.route(`**${blobPath}`, route => route.fulfill({ body, contentType: 'application/json' }));
        await page.clock.setFixedTime(new Date(`${now}+05:00`));
        await page.goto(overviewRoute);
        const changes = page.locator('#changes');
        await expect(changes.getByRole('heading')).toHaveText(heading);
        await expect(changes.locator('time')).toHaveText(label);
        if (name === 'range across days') {
            await expect(page.locator('.stamp')).toHaveText('Last change found Tue 15 Dec 15:20');
            await expect(changes.getByText('Found Tue 15 Dec 15:20. The previous recorded check was Tue 8 Dec 21:35.')).toBeVisible();
        }
    });
}

test.describe('header term menu', () => {
    test('opens any published term from Overview in two clicks and closes like the other panels', async ({ page }) => {
        await page.goto(overviewRoute);
        const summary = page.locator('#terms summary');
        await summary.click();
        const menu = page.getByRole('group', { name: 'All terms' });
        await expect(menu.getByRole('link').first()).toHaveText('Fall 2026');
        await expect(menu.getByRole('link').nth(1)).toHaveText('Summer 2026');
        await expect(menu.getByRole('link', { name: 'Fall 2026' })).toHaveAttribute('aria-current', 'page');
        await page.locator('#theme summary').click();
        await expect(page.locator('#terms')).not.toHaveAttribute('open', '');
        await summary.click();
        await page.keyboard.press('Escape');
        await expect(page.locator('#terms')).not.toHaveAttribute('open', '');
        await summary.click();
        await menu.getByRole('link', { name: 'Summer 2026' }).click();
        await expect(page).toHaveURL('/semesters/summer-2026/');
        await expect(page.locator('#terms summary')).toHaveText('Summer 2026');
    });

    test('keeps the search when Courses changes term', async ({ page }) => {
        await page.goto(`${coursesRoute}?q=math`);
        await page.locator('#terms summary').click();
        await page.getByRole('group', { name: 'All terms' }).getByRole('link', { name: 'Summer 2026' }).click();
        await expect(page).toHaveURL('/semesters/summer-2026/courses/?q=math');
        await expect(page.locator('#courses-terms')).toHaveCount(0);
    });

    test('keeps the course on Course and marks each term', async ({ page }) => {
        await page.goto(courseRoute);
        await page.locator('#terms summary').click();
        const menu = page.getByRole('group', { name: 'All terms' });
        await expect(menu.getByRole('link', { name: 'Fall 2026' })).toHaveAttribute('aria-current', 'page');
        await menu.getByRole('link', { name: /^Summer 2026/ }).click();
        await expect(page).toHaveURL(/\/courses\/summer-2026\/math-161\/|\/semesters\/summer-2026\/courses\/\?q=MATH\+161/);
    });
});

test('Overview graph steps at every recorded count and the arrow keys read each one', async ({ page }) => {
    const pointerPath = `/data/${semester}/manifest.json`;
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifestUrl = new URL(pointer.current, new URL(pointerPath, 'http://seatwatch.test'));
    const summary = readSiteJson(new URL(pointer.currentManifest.summary.url, manifestUrl).pathname.slice(1));
    const runs = summary.semesterHistory.runs.length;
    expect(runs).toBeGreaterThan(1);

    await page.goto(overviewRoute);
    const graph = page.locator('#registration-graph .chart-plot svg');
    const steps = ((await graph.locator('.current-line').getAttribute('d')).match(/H/g) ?? []).length;
    expect(steps).toBe(runs);

    const readout = page.locator('.chart-readout');
    await graph.focus();
    await graph.press('Home');
    const times = [];
    for (let read = 0; read < runs; read++) {
        times.push(await readout.textContent());
        if (read < runs - 1) await graph.press('ArrowRight');
    }
    expect(new Set(times).size).toBe(runs);
    await graph.press('ArrowRight');
    await expect(readout).toHaveText(times.at(-1));
    await graph.press('ArrowRight');
    await expect(readout).toHaveText(times.at(-1));
});

test('Overview leads to the channel updates, which link to course pages', async ({ page }) => {
    for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(overviewRoute);
        await expect(page.locator('.latest-update')).toHaveText('Latest update, 5 Aug 11:15 Professor changes: 2 sections');
        await page.locator('.latest-update a').click();
        await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Professor changes: 2 sections', 'Priority list changed: 1 course']);
        await page.getByText('Professor changes in 1 more course').click();
        await expect(page.getByRole('table')).toHaveCount(2);
        await expect(page.locator('#profile .profile-body')).not.toContainText('Loading profile');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        await page.getByRole('link', { name: 'MATH 161' }).first().click();
        await expect(page).toHaveURL(/\/courses\/fall-2026\/math-161\//);
    }
});
