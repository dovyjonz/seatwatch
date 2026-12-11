import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import postcss from 'postcss';

const tokens = postcss.parse(await readFile(new URL('../src/ui/tokens.css', import.meta.url), 'utf8'));
const pairs = [
    ['ink', 'paper', 4.5],
    ['ink-2', 'paper', 4.5],
    ['ink', 'tint', 4.5],
    ['ink-2', 'tint', 4.5],
    ['up', 'paper', 4.5],
    ['down', 'paper', 4.5],
    ['up', 'up-tint', 4.5],
    ['down', 'down-tint', 4.5],
    ['paper', 'down', 4.5],
    ['accent-ink', 'accent', 4.5],
    ['ink-3', 'paper', 3],
];

function readColors(selector, media) {
    const colors = {};
    tokens.walkRules(selector, rule => {
        if (media && rule.parent.params !== media) return;
        rule.walkDecls(/^--/, declaration => {
            colors[declaration.prop.slice(2)] = declaration.value;
        });
    });
    return colors;
}

function luminance(hex) {
    assert.match(hex, /^#[0-9a-f]{6}$/i);
    const [red, green, blue] = hex.slice(1).match(/../g).map(component => {
        const sRGB = parseInt(component, 16) / 255;
        return sRGB <= 0.04045 ? sRGB / 12.92 : ((sRGB + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

const light = readColors(':root');
const systemDark = readColors(':root:not([data-theme="light"])', '(prefers-color-scheme: dark)');
const explicitDark = readColors(':root[data-theme="dark"]');

test('system and explicit dark modes use the same palette', () => {
    assert.notEqual(systemDark.paper, light.paper);
    assert.deepEqual(explicitDark, systemDark);
});

for (const [scheme, colors] of Object.entries({ light, dark: { ...light, ...systemDark } })) {
    test(`${scheme} token contrast meets the design thresholds`, () => {
        assert.equal(colors['accent-ink'], '#151515');
        for (const [foreground, background, minimum] of pairs) {
            const a = luminance(colors[foreground]);
            const b = luminance(colors[background]);
            const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            assert.ok(ratio >= minimum, `${foreground}/${background} = ${ratio.toFixed(2)}:1; need ${minimum}:1`);
        }
    });
}
