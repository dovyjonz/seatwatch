import assert from 'node:assert/strict';
import test from 'node:test';
import {
    allChangesEntry, graphMarkers, mergeGraphMarkers, overviewRows, watchRow,
} from '../src/model/eventText.mjs';

// Two Almaty days, with the last observation at 14:05 on the second day.
const timestamps = [
    '2025-12-16T18:58:00Z', '2025-12-16T19:02:00Z', '2025-12-17T03:44:00Z',
    '2025-12-17T05:42:00Z', '2025-12-17T05:47:00Z', '2025-12-17T08:17:00Z',
    '2025-12-17T08:25:00Z', '2025-12-17T08:27:00Z', '2025-12-17T09:05:00Z',
];
const context = {
    timestamps, sectionTypeNames: { Lb: 'Lab' },
    sectionHistory: {
        'PHIL 210': {
            '4S': [
                { timestampIdx: 0, enrollment: 9 }, { timestampIdx: 3, enrollment: 11 },
                { timestampIdx: 8, enrollment: 42 },
            ],
        },
    },
};
const event = (kind, t, fields) => ({ t, course: 'PHIL 210', section: '4S', kind, ...fields });
const raised = event('capRaised', 8, { value: 10 });
const cut = event('capCut', 8, { value: -10 });
const professor = event('profReplaced', 3, { old: 'A. Karimova', new: 'D. Lee' });
const sameTime = event('capRaised', 3, { value: 10 });
const later = event('capRaised', 4, { value: 2 });
const fill = event('filled', 8);
const sections = Array.from({ length: 6 }, (_, index) => (
    event('capRaised', 2, { course: 'MATH 161', section: `${index + 1}L`, value: 10 })
));
const batch = Array.from({ length: 94 }, (_, index) => (
    event('capRaised', 2, { course: `MATH ${161 + index}`, section: '2L', value: 10 })
));
const ended = {
    ...context, termState: 'ended',
    slots: [{ round: 'P1', group: 'Y2', time: timestamps[3] }],
};

const up = text => item(text, 'up');
const down = text => item(text, 'dn');
const neutral = text => item(text, 'mu');
const people = text => item(text, 'people');
function item(text, className) {
    return { text, className };
}

const blue = label => ['var(--up)', label];
const rust = label => ['var(--down)', label];
const grey = label => ['var(--ink-2)', label];
const ink = label => ['var(--ink)', label];

function overviewRow(at, text, value, className, suffix) {
    return { at, text, ...(value ? { value, className } : {}), ...(suffix ? { suffix } : {}) };
}

