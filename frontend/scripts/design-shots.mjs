import { execFileSync } from 'node:child_process';
import { access, mkdir, readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, relative, resolve, sep } from 'node:path';
import { runInNewContext } from 'node:vm';

import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const boards = join(root, 'docs/plans/website-redesign-spec/evidence/artboards');
const fixtureRoot = join(root, 'output/generated-site-smoke');
const site = join(fixtureRoot, 'site');
const widths = [1280, 390];
const mediaTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
    '.png': 'image/png',
};

function escapeHtml(value) {
    return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function artboardMarkup(source) {
    const script = source.match(/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/);
    if (!script) throw new Error('Artboard is missing its rendering data');
    // These are local, checked-in design fixtures. Only their initial state is needed.
    const values = runInNewContext(
        `class DCLogic {}\n${script[1]}\nnew Component({}).renderVals();`,
        {},
        { timeout: 1000 },
    );
    return renderArtboard(source.replace(script[0], ''), values);
}

function renderArtboard(source, values) {
    // Expand the design export's sc-for/sc-if before HTML parsing, which would
    // move unknown elements out of tables. This only handles the export's syntax.
    const tag = /<\/?sc-(?:for|if)\b[^>]*>/g;
    const lookup = path => path.split('.').reduce((value, key) => value?.[key], values);
    const bind = text => text
        .replace(/\s(?:on\w+|checked)="\{\{ ([\w.]+) \}\}"/gi, (attribute, key) => (
            attribute.startsWith(' checked=') && lookup(key) ? ' checked' : ''
        ))
        .replace(/\{\{ ([\w.]+) \}\}/g, (_, key) => escapeHtml(lookup(key) ?? ''));
    let result = '';
    let previous = 0;
    for (let start = tag.exec(source); start; start = tag.exec(source)) {
        result += bind(source.slice(previous, start.index));
        const contentStart = tag.lastIndex;
        let depth = 1;
        let end;
        while ((end = tag.exec(source))) {
            depth += end[0].startsWith('</') ? -1 : 1;
            if (depth === 0) break;
        }
        if (!end) throw new Error(`Unclosed artboard directive ${start[0]}`);
        const content = source.slice(contentStart, end.index);
        const [, key] = start[0].match(/(?:value|list)="\{\{ ([\w.]+) \}\}"/);
        if (start[0].startsWith('<sc-if')) {
            if (lookup(key)) result += renderArtboard(content, values);
        } else {
            const [, variable] = start[0].match(/\bas="(\w+)"/);
            for (const item of lookup(key)) {
                result += renderArtboard(content, { ...values, [variable]: item });
            }
        }
        previous = tag.lastIndex;
    }
    return result + bind(source.slice(previous));
}

async function renderArtboards(browser, refresh) {
    const names = (await readdir(boards)).filter(name => name.endsWith('.dc.html'));
    const page = await browser.newPage({ colorScheme: 'light' });
    try {
        let markup = '';
        // Serve the source with its original font URLs and an inert support.js.
        await page.route('http://artboard.test/**', route => (
            route.request().url().endsWith('/support.js')
                ? route.fulfill({ contentType: 'text/javascript', body: '' })
                : route.fulfill({ contentType: mediaTypes['.html'], body: markup })
        ));
        for (const name of names) {
            markup = artboardMarkup(await readFile(join(boards, name), 'utf8'));
            for (const width of widths) {
                const path = join(boards, name.replace('.dc.html', `-${width}.png`));
                const exists = await access(path).then(() => true, () => false);
                if (exists && !refresh) continue;
                await page.setViewportSize({ width, height: 900 });
                await page.goto(`http://artboard.test/${name}`, { waitUntil: 'load' });
                await page.evaluate(() => document.fonts.ready);
                const height = await page.evaluate(() => document.documentElement.scrollHeight);
                await page.setViewportSize({ width, height });
                await page.screenshot({ path });
                console.log(relative(root, path));
            }
        }
    } finally {
        await page.close();
    }
}

async function serveFixture() {
    const server = createServer(async (request, response) => {
        try {
            const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
            const path = resolve(site, `.${pathname}`, pathname.endsWith('/') ? 'index.html' : '');
            if (!path.startsWith(`${site}${sep}`)) throw new Error('Invalid fixture path');
            const body = await readFile(path);
            response.writeHead(200, { 'Content-Type': mediaTypes[extname(path)] || 'application/octet-stream' });
            response.end(body);
        } catch {
            response.writeHead(404).end();
        }
    });
    await new Promise((resolveListening, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolveListening);
    });
    return server;
}

