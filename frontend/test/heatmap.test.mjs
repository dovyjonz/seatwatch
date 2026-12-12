import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHeatmapTerm, buildProfessorRows, defaultHeatmapColumn, otherTermSummary } from '../src/model/heatmap.mjs';
import { getSlotState } from '../src/model/slots.mjs';

const slots = ['Y4+', 'Y3', 'Y2', 'Y1', 'Y4+', 'Y3', 'Y2', 'Y1', 'ALL'].map((group, index) => ({
    kind: 'slot', round: `P${1 + Math.floor(index / 4)}`, group,
    time: new Date(Date.UTC(2026, 0, 13, 4 + index * 2)).toISOString(),
}));
const timestamps = [
    '2026-01-13T03:44:00Z', slots[0].time, '2026-01-13T04:42:00Z', slots[1].time, slots[2].time,
];
const removed = ['2S', '5S', '10S', '11S', '13S'];
const live = ['1S', '3S', '4S', '6S', '7S', '8S', '9S', '12S', '14S', '15S', '16S', '17S'];
const run = (i, e, c = 50) => ({ i, e, c });
const section = (name, ...h) => ({ in: name, ce: h.at(-1).e, cc: h.at(-1).c, h, t: 'S' });
const change = (section, t, kind, fields = {}) => ({ course: 'PHIL 210', section, t, kind, ...fields });
const context = { slots, timestamps, termState: 'live', now: Date.parse(timestamps.at(-1)) };

test('SysCourse-shaped terms give slot-start seats, counts, removal totals and event marks', () => {
    const spring = buildHeatmapTerm({
        detail: {
            s: Object.fromEntries(live.map((code, index) => [code, code === '17S'
                ? section('Last Instructor', run(3, 0))
                : section('Test Instructor', run(0, 0), run(1, index < 5 ? 50 : 25), run(3, 50))])),
            ev: [{ et: 'section_added', sc: '17S', timestampIdx: 3 }],
        },
        timestamps, asOf: timestamps.at(-1), milestones: slots,
        context: { ...context, timestamps: [...timestamps, '2026-01-13T03:02:00Z'] },
        changes: [
            ...removed.map((code, index) => change(code, index % 2 ? 0 : 5, 'removed', { value: index === 2 ? -40 : -50 })),
            change('1S', 2, 'profReplaced', { old: 'Old Instructor', new: 'Test Instructor' }),
            change('1S', 2, 'capRaised', { value: 1 }),
            change('1S', 2, 'capCut', { value: -3 }),
            change('17S', 3, 'added', { value: 50 }),
        ],
    });
    assert.deepEqual(spring.rows.map(row => row.code), live);
    assert.equal(spring.rows[0].cells[0].left, 0);
    assert.equal(spring.rows[5].cells[0].left, 25);
    assert.equal(spring.rows.at(-1).cells[0].left, null);
    assert.equal(spring.rows.at(-1).cells[1].left, 50);
    assert.equal(spring.rows.at(-1).cells[3].left, null);
    assert.deepEqual(spring.rows[0].cells[0].marks, ['professor', 'added', 'cut']);
    assert.match(spring.rows[0].cells[0].events[0], /New professor, Test Instructor, was Old Instructor/);
    assert.match(spring.rows[0].cells[0].events[1], /Raised \+1/);
    assert.deepEqual(spring.rows.at(-1).cells[1].marks, ['added']);
    assert.deepEqual(spring.removals, ['Removed before P1: 2S, 5S, 10S, 11S, 13S (−240 seats)']);
    assert.deepEqual(spring.answers[0], { value: '6 of 12', description: 'sections open, 150 seats', count: '6/12' });
    assert.deepEqual(spring.answers[1], { value: '1 of 12', description: 'sections open, 50 seats', count: '1/12' });
    assert.deepEqual(spring.answers[3], { value: '—', description: 'slot not open yet', count: '' });

    const fallSlots = [slots[0], slots[2], slots[3]];
    const fallCodes = ['1L', '3L', '5L', '7L', '8L', '9L', '10L', '11L', '12L', '13L', '14L'];
    const fall = buildHeatmapTerm({
        detail: { s: Object.fromEntries(fallCodes.map(code => [code, section('Test Instructor', run(0, 40, 40))])), ev: [] },
        timestamps, asOf: slots[3].time, milestones: fallSlots,
        changes: ['2L', '4L', '6L', '15L'].map(code => change(code, 0, 'removed', { value: -40 })),
        context: { ...context, slots: fallSlots, termState: 'ended' },
    });
    assert.equal(fall.rows.length, 11);
    assert.deepEqual(fall.removals, ['Removed before P1: 2L, 4L, 6L, 15L (−160 seats)']);
    assert.deepEqual(fall.answers.map(answer => answer.count), ['0/11', '0/11', '0/11']);
});