// Each case checks change text for Watching, the graph, and Overview.
const cases = [
    ['Seats taken or dropped', [event('seatsTaken', 7)], [], [], []],
    ['Section fills', [fill], [], [], []],
    ['Raised', [raised], [up('4S cap +10')], [blue('+10')],
        [overviewRow('14:05 PHIL 210 4S', 'Raised', '+10', 'up')]],
    ['Cut', [cut], [down('4S cap −10')], [rust('−10')],
        [overviewRow('14:05 PHIL 210 4S', 'Cut', '−10', 'dn')]],
    ['Cut below enrolled', [{ ...cut, over: 3 }],
        [down('4S cap −10, over by 3')], [rust('−10')],
        [overviewRow('14:05 PHIL 210 4S', 'Cut', '−10', 'dn', ', over by 3')]],
    ['Raised, then cut back same day', [event('capReverted', 8, { value: 10 })], [], [grey('')], [overviewRow('14:05 PHIL 210 4S', 'Cap changed and reverted')]],
    ['Added', [event('added', 2, { section: '9L', value: 24 })],
        [up('9L added +24')], [blue('+24')], [overviewRow('08:44 PHIL 210 9L', 'Added', '+24', 'up')]],
    ['Removed', [event('removed', 2, { section: '2L', value: -24 })],
        [down('2L removed −24')], [rust('−24')], [overviewRow('08:44 PHIL 210 2L', 'Removed', '−24', 'dn')]],
    ['Removed + added, same seats', [event('moved', 2, { section: '9L', related: '2L' })], [neutral('2L moved to 9L')], [grey('moved')],
        [overviewRow('08:44 PHIL 210 9L', 'Moved 2L → 9L')]],
    ['Removed + added, different seats', [event('replaced', 2, { section: '9L', related: '2L', value: 6 })], [up('2L → 9L, +6')], [blue('+6')],
        [overviewRow('08:44 PHIL 210 9L', 'Replaced 2L → 9L', '+6', 'up')]],
    ['Type changed', [event('typeChanged', 2, { section: '3Lb', related: '3L' })],
        [neutral('3L now lab')], [], [overviewRow('08:44 PHIL 210 3Lb', 'Type L → Lb')]],
    ['Assigned (was TBA)', [event('profAssigned', 3, { old: 'TBA', new: 'D. Lee' })], [people('4S professor assigned')], [ink('prof')],
        [overviewRow('10:42 PHIL 210 4S', 'Professor assigned')]],
    ['Replaced', [professor], [people('4S new professor')], [ink('prof')],
        [overviewRow('10:42 PHIL 210 4S', 'New professor', '+31 since', 'up')]],
    ['Removed (now TBA)', [event('profNowTBA', 3, { old: 'A. Karimova', new: 'TBA' })], [people('4S professor now TBA')],
        [ink('prof')], [overviewRow('10:42 PHIL 210 4S', 'Professor removed')]],
    ['Co-teacher added', [event('coTeacher', 3, { old: 'A. Karimova', new: 'A. Karimova, D. Lee' })], [people('4S + D. Lee')], [ink('prof')],
        [overviewRow('10:42 PHIL 210 4S', 'Co-teacher added')]],
    ['Co-teacher dropped', [event('coTeacher', 3, { old: 'A. Karimova, D. Lee', new: 'A. Karimova' })], [people('4S − D. Lee')], [ink('prof')],
        [overviewRow('10:42 PHIL 210 4S', 'Co-teacher dropped')]],
    ['Name spelling only', [event('spellingOnly', 3)], [], [], []],
    ['Professor + capacity, same time', [professor, sameTime],
        [people('4S new professor'), up('cap +10')], [ink('2 changes')],
        [overviewRow('10:42 PHIL 210 4S', 'New professor', '+31 since', 'up'),
            overviewRow('10:42 PHIL 210 4S', 'Raised', '+10', 'up')]],
    ['Three or more on one section', [professor, sameTime, later], [people('4S new professor'), neutral('+2 more')],
        [ink('3 changes')], [overviewRow('10:47 PHIL 210 4S', 'Raised', '+2', 'up'),
            overviewRow('10:42 PHIL 210 4S', 'New professor', '+31 since', 'up'),
            overviewRow('10:42 PHIL 210 4S', 'Raised', '+10', 'up')], context, true],
    ['Changes in several sections at once', sections,
        [up('6 sections cap +60')], [blue('6 sections')], [overviewRow('08:44 MATH 161', '6 sections', '+60', 'up')]],
    ['Many courses at once', batch, [], [blue('94 changes')], [
        ...batch.slice(0, 5).map(change => overviewRow(`08:44 ${change.course} 2L`, 'Raised', '+10', 'up')),
        '+89 more',
    ]],
    ['Changes minutes apart', [professor, later],
        [people('4S new professor'), up('cap +2')], [ink('2 changes')],
        [overviewRow('10:47 PHIL 210 4S', 'Raised', '+2', 'up'),
            overviewRow('10:42 PHIL 210 4S', 'New professor', '+31 since', 'up')], context, true],
    ['Cut, then section fills', [cut, fill], [down('4S cap −10')],
        [rust('−10')], [overviewRow('14:05 PHIL 210 4S', 'Cut', '−10', 'dn')]],
    ['Same events, previous term', [professor],
        [], [ink('prof')], [overviewRow('in P1 Y2 PHIL 210 4S', 'New professor')], ended],
];

