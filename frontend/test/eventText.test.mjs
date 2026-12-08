import assert from 'node:assert/strict';
import test from 'node:test';
import {
    allChangesEntry, graphMarkers, mergeGraphMarkers, overviewRows, sectionChips, watchRow,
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
const one = event('reopened', 7, { value: 1 });
const reopen = event('reopened', 7, { value: 3 });
const repeats = [one, event('reopened', 5, { value: 2 }), event('reopened', 6, { value: 1 })];
const raised = event('capRaised', 8, { value: 10 });
const cut = event('capCut', 8, { value: -10 });
const professor = event('profReplaced', 3, { old: 'A. Karimova', new: 'D. Lee' });
const sameTime = event('capRaised', 3, { value: 10 });
const later = event('reopened', 4, { value: 2 });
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
const people = (text, strike) => item(text, 'people', strike);
function item(text, className, strike) {
    return { text, className, ...(strike ? { strike } : {}) };
}

const blue = label => ['var(--up)', label];
const rust = label => ['var(--down)', label];
const grey = label => ['var(--ink-2)', label];
const ink = label => ['var(--ink)', label];
const newProfessor = people('New 10:42, was A. Karimova, +31 since', 'A. Karimova');

function overviewRow(at, text, value, className, suffix) {
    return { at, text, ...(value ? { value, className } : {}), ...(suffix ? { suffix } : {}) };
}

// Each case checks every SysEvents column. In a batch the section column shows an
// individual section, and the watch column applies to a single watched course.
const cases = [
    ['Seats taken or dropped', [event('seatsTaken', 7)], [], [], [], []],
    ['Section fills', [fill], [], [], [], []],
    ['Reopens, 1 seat', [one], [up('Reopened +1 13:27')], [up('4S reopened +1')], [blue('')], []],
    ['Reopens, 2+ seats', [reopen], [up('Reopened +3 13:27')], [up('4S reopened +3')], [blue('+3')],
        [overviewRow('13:27 PHIL 210 4S', 'Reopened', '+3', 'up')]],
    ['Reopens 3× today', repeats, [up('Reopened ×3, +4 today')], [up('4S reopened ×3')],
        [blue(''), blue(''), blue('')], [overviewRow('13:27 PHIL 210 4S', 'Reopened', '+4', 'up', ' total')]],
    ['Raised', [raised], [up('Cap +10 14:05')], [up('4S cap +10')], [blue('+10')],
        [overviewRow('14:05 PHIL 210 4S', 'Raised', '+10', 'up')]],
    ['Raised while full', [event('reopenedByCap', 8, { value: 10 })],
        [up('Reopened by cap +10')], [up('4S reopened by cap +10')], [blue('+10')],
        [overviewRow('14:05 PHIL 210 4S', 'Raised (was full)', '+10', 'up')]],
    ['Cut', [cut], [down('Cap −10 14:05')], [down('4S cap −10')], [rust('−10')],
        [overviewRow('14:05 PHIL 210 4S', 'Cut', '−10', 'dn')]],
    ['Cut below enrolled', [{ ...cut, over: 3 }], [down('Cap −10, over by 3')],
        [down('4S cap −10, over by 3')], [rust('−10')],
        [overviewRow('14:05 PHIL 210 4S', 'Cut', '−10', 'dn', ', over by 3')]],
    ['Raised, then cut back same day', [event('capReverted', 8, { value: 10 })],
        [neutral('Cap +10 then −10')], [], [grey('')], [overviewRow('14:05 PHIL 210 4S', 'Cap changed and reverted')]],
    ['Added', [event('added', 2, { section: '9L', value: 24 })], [up('Added 08:44')],
        [up('9L added +24')], [blue('+24')], [overviewRow('08:44 PHIL 210 9L', 'Added', '+24', 'up')]],
    ['Removed', [event('removed', 2, { section: '2L', value: -24 })], [down('Removed 08:44')],
        [down('2L removed −24')], [rust('−24')], [overviewRow('08:44 PHIL 210 2L', 'Removed', '−24', 'dn')]],
    ['Removed + added, same seats', [event('moved', 2, { section: '9L', related: '2L' })],
        [neutral('Moved from 2L 08:44')], [neutral('2L moved to 9L')], [grey('moved')],
        [overviewRow('08:44 PHIL 210 9L', 'Moved 2L → 9L')]],
    ['Removed + added, different seats', [event('replaced', 2, { section: '9L', related: '2L', value: 6 })],
        [neutral('Replaces 2L, cap +6')], [up('2L → 9L, +6')], [blue('+6')],
        [overviewRow('08:44 PHIL 210 9L', 'Replaced 2L → 9L', '+6', 'up')]],
    ['Type changed', [event('typeChanged', 2, { section: '3Lb', related: '3L' })], [neutral('Was 3L')],
        [neutral('3L now lab')], [], [overviewRow('08:44 PHIL 210 3Lb', 'Type L → Lb')]],
    ['Assigned (was TBA)', [event('profAssigned', 3, { old: 'TBA', new: 'D. Lee' })],
        [people('Assigned 10:42')], [people('4S professor assigned')], [ink('prof')],
        [overviewRow('10:42 PHIL 210 4S', 'Professor assigned')]],
    ['Replaced', [professor], [newProfessor], [people('4S new professor')], [ink('prof')],
        [overviewRow('10:42 PHIL 210 4S', 'New professor', '+31 since', 'up')]],
    ['Removed (now TBA)', [event('profNowTBA', 3, { old: 'A. Karimova', new: 'TBA' })],
        [people('Now TBA, was A. Karimova', 'A. Karimova')], [people('4S professor now TBA')],
        [ink('prof')], [overviewRow('10:42 PHIL 210 4S', 'Professor removed')]],
    ['Co-teacher added', [event('coTeacher', 3, { old: 'A. Karimova', new: 'A. Karimova, D. Lee' })],
        [people('+ D. Lee 10:42')], [people('4S + D. Lee')], [ink('prof')],
        [overviewRow('10:42 PHIL 210 4S', 'Co-teacher added')]],
    ['Co-teacher dropped', [event('coTeacher', 3, { old: 'A. Karimova, D. Lee', new: 'A. Karimova' })],
        [people('− D. Lee 10:42')], [people('4S − D. Lee')], [ink('prof')],
        [overviewRow('10:42 PHIL 210 4S', 'Co-teacher dropped')]],
    ['Name spelling only', [event('spellingOnly', 3)], [], [], [], []],
    ['Professor + capacity, same time', [professor, sameTime], [newProfessor, up('Cap +10')],
        [people('4S new professor'), up('cap +10')], [ink('2 changes')],
        [overviewRow('10:42 PHIL 210 4S', 'New professor', '+31 since', 'up'),
            overviewRow('10:42 PHIL 210 4S', 'Raised', '+10', 'up')]],
    ['Three or more on one section', [professor, sameTime, later],
        [newProfessor, up('Cap +10'), neutral('+1 more')], [people('4S new professor'), neutral('+2 more')],
        [ink('3 changes')], [overviewRow('10:47 PHIL 210 4S', 'Reopened', '+2', 'up'),
            overviewRow('10:42 PHIL 210 4S', 'New professor', '+31 since', 'up'),
            overviewRow('10:42 PHIL 210 4S', 'Raised', '+10', 'up')], context, true],
    ['Changes in several sections at once', sections, [up('Cap +10 08:44')],
        [up('6 sections cap +60')], [blue('6 sections')], [overviewRow('08:44 MATH 161', '6 sections', '+60', 'up')]],
    ['Many courses at once', batch, [], [], [blue('94 changes')], [
        ...batch.slice(0, 5).map(change => overviewRow(`08:44 ${change.course} 2L`, 'Raised', '+10', 'up')),
        '+89 more',
    ]],
    ['Changes minutes apart', [professor, later], [newProfessor, up('Reopened +2 10:47')],
        [people('4S new professor'), up('reopened +2')], [ink('2 changes')],
        [overviewRow('10:47 PHIL 210 4S', 'Reopened', '+2', 'up'),
            overviewRow('10:42 PHIL 210 4S', 'New professor', '+31 since', 'up')], context, true],
    ['Cut, then section fills', [cut, fill], [down('Cap −10 14:05')], [down('4S cap −10')],
        [rust('−10')], [overviewRow('14:05 PHIL 210 4S', 'Cut', '−10', 'dn')]],
    ['Same events, previous term', [professor], [people('New in P1 Y2, was A. Karimova', 'A. Karimova')],
        [], [ink('prof')], [overviewRow('in P1 Y2 PHIL 210 4S', 'New professor')], ended],
];

for (const [name, changes, chips, watch, graph, overview, options = context, nearby = false] of cases) {
    test(name, () => {
        const section = changes === sections ? [sections[1]] : changes === batch ? [] : changes;
        const actualChips = sectionChips(section, options);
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
        assert.deepEqual(actualChips, chips);
        assert.deepEqual(actualWatch, watch);
        assert.deepEqual(actualGraph, graph);
        assert.deepEqual(actualOverview, overview);
        const history = changes.map(change => allChangesEntry(change, options)).filter(Boolean);
        assert.doesNotMatch(JSON.stringify([actualChips, actualWatch, actualGraph, actualOverview, history]), /\+-/);
    });
}

test('All changes keeps every classified event, including single-seat reopens and expired chips', () => {
    const options = { ...context, slots: [{ round: 'P1', group: 'Y3', time: timestamps[8] }] };
    assert.deepEqual(sectionChips([professor, cut], options), [down('Cap −10 14:05')]);
    assert.deepEqual(watchRow([professor, cut], options), [down('4S cap −10')]);
    assert.deepEqual(allChangesEntry(professor, options), {
        section: '4S', time: 'Wed 17 Dec 10:42', text: 'New professor, D. Lee, was A. Karimova, +31 since',
        strike: 'A. Karimova',
    });
    assert.deepEqual(repeats.map(change => allChangesEntry(change, options).text), [
        'reopened 1 seat', 'reopened 2 seats', 'reopened 1 seat',
    ]);
    assert.equal(allChangesEntry({ ...cut, over: 3 }, options).text, 'Cut −10, over by 3');
    assert.deepEqual(allChangesEntry(fill, options), { section: '4S', time: '+0 min', text: 'filled' });
});

test('All changes uses the same slot-relative and calendar time labels in live and ended terms', () => {
    const slots = [{ round: 'P2', group: 'Y2', time: '2026-12-29T08:05:00Z' }];
    const timestamps = ['2026-12-29T08:09:00Z', '2026-12-29T09:04:59Z', '2026-12-29T09:05:00Z'];
    const changes = timestamps.map((_, t) => event('reopened', t, { section: '3L', value: 5, slotIndex: 0 }));
    for (const termState of ['live', 'ended']) {
        assert.deepEqual(changes.map(change => allChangesEntry(change, { slots, timestamps, termState })), [
            { section: '3L', time: '+4 min', text: 'reopened 5 seats' },
            { section: '3L', time: '+59 min', text: 'reopened 5 seats' },
            { section: '3L', time: 'Tue 29 Dec 14:05', text: 'reopened 5 seats' },
        ]);
    }
});

test('newest first within a chip rank, with section removals first and no input mutation', () => {
    const older = event('capRaised', 2, { value: 1 });
    const removed = event('removed', 7, { value: -10 });
    assert.deepEqual(sectionChips(Object.freeze([older, raised]), context), [up('Cap +10 14:05'), up('Cap +1 08:44')]);
    assert.deepEqual(sectionChips([raised, professor, removed], context), [
        down('Removed 13:27'), newProfessor, neutral('+1 more'),
    ]);
});

test('times use Almaty days and historical slot labels, including before P1', () => {
    const early = event('reopened', 0, { value: 1 });
    const midnight = event('reopened', 1, { value: 2 });
    assert.deepEqual(sectionChips([early, midnight], context), [up('Reopened +2 00:02'), up('Reopened +1 Tue 23:58')]);
    const archived = { ...ended, slots: [{ round: 'P1', group: 'Y3', time: '2025-12-17T05:43:00Z' }] };
    assert.deepEqual(sectionChips([professor, later], archived), [
        people('New before P1, was A. Karimova', 'A. Karimova'), up('Reopened +2 in P1 Y3 +4 min'),
    ]);
});

test('signed thousands and zero professor gains', () => {
    const fewer = event('replaced', 2, { section: '9L', related: '2L', value: -1234 });
    assert.deepEqual(sectionChips([fewer], context), [neutral('Replaces 2L, cap −1,234')]);
    assert.deepEqual(watchRow([fewer], context), [down('2L → 9L, −1,234')]);
    assert.deepEqual(sectionChips([professor], { ...context, sectionHistory: {} }), [
        people('New 10:42, was A. Karimova', 'A. Karimova'),
    ]);
    const sectionHistory = {
        'PHIL 210': { '4S': [{ timestampIdx: 2, enrollment: 12 }, { timestampIdx: 8, enrollment: 5 }] },
    };
    assert.deepEqual(sectionChips([professor], { ...context, sectionHistory }), [
        people('New 10:42, was A. Karimova, −7 since', 'A. Karimova'),
    ]);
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
    assert.deepEqual(sectionChips([change], options), [
        people('New 10:42, was A. Karimova, +7 since', 'A. Karimova'),
    ]);
    assert.equal(allChangesEntry(change, options).text, 'New professor, D. Lee, was A. Karimova, +7 since');
});

test('a spatial graph merge counts all changes and uses the people colour in a mixed cluster', () => {
    const markers = graphMarkers([professor, sameTime, later], context);
    assert.deepEqual(mergeGraphMarkers(markers), {
        t: Date.parse(timestamps[3]), colour: 'var(--ink)', label: '3 changes', count: 3,
    });
    assert.equal(mergeGraphMarkers(graphMarkers(repeats, context)).label, '3 changes');
});
