import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

import { readSiteJson, semester } from './browser-fixtures.mjs';

const site = resolve(process.env.SEATWATCH_SITE_DIR || 'public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2' };
const coursePage = `/courses/${semester}/math-161/`;

/** Serves the site like Cloudflare: a missing file's 404 carries the same year-long caching as the file. */
async function startSite() {
    const state = { missing: () => false, misses: 0 };
    const server = createServer(async (request, response) => {
        const path = normalize(new URL(request.url, 'http://site').pathname);
        const file = join(site, path.endsWith('/') ? `${path}index.html` : path);
        const immutable = /^\/(assets|data\/blobs)\//.test(path);
        const headers = { 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' };
        const body = state.missing(path) ? null : await readFile(file).catch(() => null);
        if (!body) {
            if (state.missing(path)) state.misses += 1;
            response.writeHead(404, headers).end('Not found');
            return;
        }
        response.writeHead(200, { ...headers, 'content-type': types[extname(file)] ?? 'text/plain' }).end(body);
    });
    await new Promise(done => { server.listen(0, '127.0.0.1', done); });
    return { state, origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

let site404;
test.beforeEach(async () => { site404 = await startSite(); });
test.afterEach(() => site404.close());

test('a page whose scripts were missing right after a publish recovers by itself', async ({ page }) => {
    site404.state.missing = path => /^\/assets\/.*\.(js|css)$/.test(path);
    await page.goto(site404.origin + coursePage);
    await expect.poll(() => site404.state.misses).toBeGreaterThan(0);
    await expect(page.locator('#sections-by-slot')).toHaveCount(0);

    site404.state.missing = () => false;
    await expect(page.locator('#sections-by-slot')).toBeVisible({ timeout: 15_000 });
    // The stored 404s are gone, so later visits load at once.
    await page.reload();
    await expect(page.locator('#sections-by-slot')).toBeVisible();
});

test('a page whose data was missing right after a publish fills in by itself', async ({ page }) => {
    const { currentManifest } = readSiteJson(`data/${semester}/manifest.json`);
    const missing = Object.values(currentManifest.departments).map(({ url }) => url.split('/').at(-1));
    site404.state.missing = path => missing.some(name => path.endsWith(name));
    await page.goto(site404.origin + coursePage);
    await expect.poll(() => site404.state.misses).toBeGreaterThan(0);

    site404.state.missing = () => false;
    await expect(page.locator('#sections-by-slot')).toBeVisible({ timeout: 15_000 });
});

test('a page whose scripts stay missing stops reloading', async ({ page }) => {
    await page.clock.install();
    site404.state.missing = path => /^\/assets\/.*\.js$/.test(path);
    let loads = 0;
    page.on('load', () => { loads += 1; });
    await page.goto(site404.origin + coursePage);
    for (const seconds of [1, 2, 4, 8, 15, 30]) {
        const before = loads;
        await expect.poll(async () => {
            await page.clock.fastForward(seconds * 1000).catch(() => {});
            return loads;
        }).toBeGreaterThan(before);
    }
    const settled = loads;
    await page.clock.fastForward(60_000);
    await page.waitForTimeout(500);
    expect(loads).toBe(settled);
});
