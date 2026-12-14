// Runs in the browser via page.evaluate.
export function measureRules({ checks, scope }) {
    const enabled = new Set(checks);
    const findings = [];
    const control = 'a[href], button, summary, select, input, [role=button], [role=tab]';
    const markedInline = '[data-audit-gap], .course-title, .course-link, .slot-text, .crumb';
    const sectionHead = '.shead, [data-section-head]';
    const all = selector => [...document.querySelectorAll(selector)].filter(element =>
        (!scope || element.closest(scope)) && !element.closest('.sr-only, .visually-hidden, .tg-bar, [data-mockup-chrome]')
        && visible(element));
    const css = element => getComputedStyle(element);
    const bounds = element => element.getBoundingClientRect();
    const number = value => parseFloat(value) || 0;
    const off = (actual, expected) => Math.abs(actual - expected) > 1;
    const horizontal = ['Top', 'Bottom'];
    const sides = [...horizontal, 'Left', 'Right'];
    const paintsBorder = (style, side) => number(style[`border${  side  }Width`]) > 0
        && !['none', 'hidden'].includes(style[`border${  side  }Style`]);
    const root = css(document.documentElement);
    const sectionGap = number(root.getPropertyValue('--section-gap')) || 32;
    const inlineGap = number(root.getPropertyValue('--inline-gap')) || 8;

    function visible(element) {
        return element.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true })
            && Boolean(element.getClientRects().length);
    }

    function add(check, element, numbers) {
        const selector = element.id ? `#${CSS.escape(element.id)}` : [
            element.localName, ...element.classList,
        ].map(CSS.escape).join('.');
        findings.push({ check, selector, text: element.textContent.trim().replace(/\s+/g, ' ').slice(0, 40), numbers });
    }

    function lines(element) {
        const tops = [];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let node; (node = walker.nextNode());) {
            if (!node.data.trim() || node.parentElement.closest('.sr-only, .visually-hidden, [aria-hidden=true]')) continue;
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) {
                if (rect.width && !tops.some(top => Math.abs(top - rect.top) < 5)) tops.push(rect.top);
            }
        }
        return tops;
    }

    function controlSize() {
        for (const element of all(control)) {
            if (!element.textContent.trim() || element.closest('th, .slotline') || element.matches('.star, .filter-chip')) continue;
            if (element.closest('.grid-table, .legend, .forecast-provenance, .results-count')) {
                // Inline controls match their local running text, including metadata.
                if (css(element).fontSize === css(element.parentElement).fontSize) continue;
            }
            const style = css(element);
            const size = number(style.fontSize);
            const line = number(style.lineHeight) || size * 1.2;
            const painted = sides.filter(side => paintsBorder(style, side)).length > 0
                || !['rgba(0, 0, 0, 0)', 'transparent'].includes(style.backgroundColor);
            const box = line + number(style.paddingBlockStart) + number(style.paddingBlockEnd);
            const height = painted || style.minHeight === 'auto' || number(style.minHeight) === 0
                ? bounds(element).height : box;
            if (off(size, 15) || height > line + 9) add('control-size', element, { size, height, line });
        }
    }

    function rhythm() {
        for (const section of all('.section')) {
            const next = section.nextElementSibling;
            if (next?.matches('.section') && visible(next)) {
                const gap = bounds(next).top - bounds(section).bottom;
                if (gap >= 0 && off(gap, sectionGap)) add('rhythm', next, { gap, expected: sectionGap });
            }
            const head = section.querySelector(':scope > :is(.shead, [data-section-head])');
            const first = head?.nextElementSibling;
            if (!first || !visible(first)) continue;
            const gap = bounds(first).top - bounds(head).bottom;
            if (off(gap, 8)) add('rhythm', first, { ruleToContent: gap, expected: 8 });
        }
    }

    function oneLine() {
        if (innerWidth < 768) return;
        for (const element of all(`${sectionHead}, thead th${innerWidth >= 1440 ? ', td' : ''}`)) {
            if (element.matches('td') && element.querySelector('.section-bars, .watch-sections, .course-link + *, .slot-date')) continue;
            const count = lines(element).length;
            if (count > 1) add('one-line', element, { lines: count });
        }
    }

    function gaps() {
        for (const group of all(markedInline)) {
            const expected = group.matches('[data-audit-gap]') ? inlineGap : number(css(group).columnGap);
            if (!expected) continue;
            const children = [...group.children].filter(visible);
            for (let index = 1; index < children.length; index += 1) {
                const before = bounds(children[index - 1]);
                const after = bounds(children[index]);
                const gap = after.left - before.right;
                if (after.top < before.bottom - 2 && before.top < after.bottom - 2 && off(gap, expected)) {
                    add('gaps', children[index], { gap, expected });
                }
            }
        }
    }

    function align() {
        for (const table of all('table')) {
            const headers = table.tHead?.rows[0]?.cells;
            const rows = [...table.tBodies].flatMap(body => [...body.rows]);
            const template = headers || rows[0]?.cells;
            if (!template) continue;
            for (const { cells } of rows) {
                if (cells.length !== template.length) continue;
                for (const [index, cell] of [...cells].entries()) {
                    const head = template[index];
                    if (head.colSpan > 1 || cell.colSpan > 1 || !visible(cell) || !visible(head)) continue;
                    const style = css(cell);
                    const headerStyle = css(head);
                    const edge = style.textAlign === 'right' ? 'right' : 'left';
                    const key = edge === 'right' ? 'paddingRight' : 'paddingLeft';
                    const actual = bounds(cell)[edge] - number(style[key]);
                    const expected = bounds(head)[edge] - number(headerStyle[key]);
                    const alignmentDiffers = cell.textContent.trim() && head.textContent.trim()
                        && (style.textAlign === 'right') !== (headerStyle.textAlign === 'right');
                    if (off(actual, expected) || alignmentDiffers) add('align', cell, { actual, expected, alignmentDiffers });
                }
            }
        }
    }

    function boxes() {
        for (const element of all('*')) {
            if (element.matches('input:not([type]), input:is([type=text], [type=search], [type=email], [type=number], [type=password], [type=tel], [type=url]), textarea')) continue;
            const style = css(element);
            const borders = sides.filter(side => paintsBorder(style, side)).length;
            const outline = style.outlineStyle === 'none' ? 0 : number(style.outlineWidth);
            if (borders >= 3 || outline) add('boxes', element, { borders, outline });
        }
    }

    function underline() {
        for (const element of all(control)) {
            if (element.matches('input, .slotline') || element.closest('.action')) continue;
            const style = css(element);
            const underlined = style.textDecorationLine.includes('underline');
            const bottomBorder = paintsBorder(style, 'Bottom');
            const glyph = element.matches('.star, [data-watch], [data-watch-toggle]') || element.querySelector('.star, .star-glyph');
            const selected = !glyph && element.matches('[aria-selected=true], [aria-pressed=true], [aria-current]:not([aria-current=false]), [data-current-theme]');
            if (underlined || bottomBorder || (selected && style.fontWeight !== '600')) {
                add('underline', element, { underlined, bottomBorder, selected, weight: Number(style.fontWeight) });
            }
        }
    }

    function actionStyle() {
        for (const element of all('.action, button.tbtn, a.tbtn, summary.tbtn')) {
            const expander = element.matches('summary, [aria-expanded]') || Boolean(element.querySelector('.chevron'));
            const command = element.matches('.action') || (!expander && !element.matches('[aria-pressed], .filter-chip')
                && !element.querySelector('.star, [aria-hidden=true]'));
            if (!command && !expander) continue;
            const style = css(element);
            const underlined = style.textDecorationLine.includes('underline');
            const offset = number(style.textUnderlineOffset);
            if (expander ? underlined : !element.matches('.action') || !underlined || off(offset, 4)) {
                add('action-style', element, { expander, underlined, offset });
            }
        }
    }

    function disclosure() {
        for (const element of all('summary, [aria-expanded]:not([role=combobox])')) {
            if (element.matches('input') || element.hasAttribute('aria-autocomplete')) continue;
            if (!element.querySelector('.chevron, [data-chevron]')) add('disclosure', element, { chevron: false });
        }
    }

    function marks() {
        const tokenNames = ['--hl', '--hl-mark', '--open', '--risky', '--full'];
        const probe = document.createElement('span');
        probe.hidden = true;
        document.body.append(probe);
        const colors = tokenNames.map(name => {
            const token = root.getPropertyValue(name);
            probe.style.color = token;
            return token && css(probe).color;
        });
        probe.remove();
        const [highlight, highlightMark, ...verdicts] = colors;
        for (const element of all('*')) {
            const style = css(element);
            const paint = ['backgroundColor', 'fill', 'stroke', ...sides.filter(side => paintsBorder(style, side)).map(side => `border${  side  }Color`)];
            const badPaint = paint.find(property => (style[property] === highlight || style[property] === highlightMark)
                && !element.closest('[data-you], [data-now]') || verdicts.includes(style[property]));
            const badText = verdicts.includes(style.color)
                && !element.closest('.status, .verdict, .open, .risky, .full, [data-verdict], [data-status]');
            if (badPaint || badText) add('marks', element, { paint: badPaint || 'color' });
        }
    }

    function rules() {
        for (const table of all('table')) {
            for (const row of table.rows) {
                const cells = [...row.cells].filter(visible);
                const ruled = cells.filter(cell => paintsBorder(css(cell), 'Bottom'));
                if (!ruled.length) continue;
                const gaps = ruled.slice(1).map((cell, index) => bounds(cell).left - bounds(ruled[index]).right);
                if (ruled.length !== cells.length || gaps.some(gap => gap > 1)) {
                    add('rules', row, { ruled: ruled.length, cells: cells.length, gap: Math.max(0, ...gaps) });
                }
                if (row.nextElementSibling && [...row.nextElementSibling.cells].some(cell =>
                    visible(cell) && paintsBorder(css(cell), 'Top') && bounds(cell).top - bounds(row).bottom < 6)) {
                    add('rules', row, { doubleRule: true });
                }
            }
        }
        for (const element of all('*')) {
            const next = element.nextElementSibling;
            if (!next || !visible(next) || !paintsBorder(css(element), 'Bottom') || !paintsBorder(css(next), 'Top')) continue;
            const a = bounds(element);
            const b = bounds(next);
            const gap = b.top - a.bottom;
            if (gap >= -1 && gap < 6 && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 6) {
                add('rules', element, { gap });
            }
        }
    }

    function empty() {
        for (const table of all('table')) {
            const rows = [...table.tBodies].flatMap(body => [...body.rows]).filter(visible);
            if (!rows.length) add('empty', table, { rows: 0 });
        }
        for (const chart of all('.chart-plot, [data-chart]')) {
            const data = [...chart.querySelectorAll('.current-line, .prior-line, .capacity-line, [data-series], [data-mark]')];
            if (!data.some(mark => visible(mark) && (bounds(mark).width || bounds(mark).height))) {
                add('empty', chart, { marks: 0 });
            }
        }
        for (const stat of all('[data-stat], .stat-value')) {
            if (/^(?:before|upcoming|pre)$/.test(stat.closest('[data-phase], [data-term-state]')?.getAttribute('data-phase')
                ?? stat.closest('[data-term-state]')?.getAttribute('data-term-state') ?? '') && /^0(?:\.0+)?$/.test(stat.textContent.trim())) {
                add('empty', stat, { value: 0 });
            }
        }
    }

    const measurements = { 'control-size': controlSize, rhythm, 'one-line': oneLine, gaps, align, boxes, underline,
        'action-style': actionStyle, disclosure, marks, rules, empty };
    for (const [name, measure] of Object.entries(measurements)) if (enabled.has(name)) measure();
    return findings;
}