for (const [name, changes, watch, graph, overview, options = context, nearby = false] of cases) {
    test(name, () => {
        const actualWatch = watchRow(changes === batch ? [] : changes, options);
        const markers = graphMarkers(changes, options);
        const actualGraph = (nearby ? [mergeGraphMarkers(markers)] : markers)
            .map(({ colour, label }) => [colour, label]);
        const actualOverview = overviewRows(changes, options).flatMap(({ time, rows, more }) => [
            ...rows.map(({ course, section, ...row }) => ({
                at: `${time} ${course}${section ? ` ${section}` : ''}`, ...row,
            })),
            ...[more].filter(Boolean),
        ]);
        assert.deepEqual(actualWatch, watch);
        assert.deepEqual(actualGraph, graph);
        assert.deepEqual(actualOverview, overview);
        const history = changes.map(change => allChangesEntry(change, options)).filter(Boolean);
        assert.doesNotMatch(JSON.stringify([actualWatch, actualGraph, actualOverview, history]), /\+-/);
    });
}

test('All changes keeps every classified event, including fills and prior slots', () => {
    const options = { ...context, slots: [{ round: 'P1', group: 'Y3', time: timestamps[8] }] };
    assert.deepEqual(watchRow([professor, cut], options), [down('4S cap −10')]);
    assert.deepEqual(allChangesEntry(professor, options), {
        section: '4S', time: 'Wed 17 Dec 10:42', text: 'New professor, D. Lee, was A. Karimova, +31 since',
        strike: 'A. Karimova',
    });
    assert.equal(allChangesEntry({ ...cut, over: 3 }, options).text, 'Cut −10, over by 3');
    assert.deepEqual(allChangesEntry(fill, options), { section: '4S', time: '+0 min', text: 'filled' });
});

test('All changes uses the same slot-relative and calendar time labels in live and ended terms', () => {
    const slots = [{ round: 'P2', group: 'Y2', time: '2026-12-29T08:05:00Z' }];
    const timestamps = ['2026-12-29T08:09:00Z', '2026-12-29T09:04:59Z', '2026-12-29T09:05:00Z'];
    const changes = timestamps.map((_, t) => event('capRaised', t, { section: '3L', value: 5 }));
    for (const termState of ['live', 'ended']) {
        assert.deepEqual(changes.map(change => allChangesEntry(change, { slots, timestamps, termState })), [
            { section: '3L', time: '+4 min', text: 'Raised +5' },
            { section: '3L', time: '+59 min', text: 'Raised +5' },
            { section: '3L', time: 'Tue 29 Dec 14:05', text: 'Raised +5' },
        ]);
    }
});

test('signed thousands in watch notes', () => {
    const fewer = event('replaced', 2, { section: '9L', related: '2L', value: -1234 });
    assert.deepEqual(watchRow([fewer], context), [down('2L → 9L, −1,234')]);
});

test('professor changes use the enrollment history of their own course and section', () => {
    const change = { ...professor, course: 'MATH 161' };
    const options = {
        ...context,
        sectionHistory: {
            ...context.sectionHistory,
            'MATH 161': { '4S': [{ timestampIdx: 3, enrollment: 12 }, { timestampIdx: 8, enrollment: 19 }] },
        },
    };
    assert.deepEqual(overviewRows([professor, change], options), [{
        time: '10:42', more: '', rows: [
            { course: 'PHIL 210', section: '4S', text: 'New professor', value: '+31 since', className: 'up' },
            { course: 'MATH 161', section: '4S', text: 'New professor', value: '+7 since', className: 'up' },
        ],
    }]);
    assert.equal(allChangesEntry(change, options).text, 'New professor, D. Lee, was A. Karimova, +7 since');
});

test('a spatial graph merge counts all changes and uses the people colour in a mixed cluster', () => {
    const markers = graphMarkers([professor, sameTime, later], context);
    assert.deepEqual(mergeGraphMarkers(markers), {
        t: Date.parse(timestamps[3]), colour: 'var(--ink)', label: '3 changes', count: 3,
    });
});
