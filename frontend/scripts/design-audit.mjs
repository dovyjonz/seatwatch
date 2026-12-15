import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { measureRules } from './design-audit-rules.mjs';

export const MIGRATED_PAGES = ['404', 'overview', 'courses', 'course'];
const headerSelector = '.site-header, header.top, body > header';
const stripSelector = '#slot-shell, .slot-strip, [data-slot-strip]';
const shell = `${headerSelector}, ${stripSelector}`;

const checks = ['overflow', 'clip', 'overlap', 'focus-clip', 'contrast', 'type-case', 'fonts', 'copy', 'type-scale', 'table-width', 'table-align', 'row-height-worst', 'motion', 'heatmap-width', 'header-lines', 'search-target', 'hit-target', 'action-style',
    'control-size', 'rhythm', 'one-line', 'gaps', 'align', 'boxes', 'underline', 'disclosure', 'marks', 'rules', 'empty', 'chrome-height'];
const widths = [390, 768, 1440];
const themes = ['light', 'dark'];
const contentTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
};

async function fileInfo(path) {
    try {
        return await stat(path);
    } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    }
}

async function childDirectories(directory) {
    if (!(await fileInfo(directory))?.isDirectory()) return [];
    return (await readdir(directory, { withFileTypes: true })).filter(entry => entry.isDirectory())
        .map(entry => entry.name).sort();
}

export async function sitePages(directory) {
    const pages = [];
    for (const semester of await childDirectories(join(directory, 'semesters'))) {
        const term = encodeURIComponent(semester);
        const overviewDirectory = join(directory, 'semesters', semester);
        const overview = `/semesters/${term}/`;
        if ((await fileInfo(join(overviewDirectory, 'index.html')))?.isFile()) pages.push(['overview', overview]);
        if ((await fileInfo(join(overviewDirectory, 'courses', 'index.html')))?.isFile()) pages.push(['courses', `${overview}courses/`]);
        const courseDirectory = join(directory, 'courses', semester);
        for (const course of await childDirectories(courseDirectory)) {
            if (!(await fileInfo(join(courseDirectory, course, 'index.html')))?.isFile()) continue;
            pages.push(['course', `/courses/${term}/${encodeURIComponent(course)}/`]);
            break;
        }
    }
    if ((await fileInfo(join(directory, '404.html')))?.isFile()) pages.push(['404', '/404.html']);
    const redirects = (await fileInfo(join(directory, '_redirects')))?.isFile()
        ? await readFile(join(directory, '_redirects'), 'utf8') : '';
    const destination = redirects.match(/^\/\s+(\/semesters\/[^\s]+\/)\s/m)?.[1]
        ?? redirects.match(/^\/[^\s]+\.html\s+(\/semesters\/[^\s]+\/)\s/m)?.[1];
    const launch = pages.find(([screen, route]) => screen === 'overview' && route === destination)
        ?? pages.find(([screen]) => screen === 'overview');
    if (launch) pages.push(['mini-app', launch[1]]);
    if (!pages.length) throw new Error(`No site pages found in ${directory}`);
    return pages;
}