test('removal groups include raw removal events and prefer classified losses for the same section', () => {
    const model = buildHeatmapTerm({
        detail: {
            s: { '1S': section('Test Instructor', run(0, 0)) },
            ev: [
                { et: 'section_removed', sc: '1S', timestampIdx: 0 },
                { et: 'section_removed', sc: '2S', timestampIdx: 0 },
                { et: 'section_removed', sc: '5S', timestampIdx: 1 },
            ],
        },
        timestamps, asOf: timestamps.at(-1), milestones: slots,
        context: { ...context, timestamps: ['2026-01-13T03:02:00Z', ...timestamps] },
        changes: [change('5S', 2, 'removed', { value: -40 })],
    });
    assert.deepEqual(model.removals, [
        'Removed before P1: 2S',
        'Removed in P1 Y4+: 5S (−40 seats)',
    ]);
});

test('default column uses Your slot, then the browser open slot, then the first slot', () => {
    const summary = { milestones: slots, asOf: timestamps.at(-1), openSlotIndex: 2, termEnd: '2026-01-20T00:00:00Z' };
    const state = getSlotState(summary, { now: context.now });
    assert.equal(defaultHeatmapColumn(state, 'P1 Y1'), 3);
    assert.equal(defaultHeatmapColumn(state, 'P1 Y2'), 2);
    assert.equal(defaultHeatmapColumn(state, null), state.browserOpenSlotIndex);
    assert.equal(defaultHeatmapColumn({ ...state, now: Date.parse(timestamps[0]) }, null), 0);
});

test('Drop and Close columns use their last observed seats and count future Close as pending', () => {
    const [slot] = slots;
    const drop = { kind: 'deadline', label: 'Drop', time: '2026-01-13T05:00:00Z' };
    const close = { kind: 'deadline', label: 'Close', time: '2026-01-13T07:00:00Z' };
    const milestones = [slot, drop, close];
    const timestamps = [slot.time, '2026-01-13T04:55:00Z', '2026-01-13T06:55:00Z', '2026-01-13T07:05:00Z'];
    const detail = { s: { '1S': section('Test Instructor', run(0, 0), run(1, 25), run(2, 50), run(3, 45)) }, ev: [] };
    const data = { detail, timestamps, changes: [], context: { ...context, slots: [slot] }, milestones };
    const future = buildHeatmapTerm({ ...data, asOf: timestamps[2] });
    assert.deepEqual(future.rows[0].cells.map(cell => cell.left), [50, 25, null]);
    assert.deepEqual(future.answers.map(answer => answer.count), ['1/1', '1/1', '']);
    assert.equal(future.answers[2].description, 'milestone not reached yet');
    const past = buildHeatmapTerm({ ...data, asOf: timestamps[3] });
    assert.deepEqual(past.rows[0].cells.map(cell => cell.left), [50, 25, 0]);
    assert.deepEqual(past.answers.map(answer => answer.count), ['1/1', '1/1', '0/1']);
    assert.equal(defaultHeatmapColumn({ milestones, now: Date.parse(close.time) }, null), 2);
});

test('Professors use prior assignments and require all active sections full at a slot end', () => {
    const detail = {
        s: {
            '1S': section('A. Test, B. Test', run(0, 10)),
            '2S': section('C. New', run(0, 5)),
            '3S': section('TBA', run(0, 0)),
        },
    };
    const prior = {
        s: {
            '1L': section('DEPARTED', run(0, 50)),
            '3L': section('A. TEST', run(0, 0), run(4, 55)),
            '4L': section('B. Test', run(0, 25)),
        },
        ev: [{ et: 'instructor_changed', sc: '1L', timestampIdx: 4, ov: 'A. Test', nv: 'DEPARTED' }],
    };
    const rows = buildProfessorRows(detail, prior, timestamps,
        { asOf: timestamps.at(-1), termEnd: '2026-01-20T00:00:00Z', semester: 'Fall 2025' }, slots.slice(0, 3));
    assert.deepEqual(rows.map(({ name, left, fullBy }) => [name, left, fullBy.text]), [
        ['C. New', 45, '—'], ['A. Test', 40, 'P1 Y3'], ['B. Test', 40, 'never'],
    ]);
    assert.equal(rows[0].fullBy.title, "Didn't teach it in Fall 2025");
    assert.equal(rows[1].fullBy.className, 'fl');
});

test('other term summary matches the selected slot label', () => {
    const slots = [{ kind: 'slot', round: 'P1', group: 'Y2' }, { kind: 'deadline', label: 'Drop' }];
    const term = { name: 'Fall 2025', slots, data: { answers: [
        { value: '3 of 3', count: '3/3' }, { value: '2 of 3', count: '2/3' },
    ] } };
    assert.equal(otherTermSummary(term, 'P1 Y2'), 'Fall 2025: 3 of 3 sections had seats at this slot');
    assert.equal(otherTermSummary(term, 'Drop'), 'Fall 2025: 2 of 3 sections had seats at this slot');
    assert.equal(otherTermSummary(term, 'Close'), 'Fall 2025: no matching slot');
    assert.equal(otherTermSummary({ ...term, slots: [], data: null }, 'P1 Y2'), 'Not offered in Fall 2025');
});
