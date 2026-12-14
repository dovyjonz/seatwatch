import assert from 'node:assert/strict';
import test from 'node:test';

import { sparklineGeometry } from '../src/model/sparkline.mjs';

test('the sparkline leaves gaps at missing observations and clamps values to its scale', () => {
    const { segments, ticks } = sparklineGeometry([0, null, 110]);
    assert.deepEqual(segments, [[[3, 13]], [[61, 3]]]);
    assert.deepEqual(ticks, [3, 32, 61]);
});
