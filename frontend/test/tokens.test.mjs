import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import postcss from 'postcss';

const tokens = postcss.parse(await readFile(new URL('../src/ui/tokens.css', import.meta.url), 'utf8'));
const pairs = [
    ['ink', 'paper', 4.5], ['muted', 'paper', 4.5], ['muted', 'hover', 4.5],
    ['open', 'paper', 4.5], ['risky', 'paper', 4.5], ['full', 'paper', 4.5],
    ['on-hl', 'hl', 4.5], ['rule-strong', 'paper', 3], ['tg-text', 'tg-bg', 4.5],
    ['tg-hint', 'tg-bg', 4.5], ['tg-link', 'tg-bg', 4.5],
];

function readColors(selector) {
    const colors = {};
    tokens.walkRules(selector, rule => {
        rule.walkDecls(/^--/, declaration => {
            if (declaration.value.startsWith('oklch(')) colors[declaration.prop.slice(2)] = declaration.value;
        });
    });
    return colors;
}

function luminance(color) {
    assert.match(color, /^oklch\([.\d]+ [ .\d]+ [ .\d]+\)$/);
    const [lightness, chroma, hue] = color.slice(6, -1).split(' ').map(Number);
    // Convert OKLCH through OKLab to linear sRGB, then use WCAG's luminance coefficients.
    const a = chroma * Math.cos(hue * Math.PI / 180);
    const b = chroma * Math.sin(hue * Math.PI / 180);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    const rgb = [
        +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ].map(value => Math.min(1, Math.max(0, value)));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

const light = readColors(':root');
const systemDark = readColors(':root:not([data-theme])');
const explicitDark = readColors(':root[data-theme=dark]');

test('system and explicit dark modes use the same palette', () => {
    assert.notEqual(systemDark.paper, light.paper);
    assert.deepEqual(explicitDark, systemDark);
});

for (const [scheme, colors] of Object.entries({ light, dark: { ...light, ...systemDark } })) {
    test(`${scheme} token contrast meets the design thresholds`, () => {
        for (const [foreground, background, minimum] of pairs) {
            const a = luminance(colors[foreground]);
            const b = luminance(colors[background]);
            const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            assert.ok(ratio >= minimum, `${foreground}/${background} = ${ratio.toFixed(2)}:1; need ${minimum}:1`);
        }
    });
}
