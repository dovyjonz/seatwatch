import assert from 'node:assert/strict';
import test from 'node:test';

import { netCourseSeatMovements, sectionSlotSeatsLeftDelta } from '../src/model/seatMovement.mjs';

const course = 'MATH 101';
const timestamps = ['08:00', '08:01', '08:02', '08:03', '08:04', '08:05'].map(time => `2026-06-01T${time}:00+05:00`);
const point = (i, e, c = 10) => ({ i, e, c });
const milestones = [0, 3].map(i => ({ time: timestamps[i], kind: 'slot' }));
const detail = {
    s: {
        '1L': { h: [point(0, 4), point(1, 5), point(2, 4)] },
        '2L': { h: [point(0, 4), point(1, 5), point(2, 6), point(3, 8), point(4, 7)] },
        '3L': { h: [point(0, 9), point(1, 9, 9), point(4, 3, 9)] },
        '4L': { h: [] },
    },
    ev: [
        { et: 'section_removed', sc: '3L', timestampIdx: 2 },
        { et: 'section_added', sc: '3L', timestampIdx: 4 },
    ],
};
const input = { course, detail, timestamps, milestones, asOf: timestamps[5] };

test('course seat movement cancels drops and re-adds in a slot without bridging section removal', () => {
    assert.deepEqual(netCourseSeatMovements(input), [
        { course, section: '2L', slotIndex: 1, timestamp: timestamps[4], left: 3, seatsLeftDelta: 1, kind: 'seatsReleased' },
        { course, section: '2L', slotIndex: 0, timestamp: timestamps[3], left: 2, seatsLeftDelta: -4, kind: 'seatsTaken' },
        { course, section: '3L', slotIndex: 0, timestamp: timestamps[1], left: 0, seatsLeftDelta: -1, kind: 'filled' },
    ]);
});

test('slot change keeps a gap for missing opening or closing section state', () => {
    assert.deepEqual(sectionSlotSeatsLeftDelta({ ...input, slotIndex: 0 }), { '1L': 0, '2L': -4, '3L': null, '4L': null });
    assert.deepEqual(sectionSlotSeatsLeftDelta({ ...input, slotIndex: 1 }), { '1L': 0, '2L': 1, '3L': null, '4L': null });
    assert.deepEqual(sectionSlotSeatsLeftDelta({ ...input, slotIndex: 1, asOf: timestamps[2] }), {});
});