async function serve(directory) {
    const root = await realpath(directory);
    const server = createServer(async (request, response) => {
        try {
            const url = new URL(request.url, 'http://localhost');
            let path = resolve(root, `.${decodeURIComponent(url.pathname)}`);
            if ((await fileInfo(path))?.isDirectory()) path = join(path, 'index.html');
            const target = await realpath(path);
            const fromRoot = relative(root, target);
            if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
                response.writeHead(404).end();
                return;
            }
            if (!(await stat(target)).isFile()) {
                response.writeHead(404).end();
                return;
            }
            response.writeHead(200, { 'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream' });
            const stream = createReadStream(target);
            stream.on('error', () => response.destroy());
            response.on('close', () => stream.destroy());
            stream.pipe(response);
        } catch (error) {
            if (!response.headersSent) {
                const status = error instanceof URIError ? 400 : error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 404 : 500;
                response.writeHead(status).end();
            } else {
                response.destroy();
            }
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return { server, base: `http://127.0.0.1:${server.address().port}` };
}

function variants(mode, width) {
    const results = [];
    for (const theme of mode === 'selftest' ? ['light'] : themes) {
        for (const phase of mode === 'mockup' ? ['before', 'during', 'after'] : ['site']) {
            for (const frame of mode === 'mockup' && width === 390 ? ['web', 'mini'] : ['web']) {
                for (const data of mode === 'mockup' ? ['demo', 'worst'] : ['live']) {
                    results.push({ theme, phase, frame, data });
                }
            }
        }
    }
    return results;
}

export function framesFor(target, mode, pages) {
    const frames = [];
    for (const [screen, path] of pages) {
        for (const width of screen === 'mini-app' ? [390] : widths) {
            for (const variant of variants(mode, width)) {
                const { theme, phase, data } = variant;
                const frame = screen === 'mini-app' ? 'mini' : variant.frame;
                const url = new URL(path, target);
                if (mode === 'mockup') {
                    const params = { phase, theme, data, frame, chrome: '0' };
                    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
                    url.hash = encodeURIComponent(screen);
                }
                if (mode === 'selftest') url.searchParams.set('data', 'worst');
                if (mode === 'site' && frame === 'mini') url.hash = 'tgWebAppData=hash%3Dfixture';
                const slug = mode === 'site' ? [screen, ...url.pathname.split('/').filter(Boolean)].join('-')
                    : screen.toLowerCase().replaceAll(' ', '-');
                const id = [slug, phase, frame, width, theme, data].join('-');
                frames.push({ id, screen, width, ...variant, frame, url: url.href });
            }
        }
    }
    return frames;
}

// Both modes run in Chromium so geometry and CSS colors come from the rendered page.
function measure({ checks, focus = false, scope, mode }) {
    const findings = [];
    const enabled = new Set(checks);
    const styles = new WeakMap();
    const excluded = '[data-mockup-chrome], .sr-only, .visually-hidden';
    const inside = element => !scope || element.closest(scope);
    const query = selector => [...document.querySelectorAll(selector)].filter(inside);
    const root = document.documentElement;

    function css(element) {
        if (!styles.has(element)) styles.set(element, getComputedStyle(element));
        return styles.get(element);
    }

    function selector(element) {
        const segments = [];
        for (let node = element; node; node = node.parentElement) {
            if (node.id && document.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1) {
                segments.unshift(`#${CSS.escape(node.id)}`);
                break;
            }
            let index = 1;
            for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
                if (sibling.localName === node.localName) index += 1;
            }
            segments.unshift(`${CSS.escape(node.localName)}:nth-of-type(${index  })`);
        }
        return segments.join(' > ');
    }

    function add(check, element, numbers, details = {}) {
        const snippet = element.textContent.replace(/\s+/g, ' ').trim();
        findings.push({ check, selector: selector(element), text: Array.from(snippet).slice(0, 40).join(''), numbers, ...details });
    }

    function clips(overflow) {
        return overflow !== 'visible';
    }

    function inspectFocus() {
        const element = document.activeElement;
        if (!element || element === document.body || element === root) return { ended: true };
        const key = selector(element);
        if (element.closest(excluded) || !inside(element)) return { key, findings };
        const style = css(element);
        const outlineWidth = parseFloat(style.outlineWidth);
        if (style.outlineStyle === 'none' || !outlineWidth) return { key, findings };
        const reach = outlineWidth + parseFloat(style.outlineOffset);
        const bounds = element.getBoundingClientRect();
        for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
            const parentStyle = css(ancestor);
            if ((!clips(parentStyle.overflowX) && !clips(parentStyle.overflowY)) || !ancestor.getClientRects().length) continue;
            const box = ancestor.getBoundingClientRect();
            const left = box.left + ancestor.clientLeft;
            const top = box.top + ancestor.clientTop;
            const right = left + ancestor.clientWidth;
            const bottom = top + ancestor.clientHeight;
            const clippedX = clips(parentStyle.overflowX) ? Math.max(0, left - bounds.left + reach, bounds.right + reach - right) : 0;
            const clippedY = clips(parentStyle.overflowY) ? Math.max(0, top - bounds.top + reach, bounds.bottom + reach - bottom) : 0;
            if (clippedX > 0.01 || clippedY > 0.01) {
                add('focus-clip', element, { clippedX, clippedY, outlineWidth, outlineOffset: reach - outlineWidth }, { ancestor: selector(ancestor) });
            }
        }
        return { key, findings };
    }

    if (focus) return inspectFocus();

    if (!scope && enabled.has('overflow') && root.scrollWidth > root.clientWidth) {
        add('overflow', root, { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth });
        findings.at(-1).text = '';
    }

    const colors = new Map();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const transparent = [0, 0, 0, 0];
    let canvasBackground = [255, 255, 255, 1];
    if (enabled.has('contrast')) {
        canvas.hidden = true;
        canvas.style.color = 'Canvas';
        root.append(canvas);
        canvasBackground = pixel(getComputedStyle(canvas).color);
        canvas.remove();
    }

    function pixel(color) {
        if (color === 'none') return transparent;
        if (!colors.has(color)) {
            context.clearRect(0, 0, 1, 1);
            context.fillStyle = 'transparent';
            context.fillStyle = color;
            context.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
            colors.set(color, [r, g, b, a / 255]);
        }
        return colors.get(color);
    }

    function opacity([r, g, b, a], amount) {
        return [r, g, b, a * amount];
    }

    function over(foreground, background) {
        const a = foreground[3];
        const b = background[3] * (1 - a);
        const total = a + b;
        if (!total) return transparent;
        return foreground.slice(0, 3).map((channel, index) => (channel * a + background[index] * b) / total).concat(total);
    }

    function luminance(color) {
        const [r, g, b] = color.slice(0, 3).map(value => {
            const srgb = value / 255;
            return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function contrastRatio(element, color, amount = 1) {
        const foreground = opacity(pixel(color), amount);
        if (!foreground[3]) return 1;
        let withPaint = foreground;
        let withoutPaint = transparent;
        for (let node = element; node; node = node.parentElement) {
            const style = css(node);
            const background = pixel(style.backgroundColor);
            withPaint = opacity(over(withPaint, background), Number(style.opacity));
            withoutPaint = opacity(over(withoutPaint, background), Number(style.opacity));
        }
        const a = luminance(over(withPaint, canvasBackground));
        const b = luminance(over(withoutPaint, canvasBackground));
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }

    function contrast(element, color, minimum, paint, amount = 1) {
        if (!pixel(color)[3]) return;
        const ratio = contrastRatio(element, color, amount);
        if (ratio < minimum) add('contrast', element, { ratio, minimum }, { paint });
    }

    const fontSizes = new Set();
    const scale = [13, 15, 17, 22, 24, 26, 28];
    const siblingGroups = new Map();
    function checkClip(element, style) {
        if (element.hasAttribute('title') && element.matches('.profs, .course-name, .prof-match')) return;
        const { scrollWidth, clientWidth, scrollHeight, clientHeight } = element;
        const clippedX = scrollWidth > clientWidth + 1 && (clips(style.overflowX) || style.textOverflow === 'ellipsis');
        const clippedY = scrollHeight > clientHeight + 1 && clips(style.overflowY);
        if (clippedX || clippedY) add('clip', element, { scrollWidth, clientWidth, scrollHeight, clientHeight });
    }

    function checkCopy(element, ownText) {
        // Registrar names and reader queries are content, not interface copy.
        if (element.closest('.course-name, .prof-match, [data-search-copy]')) return;
        for (const text of ownText) {
            const dots = (text.match(/·/g) ?? []).length;
            const spacedCountdowns = (text.match(/\d+ (d|h|m)\b/g) ?? []).length;
            // Mockup scaffolding words must not reach product copy (owner 13 Dec: "Spring 2026 replay after P2 Y3").
            const jargon = element.closest('.mock-switch') ? 0 : (text.match(/\b(replay|fixture|scenario)\b/gi) ?? []).length;
            if (dots >= 2 || spacedCountdowns || jargon) {
                add('copy', element, { middleDots: dots, spacedCountdowns, jargon });
                findings.at(-1).text = Array.from(text.replace(/\s+/g, ' ')).slice(0, 40).join('');
            }
        }
    }

    function checkText(element, style, ownText) {
        if (enabled.has('clip')) checkClip(element, style);
        if (enabled.has('copy')) checkCopy(element, ownText);

        checkTypography(element, style);
    }

    function checkTypography(element, style) {
        const size = parseFloat(style.fontSize);
        const weight = Number(style.fontWeight);
        if (enabled.has('type-scale') && !onScale(element, size)) fontSizes.add(size);
        if (enabled.has('contrast')) checkTextContrast(element, style, size, weight);
        const tracking = parseFloat(style.letterSpacing) || 0;
        const uppercase = style.textTransform.split(' ').includes('uppercase');
        if (enabled.has('type-case') && (uppercase || tracking > 0)) {
            add('type-case', element, { letterSpacing: tracking }, { uppercase });
        }
        const family = style.fontFamily.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
        if (enabled.has('fonts') && (!/^(IBM )?Plex\b/i.test(family) || ![400, 600].includes(weight))) {
            add('fonts', element, { weight }, { family });
        }
    }

    function onScale(element, size) {
        const verdict = element.closest('.verdict');
        // Phase A overrides the two heading tokens in its phone container.
        if (mode === 'mockup' && innerWidth === 390) {
            if (size === 22 && element.closest('h1')) return true;
            if (size === 24 && verdict) return true;
        }
        return scale.includes(size) && (size <= 26 || verdict);
    }

    function checkTextContrast(element, style, size, weight) {
        if (element.closest(':disabled')) return;
        const minimum = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
        const svg = element instanceof SVGElement;
        contrast(element, svg ? style.fill : style.color, minimum, 'text', svg ? Number(style.fillOpacity) : 1);
    }

    function checkScopedOverflow(element, rect, ownText) {
        if (!scope || !enabled.has('overflow') || (!ownText.length && !element.matches(scope))) return;
        if (rect.left >= -1 && rect.right <= root.clientWidth + 1) return;
        if (element.parentElement?.closest('.heat-scroll, [data-audit-scroll]')) return;
        add('overflow', element, { left: rect.left, right: rect.right, clientWidth: root.clientWidth });
    }

    function checkOverlap(element, style, rect, ownText) {
        const parent = element.parentElement;
        if (!parent || !rect.width || !rect.height || style.position === 'fixed') return;
        if (!ownText.length && element.localName !== 'svg' && !pixel(style.backgroundColor)[3]) return;
        const siblings = siblingGroups.get(parent) ?? [];
        // Compare line boxes, not bounding boxes: a wrapped inline span's bounding box spans
        // its neighbour's line without painting over it.
        const inline = style.display === 'inline';
        const boxes = [...element.getClientRects()].filter((r) => r.width && r.height);
        for (const [other, previousBoxes] of siblings) {
            let worst = null;
            for (const a of boxes) for (const b of previousBoxes) {
                const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                // Inline line boxes of consecutive lines may touch by a few px (content area taller
                // than line-height) without glyphs touching; require a quarter-line overlap there.
                const minHeight = inline ? Math.max(1, 0.25 * Math.min(a.height, b.height)) : 1;
                if (width > 1 && height > minHeight && (!worst || width * height > worst.width * worst.height)) worst = { width, height };
            }
            if (worst) add('overlap', element, worst, { sibling: selector(other) });
        }
        siblings.push([element, boxes]);
        siblingGroups.set(parent, siblings);
    }

    function checkMark(element, style, rect) {
        if (!(element instanceof SVGElement) || !element.matches('line, polyline, path, rect, circle, polygon')) return;
        if ((!rect.width && !rect.height) || element.closest('[data-decor]')) return;
        const paints = [];
        if (element.localName !== 'line' && pixel(style.fill)[3] && Number(style.fillOpacity)) {
            paints.push(['fill', contrastRatio(element, style.fill, Number(style.fillOpacity))]);
        }
        if (parseFloat(style.strokeWidth) > 0 && pixel(style.stroke)[3] && Number(style.strokeOpacity)) {
            paints.push(['stroke', contrastRatio(element, style.stroke, Number(style.strokeOpacity))]);
        }
        if (!paints.length) return;
        // A contrasting edge can define the shape of a translucent area.
        const [paint, ratio] = paints.reduce((best, candidate) => candidate[1] > best[1] ? candidate : best);
        if (ratio < 3) add('contrast', element, { ratio, minimum: 3 }, { paint });
    }

    function visit(element, inheritedOpacity = 1) {
        if (element.matches(excluded)) return;
        const style = css(element);
        const effectiveOpacity = inheritedOpacity * Number(style.opacity);
        if (style.display === 'none' || !effectiveOpacity) return;

        if (style.visibility === 'visible' && inside(element)) {
            const rect = element.getBoundingClientRect();
            const ownText = [...element.childNodes]
                .filter(node => node.nodeType === Node.TEXT_NODE && node.data.trim())
                .map(node => node.data.trim());
            if (ownText.length && ((rect.width && rect.height) || style.display === 'contents')) {
                checkText(element, style, ownText);
            }
            checkScopedOverflow(element, rect, ownText);
            if (enabled.has('overlap')) checkOverlap(element, style, rect, ownText);
            if (enabled.has('contrast')) checkMark(element, style, rect);
        }
        for (const child of element.children) visit(child, effectiveOpacity);
    }
    visit(root);

    // Rule 30: a data table spans its section's width (768 and wider).
    function tableWidth() {
        if (!enabled.has('table-width')) return;
        if (innerWidth < 768) return;
        for (const table of query('.section table:not(.sr-only, .visually-hidden)')) {
            // Rule 30 allows the Every slot matrix to scroll within its tablet wrapper.
            const surface = innerWidth === 768 && table.matches('.heat-every')
                ? table.closest('.heat-scroll')
                : table;
            const rect = surface.getBoundingClientRect();
            const section = table.closest('.section');
            const head = section.querySelector('h2')?.parentElement ?? section;
            const target = head.getBoundingClientRect().width;
            if (rect.width && Math.abs(target - rect.width) > 1) add('table-width', surface, { table: Math.round(rect.width), section: Math.round(target) });
        }
    }

    function heatmapWidth() {
        if (!enabled.has('heatmap-width')) return;
        if (innerWidth < 1440) return;
        for (const scroll of query('.heat-scroll')) {
            const { clientWidth, scrollWidth } = scroll;
            if (clientWidth && scrollWidth > clientWidth + 1) add('heatmap-width', scroll, { clientWidth, scrollWidth });
        }
    }

    function headerLines() {
        if (!enabled.has('header-lines')) return;
        if (innerWidth < 768) return;
        const range = document.createRange();
        for (const header of query('thead th')) {
            if (!header.offsetWidth || !header.checkVisibility({ contentVisibilityAuto: true })) continue;
            const lineTops = [];
            const walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT);
            for (let node; (node = walker.nextNode());) {
                if (!node.data.trim() || node.parentElement.closest('.sr-only, [aria-hidden=true]')) continue;
                range.selectNodeContents(node);
                for (const rect of range.getClientRects()) {
                    if (rect.width && !lineTops.some(top => Math.abs(top - rect.top) < 3)) lineTops.push(rect.top);
                }
            }
            if (lineTops.length > 1) add('header-lines', header, { lines: lineTops.length });
        }
    }

    function searchTarget() {
        if (!enabled.has('search-target')) return;
        const minimum = matchMedia('(pointer: coarse)').matches ? 44 : 32;
        for (const input of query('.search input, .site-search input')) {
            if (!input.offsetWidth || !input.checkVisibility({ contentVisibilityAuto: true })) continue;
            const { width, height } = input.getBoundingClientRect();
            if (width < minimum || height < minimum) add('search-target', input, { width, height, minimum });
        }
    }

    // Rule 31: tables in one section share columns and row height (768 and wider).
    function tableAlign() {
        if (!enabled.has('table-align')) return;
        if (innerWidth < 768) return;
        for (const section of query('.section')) {
            const tables = [...section.querySelectorAll('table')].filter(t => t.getBoundingClientRect().width);
            if (tables.length < 2) continue;
            const edges = new Map();
            const heights = [];
            for (const table of tables) {
                for (const th of table.querySelectorAll('thead th')) {
                    const key = th.textContent.replace(/\s+/g, ' ').trim();
                    const r = th.getBoundingClientRect();
                    if (!key || !r.width) continue;
                    const seen = edges.get(key);
                    if (!seen) edges.set(key, r);
                    else if (Math.abs(seen.left - r.left) > 1 || Math.abs(seen.right - r.right) > 1) {
                        add('table-align', th, { column: key, left: Math.round(r.left), expected: Math.round(seen.left) });
                    }
                }
                for (const tr of table.querySelectorAll('tbody tr')) {
                    const h = tr.getBoundingClientRect().height;
                    if (h) heights.push([tr, h]);
                }
            }
            const common = heights.map(([, h]) => Math.round(h)).sort((a, b) => a - b)[Math.floor(heights.length / 2)];
            for (const [tr, h] of heights) {
                if (Math.abs(h - common) > 1) add('table-align', tr, { rowHeight: Math.round(h), expected: common });
            }
        }
    }

    function rowHeightWorst() {
        if (!enabled.has('row-height-worst')) return;
        if (location.protocol === 'file:' && new URLSearchParams(location.search).get('data') !== 'worst') return;
        for (const table of query('.grid-table')) {
            if (!table.checkVisibility({ visibilityProperty: true })) continue;
            const rows = [...table.tBodies].flatMap(body => [...body.rows])
                .filter(row => row.checkVisibility({ visibilityProperty: true }))
                .map(row => [row, row.getBoundingClientRect().height])
                .filter(([, height]) => height > 0);
            if (!rows.length) continue;
            const heights = rows.map(([, height]) => height).sort((a, b) => a - b);
            const middle = Math.floor(heights.length / 2);
            const median = heights.length % 2 ? heights[middle] : (heights[middle - 1] + heights[middle]) / 2;
            for (const [row, height] of rows) {
                if (height > 2 * median && !row.querySelector('details[open], button[aria-expanded=true]')) {
                    add('row-height-worst', row, { height, median });
                }
            }
        }
    }

    tableWidth();
    heatmapWidth();
    headerLines();
    searchTarget();
    tableAlign();
    rowHeightWorst();

    if (enabled.has('type-scale') && fontSizes.size) {
        add('type-scale', root, { sizes: [...fontSizes].sort((a, b) => a - b) });
        findings.at(-1).text = '';
    }
    return findings;
}

async function inspectHitTargets(page, mode, scope) {
    return page.evaluate(({ mode, scope }) => {
        const selector = mode === 'mockup' ? '.bar .tab, #profile > summary, .activity-table a.hit, .filter-options label:has(input[type=checkbox])'
            : 'button, a[href], input, select, summary, [role=button], [role=tab], label:has(input[type=checkbox])';
        const minimum = innerWidth < 600 || matchMedia('(pointer: coarse)').matches ? 44 : 32;
        const findings = [];
        for (const target of document.querySelectorAll(selector)) {
            if (scope && !target.closest(scope)) continue;
            if (target.matches(':disabled, .visually-hidden, .sr-only') || target.closest('.visually-hidden, .sr-only')) continue;
            // The wrapping label is the clickable target for a native checkbox.
            if (target.matches('label input[type=checkbox]')) continue;
            if (target.matches('a') && getComputedStyle(target).display === 'inline' && target.closest('p')) continue;
            // Floating panels stay mounted during their exit, but are inert as soon as they close.
            if (getComputedStyle(target).interactivity === 'inert' ||
                !target.checkVisibility({ contentVisibilityAuto: true }) ||
                target.closest('.bar details:not([open]) > .profile-body')) continue;
            target.scrollIntoView({ block: 'center', inline: 'nearest' });
            const { left, top, right, bottom, width, height } = target.getBoundingClientRect();
            if (!width || !height) continue;
            const centerX = (left + right) / 2;
            const centerY = (top + bottom) / 2;
            const half = minimum / 2 - 1;
            const offsets = [-half, 0, half];
            const missed = offsets.flatMap(x => offsets.map(y => document.elementFromPoint(centerX + x, centerY + y)))
                .filter(element => !target.contains(element)).length;
            if (missed) {
                findings.push({ check: 'hit-target', selector: `${target.outerHTML.split('>')[0]  }>`,
                    width, height, minimum, missed });
            }
        }
        return findings;
    }, { mode, scope });
}

async function inspectMotion(page, scope, mode) {
    const findings = await page.evaluate(scope => {
        const findings = [];
        const allowed = new Set(['opacity', 'transform']);
        const inScope = element => !scope || element.closest(scope);
        function checkTransition(style, selector) {
            if (style.transitionDuration.split(',').every(time => parseFloat(time) === 0)) return;
            for (const property of style.transitionProperty.split(',').map(value => value.trim())) {
                if (property !== 'none' && !allowed.has(property)) findings.push({ check: 'motion', selector, property });
            }
        }
        const elements = [...document.querySelectorAll('*')].filter(inScope);
        const animations = new Set();
        for (const element of elements) {
            const style = getComputedStyle(element);
            checkTransition(style, element.id ? `#${element.id}` : element.localName);
            for (const name of style.animationName.split(', ')) animations.add(name);
        }
        function inspectKeyframes(rule) {
            for (const frame of rule.cssRules) {
                for (const property of frame.style) {
                    if (!allowed.has(property) && property !== 'animation-timing-function') {
                        findings.push({ check: 'motion', selector: `@keyframes ${rule.name}: ${frame.keyText}`, property });
                    }
                }
            }
        }
        function inspectRules(rules) {
            for (const rule of rules) {
                if (rule instanceof CSSKeyframesRule && (!scope || animations.has(rule.name))) inspectKeyframes(rule);
                else if (rule instanceof CSSStyleRule && !scope && rule.style.transitionProperty) checkTransition(rule.style, rule.selectorText);
                else if (rule.cssRules) inspectRules(rule.cssRules);
            }
        }
        for (const sheet of document.styleSheets) {
            // A third-party stylesheet can be rendered without exposing its rules.
            try {
                inspectRules(sheet.cssRules);
            } catch (error) {
                if (error.name !== 'SecurityError') throw error;
            }
        }
        return findings;
    }, scope);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Exercise a real disclosure under reduced motion when the frame exposes one.
    const disclosure = page.locator('summary:visible').and(page.locator(scope ? `:is(${scope}) summary` : 'summary')).first();
    if (mode !== 'mockup' && await disclosure.count()) await disclosure.click();
    findings.push(...await measureReducedMotion(page, scope));
    return findings;
}

async function measureReducedMotion(page, scope) {
    return page.evaluate(scope => {
        const findings = [];
        const isInScope = element => element instanceof Element && (!scope || element.closest(scope));
        const animations = document.getAnimations().filter(animation => isInScope(animation.effect?.target)).length;
        if (animations) findings.push({ check: 'motion', selector: 'document', animations });
        for (const element of [...document.querySelectorAll('*')].filter(isInScope)) {
            const { transitionDuration, animationDuration } = getComputedStyle(element);
            if ([transitionDuration, animationDuration].some(times => times.split(',').some(time => parseFloat(time) > 0))) {
                findings.push({ check: 'motion', selector: element.id ? `#${element.id}` : element.localName,
                    transitionDuration, animationDuration });
            }
        }
        return findings;
    }, scope);
}

async function inspectMockupMotion(page, findings) {
    const courseChecks = [
        ['.chart-data > summary', '..', 'open', ''],
        ['#profile > summary', '..', 'open', ''],
        ['#sections-history', null, 'aria-selected', 'true'],
    ];

    async function toggle([selector, ancestor, attribute, expected]) {
        const control = page.locator(selector);
        await control.click();
        const target = ancestor ? control.locator(ancestor) : control;
        const actual = await target.getAttribute(attribute);
        if (actual !== expected) findings.push({ check: 'motion', selector, attribute, actual, expected });
        findings.push(...await measureReducedMotion(page, null));
    }

    for (const control of courseChecks) await toggle(control);
    const courses = new URL(page.url());
    courses.hash = 'courses';
    await page.goto(courses.href);
    await toggle(['[data-filter="level"][data-value="100"]', null, 'aria-pressed', 'true']);
}

async function inspectChrome(page, frame, mode) {
    // The Courses mockup places Theme and the term on a third row.
    const extraRow = mode === 'site' && frame.screen === 'courses' && frame.frame !== 'mini' ? 22 : 0;
    return page.evaluate(({ headerSelector, stripSelector, extraRow }) => {
        const strip = document.querySelector(stripSelector);
        const header = document.querySelector(headerSelector);
        if (!strip && !header) return [];
        const detail = strip?.querySelector('details');
        const button = strip?.querySelector('button[aria-expanded]');
        const height = element => element?.getBoundingClientRect().height ?? 0;
        const findings = [];
        const add = (selector, numbers) => findings.push({ check: 'chrome-height', selector, numbers });
        if (detail?.open || button?.getAttribute('aria-expanded') === 'true') add('slot strip', { autoOpened: true });
        const maximumCollapsed = 150 + extraRow;
        const maximumExpanded = 260 + extraRow;
        const collapsed = height(header) + height(strip);
        if (collapsed > maximumCollapsed + 1) add('header + slot strip', { collapsed, maximum: maximumCollapsed });
        const line = strip?.querySelector('.slot-text, [data-slot-line]');
        if (line && height(line) > parseFloat(getComputedStyle(line).lineHeight) + 1) {
            add('slot strip', { collapsedLine: height(line) });
        }
        if (detail) detail.open = true;
        else if (button?.getAttribute('aria-expanded') === 'false') button.click();
        const table = strip?.querySelector('.slot-mobile, [data-slot-grid]');
        const expanded = height(header) + height(strip);
        if (expanded > maximumExpanded + 1) add('header + slot strip', { expanded, maximum: maximumExpanded });
        if (height(table) > 121) add('slot grid', { height: height(table), maximum: 120 });
        return findings;
    }, { headerSelector, stripSelector, extraRow });
}

async function mockTelegram(page, theme) {
    await page.route('https://telegram.org/js/telegram-web-app.js', route => route.fulfill({
        contentType: 'application/javascript',
        body: `window.Telegram = { WebApp: {
            initData: 'hash=fixture', colorScheme: ${JSON.stringify(theme)}, ready() {}, expand() {},
            onEvent() {}, setHeaderColor() {}, setBackgroundColor() {},
            BackButton: { show() {}, hide() {}, onClick() {} }
        } };`,
    }));
    await page.route('**/miniapp/{profile,watches}**', route => route.fulfill({
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' },
        json: { profile: null, watches: [] },
    }));
}

async function inspectFocusPath(page, scope, findings) {
    const visited = new Set();
    for (let tab = 0; tab < 300; tab += 1) {
        await page.keyboard.press('Tab');
        const result = await page.evaluate(measure, { checks: [], focus: true, scope });
        if (result.ended || visited.has(result.key)) break;
        visited.add(result.key);
        findings.push(...result.findings);
    }
}

async function inspectTargets(page, mode, scope, findings) {
    for (const filters of await page.locator('.all-filters > summary:visible').all()) {
        if (await filters.locator('..').getAttribute('open') === null) await filters.click();
    }
    findings.push(...await inspectHitTargets(page, mode, scope));
}

async function inspectMockupPanels(page, frame, selected, findings) {
    // Sample panels that aren't visible in the default frames without adding screenshots.
    if (frame.data === 'demo' && frame.theme === 'light') {
        const heatChecks = selected.filter(check => ['table-width', 'heatmap-width', 'header-lines', 'overflow'].includes(check));
        if (heatChecks.length && frame.width >= 768 && frame.screen === 'PHYS 162') {
            for (const id of ['every', 'history']) {
                await page.locator(`#sections-${id}`).click();
                findings.push(...await page.evaluate(measure, { checks: heatChecks }));
            }
            await page.locator('#sections-at').click();
        }
        if (selected.includes('header-lines') && frame.width >= 768 && frame.screen === 'overview' && frame.phase === 'during') {
            const departments = page.locator('.dept-detail');
            if (await departments.getAttribute('open') === null) await departments.locator('summary').click();
            findings.push(...await page.evaluate(measure, { checks: ['header-lines'] }));
        }
    }
}

async function inspectInteraction(page, frame, { mode, selected, scope, findings }) {
    if (selected.includes('chrome-height') && frame.width === 390) findings.push(...await inspectChrome(page, frame, mode));
    if (selected.includes('motion') && (mode !== 'mockup' || frame.id === 'phys-162-before-web-1440-light-demo')) {
        findings.push(...await inspectMotion(page, scope, mode));
        if (mode === 'mockup') await inspectMockupMotion(page, findings);
    }
}

export async function inspectFrame(browser, frame, { mode = 'site', selected = checks, out, scope = null } = {}) {
    const context = await browser.newContext({ viewport: { width: frame.width, height: 900 }, colorScheme: frame.theme,
        hasTouch: frame.width === 390 });
    try {
        const page = await context.newPage();
        if (mode === 'site' && frame.frame === 'mini') await mockTelegram(page, frame.theme);
        const response = await page.goto(frame.url, { waitUntil: 'load' });
        if (response && !response.ok() && !(response.status() === 404 && frame.screen === '404')) {
            throw new Error(`HTTP ${response.status()} for ${frame.url}`);
        }
        if (mode === 'mockup') {
            await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
        }
        if (mode === 'site' && frame.screen !== '404') {
            await page.waitForFunction(() => document.querySelector('.slot-strip:not(.skeleton), #slot-shell, [data-slot-strip], .load-error')
                || !document.querySelector('[data-manifest-url]'), null, { timeout: 10000 });
        }
        await page.evaluate(() => document.fonts.ready);
        if (out) await page.screenshot({ path: join(out, `${frame.id}.png`), fullPage: true });
        const findings = await page.evaluate(measure, { checks: selected, scope, mode });
        findings.push(...await page.evaluate(measureRules, { checks: selected, scope }));
        if (selected.includes('focus-clip')) await inspectFocusPath(page, scope, findings);
        if (selected.includes('hit-target')) await inspectTargets(page, mode, scope, findings);
        if (mode === 'mockup') await inspectMockupPanels(page, frame, selected, findings);
        await inspectInteraction(page, frame, { mode, selected, scope, findings });
        return { ...frame, findings: findings.map(finding => ({ ...finding, frame: frame.id })) };
    } finally {
        await context.close();
    }
}

function tally(selected, findings) {
    const counts = Object.fromEntries(selected.map(check => [check, 0]));
    for (const { check } of findings) counts[check] += 1;
    return counts;
}

async function getTarget(input, selftest) {
    const target = /^[a-z][a-z\d+.-]*:\/\//i.test(input) ? new URL(input) : pathToFileURL(resolve(input));
    if (selftest) return { target, mode: 'selftest', pages: [['selftest', target.href]] };
    if (target.protocol === 'file:') {
        const path = fileURLToPath(target);
        if ((await stat(path)).isDirectory()) {
            const pages = await sitePages(path);
            const { server, base } = await serve(path);
            return { target: new URL(base), mode: 'site', pages, server };
        }
        if (basename(path) === 'mockup.html') {
            const pages = ['overview', 'courses', 'ANT 140', 'PHYS 162'].map(screen => [screen, target.href]);
            return { target, mode: 'mockup', pages };
        }
    }
    return { target, mode: 'url', pages: [['page', target.href]] };
}

async function main() {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: { out: { type: 'string' }, only: { type: 'string' }, selftest: { type: 'boolean' } },
    });
    if (positionals.length !== (values.selftest ? 0 : 1)) {
        throw new Error('Usage: node frontend/scripts/design-audit.mjs <url-or-path> [--out directory] [--only check,...] (or --selftest)');
    }
    const selected = values.only === undefined ? checks : [...new Set(values.only.split(',').map(check => check.trim()))];
    if (selected.some(check => !checks.includes(check))) throw new Error(`Unknown check in --only. Choose from ${checks.join(', ')}`);
    if (values.selftest && values.only !== undefined) throw new Error('--selftest requires all checks');

    const input = values.selftest ? fileURLToPath(new URL('./fixtures/design-audit.html', import.meta.url)) : positionals[0];
    const out = resolve(values.out ?? (values.selftest ? 'output/design-audit-selftest' : 'output/design-audit'));
    const started = performance.now();
    const { target, mode, pages, server } = await getTarget(input, values.selftest);
    let browser;
    try {
        await mkdir(out, { recursive: true });
        browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
        const frames = framesFor(target, mode, pages);
        const results = new Array(frames.length);
        let next = 0;
        // Navigation and readiness waits overlap without sharing browser storage between frames.
        await Promise.all(Array.from({ length: Math.min(8, frames.length) }, async () => {
            while (next < frames.length) {
                const index = next++;
                const frame = frames[index];
                const result = await inspectFrame(browser, frame, { mode, selected, out });
                results[index] = result;
                const counts = Object.entries(tally(selected, result.findings)).filter(([, count]) => count);
                const status = counts.length ? counts.map(([check, count]) => `${check  }=${count}`).join(' ') : 'ok';
                console.log(`${frame.id} ${status}`);
            }
        }));

        const findings = results.flatMap(result => result.findings);
        const counts = tally(selected, findings);
        const runtimeSeconds = Number(((performance.now() - started) / 1000).toFixed(2));
        const report = {
            target: input,
            mode,
            runtimeSeconds,
            counts,
            frames: results.map(({ findings: frameFindings, ...frame }) => ({ ...frame, findingCount: frameFindings.length })),
            findings,
        };
        await writeFile(join(out, 'report.json'), `${JSON.stringify(report, null, 2)  }\n`);
        console.log(`${frames.length} frames, ${findings.length} findings in ${runtimeSeconds} s. ${Object.entries(counts).map(([check, count]) => `${check  }=${count}`).join(' ')}`);
        if (values.selftest) {
            const missing = selected.filter(check => !counts[check]);
            if (missing.length) throw new Error(`Self-test missed: ${missing.join(', ')}`);
            console.log(`Self-test passed: all ${selected.length} fixture checks fired`);
        } else {
            process.exitCode = findings.length ? 1 : 0;
        }
    } finally {
        try {
            await browser?.close();
        } finally {
            if (server) await new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
        }
    }
}

export function migratedScope(screen) {
    return MIGRATED_PAGES.includes(screen) ? null : shell;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main().catch(error => {
        console.error(error);
        process.exitCode = 2;
    });
}
