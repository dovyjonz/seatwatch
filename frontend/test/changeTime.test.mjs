import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeRange } from '../src/model/changeTime.mjs';

test('change ranges use Almaty dates and preserve same-day bounds', () => {
    assert.equal(changeRange('2026-12-15T15:20:20', '2026-12-08T21:35:51'), '8–15 Dec');
    assert.equal(changeRange('2026-12-05T10:05:00', '2026-11-28T10:00:00'), '28 Nov–5 Dec');
    assert.equal(changeRange('2027-01-02T10:05:00', '2026-12-30T10:00:00'), '30 Dec–2 Jan');
    assert.equal(changeRange('2026-12-08T10:20:00Z', '2026-12-08T04:00:00Z'), '8 Dec, 09:00–15:20');
    assert.equal(changeRange('2026-12-16T10:05:00', '2026-12-16T09:05:00'), null);
    assert.equal(changeRange('2026-12-16T10:05:01', '2026-12-16T09:05:00'), '16 Dec, 09:05–10:05');
});