function comparisonImage(png, alt) {
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    return `<img src="data:image/png;base64,${png.toString('base64')}" width="${width}" height="${height}" alt="${alt}">`;
}

async function capture(browser, url, name, clocks, artboards) {
    const output = join(root, 'output/design-shots', name);
    await mkdir(output, { recursive: true });
    const comparison = await browser.newPage();
    try {
        for (const width of widths) {
            const board = artboards[width];
            const reference = board && await readFile(join(boards, `${board}-${width}.png`));
            for (const colorScheme of ['light', 'dark']) {
                const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme });
                try {
                    await captureStates(page, comparison, { url, clocks, width, colorScheme, reference, output });
                } finally {
                    await page.close();
                }
            }
        }
    } finally {
        await comparison.close();
    }
}

async function captureStates(page, comparison, { url, clocks, width, colorScheme, reference, output }) {
    for (const [state, time] of Object.entries(clocks)) {
        await page.clock.setFixedTime(new Date(time));
        await page.goto(url, { waitUntil: 'networkidle' });
        await page.evaluate(() => document.fonts.ready);
        const path = join(output, `${state}-${width}-${colorScheme}.png`);
        if (colorScheme === 'light' && reference) {
            const screenshot = await page.screenshot({ fullPage: true, animations: 'disabled' });
            await comparison.setViewportSize({ width: width * 2, height: 900 });
            await comparison.setContent(`<!doctype html><html lang="en"><title>SeatWatch design comparison</title>
                <style>body { margin: 0; display: flex; align-items: flex-start; background: white; }</style>
                ${comparisonImage(screenshot, 'Fixture page')}${comparisonImage(reference, 'Design artboard')}`);
            await comparison.screenshot({ path, fullPage: true });
        } else {
            await page.screenshot({ path, fullPage: true, animations: 'disabled' });
        }
        console.log(relative(root, path));
    }
}

async function fixturePages(requested) {
    const { semester, course, clocks, shellRoute } = JSON.parse(
        await readFile(join(fixtureRoot, 'states.json'), 'utf8'),
    );
    const overview = `/semesters/${semester}/`;
    const pages = {
        overview: { route: overview, artboards: { 1280: 'SysHome', 390: 'SysPhoneHome' } },
        courses: { route: `${overview}courses/`, artboards: { 1280: 'SysCourses' } },
        course: { route: `/courses/${semester}/${course}/`, artboards: { 1280: 'SysCourse', 390: 'SysPhoneCourse' } },
    };
    const selected = [];
    for (const [name, { route, artboards }] of Object.entries(pages)) {
        if (requested && name !== requested) continue;
        const html = await readFile(join(site, route, 'index.html'), 'utf8').catch(error => {
            if (error.code === 'ENOENT') return '';
            throw error;
        });
        const built = /<main\b[^>]*\bclass="(?:[^"]*\s)?page(?:\s|")/.test(html);
        if (!built && name !== 'overview') {
            console.log(`Skipping ${name}: redesign route is not built yet.`);
            continue;
        }
        selected.push({ name, route: built ? route : shellRoute, artboards });
    }
    return { clocks, selected };
}

async function captureSite(browser, { clocks, selected }) {
    const server = await serveFixture();
    try {
        const origin = `http://127.0.0.1:${server.address().port}`;
        for (const { name, route, artboards } of selected) {
            await capture(browser, new URL(route, origin).href, name, clocks, artboards);
        }
    } finally {
        server.close();
    }
}

function buildFixture() {
    for (const [command, args] of [
        ['npm', ['--prefix', 'frontend', 'run', 'build']],
        ['uv', ['run', 'python', 'scripts/generate_smoke_site.py']],
    ]) {
        execFileSync(command, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    }
}

const requested = process.argv[2];
if (requested && !['overview', 'courses', 'course', '--artboards'].includes(requested)) {
    throw new Error('Usage: make design-shots PAGE=overview|courses|course');
}
let fixtures;
if (requested !== '--artboards') {
    buildFixture();
    fixtures = await fixturePages(requested);
}

if (!fixtures || fixtures.selected.length) {
    const browser = await chromium.launch();
    try {
        await renderArtboards(browser, !fixtures);
        if (fixtures) await captureSite(browser, fixtures);
    } finally {
        await browser.close();
    }
}
