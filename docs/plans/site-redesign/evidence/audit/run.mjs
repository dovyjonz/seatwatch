import { createReadStream } from 'node:fs';
import { mkdir, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium, errors } from '../../../../../frontend/node_modules/playwright/index.mjs';

const auditDir = dirname(fileURLToPath(import.meta.url));
const checks = ['overflow', 'clip', 'overlap', 'focus-clip', 'contrast', 'type-case', 'fonts', 'copy', 'type-scale', 'table-width', 'table-align', 'row-height-worst', 'motion', 'heatmap-width', 'header-lines', 'search-target', 'hit-target', 'action-style'];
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

async function firstCourse(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const slug = prefix + encodeURIComponent(entry.name);
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if ((await fileInfo(join(path, 'index.html')))?.isFile()) return `${slug  }/`;
      const nested = await firstCourse(path, `${slug  }/`);
      if (nested) return nested;
    } else if (entry.isFile() && entry.name !== 'index.html' && extname(entry.name) === '.html') {
      return slug;
    }
  }
}

async function serve(directory) {
  const root = await realpath(directory);
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      let path = resolve(root, `.${  decodeURIComponent(url.pathname)}`);
      if ((await fileInfo(path))?.isDirectory()) path = join(path, 'index.html');
      const target = await realpath(path);
      const fromRoot = relative(root, target);
      if (fromRoot === '..' || fromRoot.startsWith(`..${  sep}`) || isAbsolute(fromRoot)) {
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
  return { server, base: `http://127.0.0.1:${  server.address().port}` };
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

function framesFor(target, mode, pages) {
  const frames = [];
  for (const [screen, path] of pages) {
    for (const width of mode === 'selftest' ? [390] : widths) {
      for (const variant of variants(mode, width)) {
        const { theme, phase, frame, data } = variant;
        const url = new URL(path, target);
        if (mode === 'mockup') {
          const params = { phase, theme, data, frame, chrome: '0' };
          Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
          url.hash = encodeURIComponent(screen);
        }
        const slug = screen.toLowerCase().replaceAll(' ', '-');
        const id = [slug, phase, frame, width, theme, data].join('-');
        frames.push({ id, screen, width, ...variant, url: url.href });
      }
    }
  }
  return frames;
}

// Both modes run in Chromium so geometry and CSS colors come from the rendered page.
function measure({ checks, focus = false }) {
  const findings = [];
  const enabled = new Set(checks);
  const styles = new WeakMap();
  const excluded = '[data-mockup-chrome], .sr-only';
  const root = document.documentElement;

  function css(element) {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  }

  function selector(element) {
    const segments = [];
    for (let node = element; node; node = node.parentElement) {
      if (node.id && document.querySelectorAll(`#${  CSS.escape(node.id)}`).length === 1) {
        segments.unshift(`#${  CSS.escape(node.id)}`);
        break;
      }
      let index = 1;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.localName === node.localName) index += 1;
      }
      segments.unshift(`${CSS.escape(node.localName)  }:nth-of-type(${  index  })`);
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
    if (element.closest(excluded)) return { key, findings };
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

  if (enabled.has('overflow') && root.scrollWidth > root.clientWidth) {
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
  const siblingGroups = new Map();
  function checkClip(element, style) {
    if (element.hasAttribute('title') && element.classList.contains('profs')) return;
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } = element;
    const clippedX = scrollWidth > clientWidth + 1 && (clips(style.overflowX) || style.textOverflow === 'ellipsis');
    const clippedY = scrollHeight > clientHeight + 1 && clips(style.overflowY);
    if (clippedX || clippedY) add('clip', element, { scrollWidth, clientWidth, scrollHeight, clientHeight });
  }

  function checkCopy(element, ownText) {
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

    const size = parseFloat(style.fontSize);
    const weight = Number(style.fontWeight);
    fontSizes.add(size);
    if (enabled.has('contrast') && !element.closest(':disabled')) {
      const minimum = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
      const svg = element instanceof SVGElement;
      contrast(element, svg ? style.fill : style.color, minimum, 'text', svg ? Number(style.fillOpacity) : 1);
    }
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

    if (style.visibility === 'visible') {
      const rect = element.getBoundingClientRect();
      const ownText = [...element.childNodes]
        .filter(node => node.nodeType === Node.TEXT_NODE && node.data.trim())
        .map(node => node.data.trim());
      if (ownText.length && ((rect.width && rect.height) || style.display === 'contents')) {
        checkText(element, style, ownText);
      }
      if (enabled.has('overlap')) checkOverlap(element, style, rect, ownText);
      if (enabled.has('contrast')) checkMark(element, style, rect);
    }
    for (const child of element.children) visit(child, effectiveOpacity);
  }
  visit(root);

  // Rule 30: a data table spans its section's width (768 and wider).
  if (enabled.has('table-width') && !focus && innerWidth >= 768) {
    for (const table of document.querySelectorAll('.section table')) {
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

  if (enabled.has('heatmap-width') && innerWidth >= 1440) {
    for (const scroll of document.querySelectorAll('.heat-scroll')) {
      const { clientWidth, scrollWidth } = scroll;
      if (clientWidth && scrollWidth > clientWidth + 1) add('heatmap-width', scroll, { clientWidth, scrollWidth });
    }
  }

  if (enabled.has('header-lines') && innerWidth >= 768) {
    const range = document.createRange();
    for (const header of document.querySelectorAll('thead th')) {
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

  if (enabled.has('action-style')) {
    // Rule 14: a text command (no chevron) underlines at rest; an expander (chevron) does not.
    for (const control of document.querySelectorAll('button.tbtn, a.tbtn, summary.tbtn')) {
      if (!control.offsetWidth || !control.checkVisibility({ contentVisibilityAuto: true })) continue;
      if (control.closest('.tg-bar, .top') || control.hasAttribute('aria-pressed') || control.querySelector('.star, [aria-hidden="true"]:not(.chevron)')) continue;
      const underlined = getComputedStyle(control).textDecorationLine.includes('underline');
      const expander = !!control.querySelector('.chevron');
      if (expander === underlined) add('action-style', control, { expander, underlined });
    }
  }

  if (enabled.has('search-target')) {
    const minimum = matchMedia('(pointer: coarse)').matches ? 44 : 32;
    for (const input of document.querySelectorAll('.search input')) {
      if (!input.offsetWidth || !input.checkVisibility({ contentVisibilityAuto: true })) continue;
      const { width, height } = input.getBoundingClientRect();
      if (width < minimum || height < minimum) add('search-target', input, { width, height, minimum });
    }
  }

  // Rule 31: tables in one section share columns and row height (768 and wider).
  if (enabled.has('table-align') && !focus && innerWidth >= 768) {
    for (const section of document.querySelectorAll('.section')) {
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

  if (enabled.has('row-height-worst') && !focus && new URLSearchParams(location.search).get('data') === 'worst') {
    for (const table of document.querySelectorAll('.grid-table')) {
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

  if (enabled.has('type-scale') && fontSizes.size > 5) {
    add('type-scale', root, { count: fontSizes.size, maximum: 5, sizes: [...fontSizes].sort((a, b) => a - b) });
    findings.at(-1).text = '';
  }
  return findings;
}

async function inspectHitTargets(page) {
  return page.evaluate(() => {
    const selector = '.bar .tab, #profile > summary, .activity-table a.hit, .filter-options label:has(input[type=checkbox])';
    const minimum = innerWidth < 600 || matchMedia('(pointer: coarse)').matches ? 44 : 32;
    const findings = [];
    for (const target of document.querySelectorAll(selector)) {
      if (!target.checkVisibility({ contentVisibilityAuto: true }) ||
        target.closest('.bar details:not([open]) > .profile-body')) continue;
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
      const { left, top, right, bottom, width, height } = target.getBoundingClientRect();
      const points = [[left + 1, top + 1], [right - 1, top + 1],
        [left + 1, bottom - 1], [right - 1, bottom - 1]];
      const missed = points.filter(([x, y]) => !target.contains(document.elementFromPoint(x, y))).length;
      if (width < minimum || height < minimum || missed) {
        findings.push({ check: 'hit-target', selector: target.outerHTML.split('>')[0] + '>',
          width, height, minimum, missed });
      }
    }
    return findings;
  });
}

async function inspectMotion(page) {
  const findings = await page.evaluate(() => {
    const findings = [];
    const allowed = new Set(['opacity', 'transform']);
    function inspectDeclaration(style, selector, keyframe = false) {
      const properties = keyframe
        ? [...style]
        : style.transitionProperty.split(',').map(property => property.trim()).filter(property => property && property !== 'none');
      for (const property of properties) {
        if (!allowed.has(property)) findings.push({ check: 'motion', selector, property });
      }
    }
    function inspectRules(rules, animationName) {
      for (const rule of rules) {
        if (rule instanceof CSSKeyframeRule) {
          inspectDeclaration(rule.style, `@keyframes ${animationName}: ${rule.keyText}`, true);
        } else if (rule instanceof CSSStyleRule) {
          inspectDeclaration(rule.style, rule.selectorText);
        }
        if (rule.cssRules) inspectRules(rule.cssRules, rule instanceof CSSKeyframesRule ? rule.name : animationName);
        if (rule instanceof CSSImportRule) inspectRules(rule.styleSheet.cssRules);
      }
    }
    for (const sheet of document.styleSheets) inspectRules(sheet.cssRules);
    for (const element of document.querySelectorAll('[style]')) inspectDeclaration(element.style, element.localName);
    return findings;
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  async function checkAfter(action, selector, stateAttribute, expected) {
    const control = page.locator(selector);
    await control.click();
    const target = stateAttribute === 'open' ? control.locator('..') : control;
    const actual = await target.getAttribute(stateAttribute);
    if (actual !== expected) findings.push({ check: 'motion', action, selector, stateAttribute, expected, actual });
    findings.push(...await page.evaluate(action => {
      const findings = [];
      const animations = document.getAnimations().length;
      if (animations !== 0) findings.push({ check: 'motion', action, animations });
      for (const element of document.querySelectorAll('*')) {
        const { transitionDuration, animationDuration } = getComputedStyle(element);
        if (transitionDuration !== '0s' || animationDuration !== '0s') {
          findings.push({
            check: 'motion', action, selector: element.id ? '#' + element.id : element.localName,
            transitionDuration, animationDuration,
          });
        }
      }
      return findings;
    }, action));
  }

  await checkAfter('Open Graph data', '.chart-data > summary', 'open', '');
  await checkAfter('Open Profile', '#profile > summary', 'open', '');
  await checkAfter('Switch Sections by slot to Spring 2025', '#sections-history', 'aria-selected', 'true');
  const courses = new URL(page.url());
  courses.hash = 'courses';
  await page.goto(courses.href);
  await checkAfter('Toggle the 100 level filter', '[data-filter="level"][data-value="100"]', 'aria-pressed', 'true');
  return findings;
}

async function inspectFrame(browser, frame, mode, selected, out) {
  const context = await browser.newContext({ viewport: { width: frame.width, height: 900 }, colorScheme: frame.theme,
    hasTouch: mode === 'mockup' && frame.width === 390 });
  try {
    const page = await context.newPage();
    const response = await page.goto(frame.url, { waitUntil: 'load' });
    if (response && !response.ok() && !(response.status() === 404 && frame.screen === '404')) {
      throw new Error(`HTTP ${  response.status()  } for ${  frame.url}`);
    }
    let warning;
    if (mode === 'mockup') {
      try {
        await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 5000 });
      } catch (error) {
        if (!(error instanceof errors.TimeoutError)) throw error;
        await page.waitForLoadState('load');
        await delay(300);
        warning = 'ready marker timed out';
      }
    }
    await page.screenshot({ path: join(out, `${frame.id  }.png`), fullPage: true });
    const findings = await page.evaluate(measure, { checks: selected });
    if (selected.includes('focus-clip')) {
      const visited = new Set();
      for (let tab = 0; tab < 300; tab += 1) {
        await page.keyboard.press('Tab');
        const result = await page.evaluate(measure, { checks: selected, focus: true });
        if (result.ended || visited.has(result.key)) break;
        visited.add(result.key);
        findings.push(...result.findings);
      }
    }
    if (mode === 'mockup' && selected.includes('hit-target')) {
      for (const filters of await page.locator('.all-filters > summary:visible').all()) {
        if (await filters.locator('..').getAttribute('open') === null) await filters.click();
      }
      findings.push(...await inspectHitTargets(page));
    }
    // Sample panels that aren't visible in the default frames without adding screenshots.
    if (mode === 'mockup' && frame.data === 'demo' && frame.theme === 'light') {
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
    if (selected.includes('motion') && frame.id === 'phys-162-before-web-1440-light-demo') {
      findings.push(...await inspectMotion(page));
    }
    return { ...frame, warning, findings: findings.map(finding => ({ ...finding, frame: frame.id })) };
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
      const pages = [['overview', '/'], ['courses', '/courses/']];
      const courses = join(path, 'courses');
      const course = (await fileInfo(courses))?.isDirectory() ? await firstCourse(courses) : undefined;
      if (course) pages.push(['course', `/courses/${  course}`]);
      if ((await fileInfo(join(path, '404.html')))?.isFile()) pages.push(['404', '/404.html']);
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
  if (positionals.length !== 1) {
    throw new Error('Usage: node audit/run.mjs <url-or-path> [--out audit/frames] [--only overflow,clip,...] [--selftest]');
  }
  const selected = values.only === undefined ? checks.filter(check => !values.selftest || !['motion', 'row-height-worst', 'heatmap-width', 'header-lines', 'search-target', 'hit-target'].includes(check)) : [...new Set(values.only.split(',').map(check => check.trim()))];
  if (selected.some(check => !checks.includes(check))) throw new Error(`Unknown check in --only. Choose from ${  checks.join(', ')}`);
  if (values.selftest && values.only !== undefined) throw new Error('--selftest requires all checks');

  const input = positionals[0];
  const out = values.out === undefined ? join(auditDir, 'frames') : resolve(values.out);
  const started = performance.now();
  const { target, mode, pages, server } = await getTarget(input, values.selftest);
  let browser;
  try {
    await mkdir(out, { recursive: true });
    browser = await chromium.launch();
    const frames = framesFor(target, mode, pages);
    const results = new Array(frames.length);
    let next = 0;
    // Navigation and readiness waits overlap without sharing browser storage between frames.
    await Promise.all(Array.from({ length: Math.min(8, frames.length) }, async () => {
      while (next < frames.length) {
        const index = next++;
        const frame = frames[index];
        const result = await inspectFrame(browser, frame, mode, selected, out);
        results[index] = result;
        const counts = Object.entries(tally(selected, result.findings)).filter(([, count]) => count);
        const status = counts.length ? counts.map(([check, count]) => `${check  }=${  count}`).join(' ') : 'ok';
        console.log(`${frame.id  } ${  status  }${result.warning ? ` (warning: ${  result.warning  })` : ''}`);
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
    await writeFile(join(auditDir, 'report.json'), `${JSON.stringify(report, null, 2)  }\n`);
    console.log(`${frames.length  } frames, ${  findings.length  } findings in ${  runtimeSeconds  } s. ${ 
      Object.entries(counts).map(([check, count]) => `${check  }=${  count}`).join(' ')}`);
    if (values.selftest) {
      const missing = selected.filter(check => !counts[check]);
      if (missing.length) throw new Error(`Self-test missed: ${  missing.join(', ')}`);
      console.log(`Self-test passed: all ${  selected.length  } fixture checks fired`);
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

main().catch(error => {
  console.error(error);
  process.exitCode = 2;
});
