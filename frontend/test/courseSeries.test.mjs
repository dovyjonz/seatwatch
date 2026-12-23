import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCourseSeries } from '../src/model/courseSeries.mjs';
import { toInstant } from '../src/model/slots.mjs';

const timestamps = ['2026-08-05 08:55:00', '2026-08-05 09:00:00', '2026-08-05 09:05:00',
    '2026-08-05 09:10:00', '2026-08-05 09:15:00', '2026-08-05 09:20:00'];
const [first, opens, five, ten, fifteen, latest] = timestamps.map(toInstant);
const summary = { asOf: timestamps.at(-1), sectionTypeNames: { L: 'Lecture', R: 'Recitation', B: 'Lab', Lb: 'Lab' } };
const section = (t, runs) => ({ t, h: runs.map(([i, e, c]) => ({ i, e, c })) });

test('defaults to the summary limiting type and switches to the selected section totals', () => {
    const detail = {
        s: {
            '1L': section('Lecture', [[0, 2, 24], [1, 8, 24]]),
            '2L': section('L', [[1, 3, 15], [2, 6, 18]]),
            '1R': section('R', [[0, 1, 10], [2, 9, 10]]),
        },
        ev: [
            { et: 'section_added', sc: '2L', timestampIdx: 1 },
            { et: 'section_removed', sc: '2L', timestampIdx: 3 },
            { et: 'section_added', sc: '2L', timestampIdx: 4 },
        ],
    };
    const chart = buildCourseSeries(detail, timestamps, summary, { limitingType: 'Recitation' });
    assert.deepEqual(chart.types, ['Lecture', 'Recitation']);
    assert.equal(chart.defaultType, 'Recitation');
    assert.deepEqual(chart.byType.get(chart.defaultType), {
        taken: [[first, 1], [five, 9]], capacity: [[first, 10]],
    });
    assert.deepEqual(chart.byType.get('Lecture'), {
        taken: [[first, 2], [opens, 11], [five, 14], [ten, 8], [fifteen, 14]],
        capacity: [[first, 24], [opens, 39], [five, 42], [ten, 24], [fifteen, 42]],
    });
    assert.deepEqual(chart.bySection.get('2L'), {
        type: 'Lecture',
        taken: [[opens, 3], [five, 6], [ten, null], [fifteen, 6]],
        capacity: [[opens, 15], [five, 18], [ten, null], [fifteen, 18]],
    });
});

test('registration unavailable bands follow any full required type and close at the latest observation', () => {
    const detail = {
        s: {
            '1L': section('L', [[0, 0, 20], [2, 30, 20]]),
            '2L': section('L', [[0, 0, 10]]),
            '1B': section('B', [[0, 5, 5], [1, 4, 5], [3, 5, 5]]),
            '2Lb': section('Lb', [[0, 5, 5]]),
        },
        ev: [],
    };
    const chart = buildCourseSeries(detail, timestamps, summary, { limitingType: 'Lab' });
    assert.deepEqual(chart.types, ['Lab', 'Lecture']);
    assert.deepEqual(chart.unavailable, [[first, opens], [ten, latest]]);

    const single = buildCourseSeries({ s: { '1B': detail.s['1B'] }, ev: [] }, timestamps, summary, { limitingType: 'Lab' });
    assert.deepEqual(single.unavailable, []);
});

test('a selected type ends at its removal and starts again only when it returns', () => {
    const chart = buildCourseSeries({
        s: { '1L': section('L', [[0, 8, 20], [4, 15, 20]]) },
        ev: [
            { et: 'section_removed', sc: '1L', timestampIdx: 2 },
            { et: 'section_added', sc: '1L', timestampIdx: 4 },
        ],
    }, timestamps, summary, { limitingType: 'Lecture' });
    assert.deepEqual(chart.byType.get('Lecture'), {
        taken: [[first, 8], [five, null], [fifteen, 15]],
        capacity: [[first, 20], [five, null], [fifteen, 20]],
    });
});
