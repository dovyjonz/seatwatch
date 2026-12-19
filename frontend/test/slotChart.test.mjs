import assert from 'node:assert/strict';
import test from 'node:test';

import { observationAt, slotPosition, stepPath } from '../src/model/slotChart.mjs';
import { buildRegistrationUnavailableIntervals } from '../src/model/unavailable.mjs';
import { heatmapFillTone } from '../src/model/heatmap.mjs';

test('time runs linearly inside each slot and the final slot ends at the last observation', () => {
    const starts = [0, 100, 300];
    assert.equal(slotPosition(starts, 500, -1), null);
    assert.equal(slotPosition(starts, 500, 50), 0.5);
    assert.equal(slotPosition(starts, 500, 200), 1.5);
    assert.equal(slotPosition(starts, 500, 400), 2.5);
    assert.equal(slotPosition(starts, 500, 500), 3);
    assert.equal(slotPosition(starts, 300, 300), 2);
});

test('the path steps at every observation and a gap leaves an open span', () => {
    const point = (x, taken) => ({ t: x, x, taken, capacity: 20 });
    const points = [point(0.1, 10), point(0.4, 12), point(0.7, 15), point(1.5, null), point(2, 20)];
    const level = ({ taken }) => taken === null ? null : 100 - taken * 5;
    assert.equal(stepPath(points, 3, level), 'M10 50 H40 V40 H70 V25 H150 M200 0 H300');
    assert.equal(stepPath([point(0, null)], 1, level), '');
});

test('the observation at a position is the latest one before it', () => {
    const points = [{ x: 0.2, taken: 1 }, { x: 1.2, taken: null }, { x: 2, taken: 3 }];
    assert.equal(observationAt(points, 0.1), undefined);
    assert.equal(observationAt(points, 1)?.taken, 1);
    assert.equal(observationAt(points, 1.5), undefined);
    assert.equal(observationAt(points, 2)?.taken, 3);
});

test('registration unavailable intervals retain the limiting types and extend to the observed end', () => {
    assert.deepEqual(buildRegistrationUnavailableIntervals([
        { x: 10, registrationUnavailable: true, limitingTypes: ['Rec'] },
        { x: 20, registrationUnavailable: true, limitingTypes: ['Lab', 'Rec'] },
        { x: 30 },
        { x: 40, registrationUnavailable: true },
    ], 50), [
        { xMin: 10, xMax: 30, limitingTypes: ['Rec', 'Lab'] },
        { xMin: 40, xMax: 50, limitingTypes: [] },
    ]);
});

test('the neutral heat scale switches ink at 55% and keeps full and empty distinct', () => {
    assert.deepEqual(heatmapFillTone(0), { share: 0, inverse: false });
    assert.deepEqual(heatmapFillTone(.55), { share: 34, inverse: false });
    assert.equal(heatmapFillTone(.56).inverse, true);
    assert.deepEqual(heatmapFillTone(1), { share: 90, inverse: true });
});
