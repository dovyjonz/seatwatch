import assert from 'node:assert/strict';
import test from 'node:test';

import { indexedStepPath } from '../src/model/slotChart.mjs';
import { heatmapFillTone } from '../src/model/heatmap.mjs';

test('equal-width chart samples leave an open span when an observation is missing', () => {
    assert.equal(indexedStepPath([10, 15, null, 20], 20), 'M0 50 H100 V25 H200 M300 0 H400');
    assert.equal(indexedStepPath([null, null], 20), '');
});

test('the neutral heat scale switches ink at 55% and keeps full and empty distinct', () => {
    assert.deepEqual(heatmapFillTone(0), { share: 0, inverse: false });
    assert.deepEqual(heatmapFillTone(.55), { share: 34, inverse: false });
    assert.equal(heatmapFillTone(.56).inverse, true);
    assert.deepEqual(heatmapFillTone(1), { share: 90, inverse: true });
});
