import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../scripts/lint-css-scale.mjs', import.meta.url));

for (const [fixture, rule] of Object.entries({
    'font-size': 'font-size',
    'font-weight': 'font-weight',
    'text-transform': 'text-transform',
    'letter-spacing': 'letter-spacing',
    transition: 'motion',
    keyframes: 'motion',
    'control-class': 'control-class',
    allowed: null,
})) {
    test(`CSS scale lint: ${fixture}`, () => {
        const file = fileURLToPath(new URL(`../scripts/fixtures/css-scale/${fixture}.css`, import.meta.url));
        const result = spawnSync(process.execPath, [script, file], { encoding: 'utf8' });
        assert.equal(result.status, rule ? 1 : 0, result.stderr);
        if (rule) assert.match(result.stderr, new RegExp(`\\[${rule}\\]`));
    });
}
