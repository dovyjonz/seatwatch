import assert from 'node:assert/strict';
import test from 'node:test';
import {
    alignPreviousMilestones,
    beforeLabelX,
    buildPreviousSeries,
    buildRegistrationUnavailableIntervals,
    createTimeScale,
    createValueScale,
    formatGraphReadout,
    formatSlotDate,
    GRAPH_FRAME,
    graphLabelAnchor,
    graphLabelOffsets,
    mergeGraphMarkers,
    rescalePrevious,
    valueAt,
} from '../src/model/graphScale.mjs';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const first = Date.parse('2025-12-17T09:00:00+05:00');
const slot = (t, round, group) => ({ kind: 'slot', t, round, group });
const deadline = (t, label) => ({ kind: 'deadline', t, label });
const slots = [
    slot(first, 'P1', 'Y4+'),
    slot(first + 2 * hour, 'P1', 'Y3'),
    slot(first + 4 * hour, 'P1', 'Y2'),
    slot(first + 2 * day, 'P3', 'ALL'),
];
const { axis, start, right, base, top } = GRAPH_FRAME;
const width = start + right + 100 * slots.length;

test('slot columns stretch the first five and thirty minutes and reserve a before gutter', () => {
    const scale = createTimeScale(slots, width, { before: first - hour });
    const t = slots[2].t;
    assert.equal(scale.xAt(t), 274);
    assert.equal(scale.xAt(t + 5 * minute), 294);
    assert.equal(scale.xAt(t + 30 * minute), 324);
    assert.ok(Math.abs(scale.xAt(t + hour) - (324 + 50 / 3)) < 1e-9);
    assert.equal(scale.xAt(t + day), 374);
    assert.equal(scale.xAt(first - hour), axis);
    assert.equal(scale.xAt(first - 30 * minute), axis + 8);
    for (const time of [t, t + 4 * minute, t + 22 * minute, t + hour, first - 30 * minute]) {
        assert.equal(scale.tAt(scale.xAt(time)), time);
    }
});

test('Drop and Close have equal columns and the intervals between milestones remain visible', () => {
    const last = slots.at(-1).t;
    const drop = last + 30 * day;
    const close = drop + 2 * day;
    const milestones = [...slots, deadline(drop, 'Drop'), deadline(close, 'Close')];
    const scale = createTimeScale(milestones, width + 200);
    const thirty = last + 30 * minute;
    assert.equal(scale.end, close + day);
    assert.equal(scale.columnWidth, 100);
    assert.deepEqual(milestones.map(({ t }) => scale.xAt(t)), [74, 174, 274, 374, 474, 574]);
    assert.equal(scale.xAt(last + 5 * minute), 394);
    assert.equal(scale.xAt(thirty), 424);
    assert.equal(scale.xAt((thirty + drop) / 2), 449);
    assert.equal(scale.xAt(drop + 5 * minute), 494);
    assert.equal(scale.xAt((drop + 30 * minute + close) / 2), 549);
    assert.equal(scale.xAt(scale.end), 674);
    for (const time of [drop, drop + 8 * hour, close, close + 6 * hour, scale.end]) {
        assert.equal(scale.tAt(scale.xAt(time)), time);
    }
    assert.equal(createTimeScale(slots, width).end, last + 7 * day);
});

test('the y axis uses round ticks with room for the largest observed value', () => {
    const scale = createValueScale(37_044);
    assert.deepEqual(scale.ticks, [0, 20_000, 40_000]);
    assert.ok(scale.max >= 37_044);
    assert.equal(scale.yAt(0), base);
    assert.equal(scale.yAt(scale.max), top);
});

test('slot dates shorten only when the measured text exceeds the available column width', () => {
    const maxWidth = (950 - start - right) / 9 - 5;
    assert.equal(formatSlotDate(first, undefined, { labelWidth: maxWidth, maxWidth }), 'Wed 17 Dec 09:00');
    assert.equal(formatSlotDate(first, undefined, { labelWidth: 96, maxWidth }), 'Wed 09:00');
    assert.equal(formatSlotDate(first + 2 * hour, first, { labelWidth: 28, maxWidth }), '11:00');
});

test('the before label shifts left only when it needs clearance from the first tick', () => {
    const before = { x: axis, width: 34 };
    assert.equal(beforeLabelX(before, { x: 97 }), axis);
    assert.equal(beforeLabelX(before, { x: 82 }), 46);
});

const overviewRules = [74, 168, 262, 356, 450, 545, 639, 733, 827];
const overviewPlotEnd = 922;

test('last-column labels share a right-aligned anchor left of the now line and slot divider', () => {
    const nowX = 893;
    const placement = graphLabelAnchor(nowX, 79, overviewPlotEnd, overviewRules);
    assert.deepEqual(placement, { x: 820, anchor: 'end' });
    assert.deepEqual(graphLabelAnchor(917, 28, overviewPlotEnd, [...overviewRules, nowX, 912], 'end'),
        { x: 886, anchor: 'end' });
});

test('middle-column labels stay right of the now line when there is room', () => {
    assert.deepEqual(graphLabelAnchor(451, 79, overviewPlotEnd, overviewRules), { x: 458, anchor: 'start' });
});

test('the open slot readout can use tighter clearance before a deadline column', () => {
    const rules = [74, 151, 228, 305, 382, 459, 536, 613, 690, 767, 844];
    assert.deepEqual(graphLabelAnchor(748, 65, 921, rules, 'end'), { x: 686, anchor: 'end' });
});

test('stacked graph annotations clear the slot header, series strokes and each other', () => {
    const labels = [
        { x: 758, y: 46, width: 64, height: 13 }, // Open now
        { x: 743, y: 43, width: 79, height: 13 }, // Capacity
        { x: 763, y: 75, width: 59, height: 17 }, // Left
        { x: 762, y: 126, width: 60, height: 13 }, // Taken
        { x: 767, y: 121, width: 55, height: 13 }, // Previous term
    ];
    const obstacles = [
        { x: 738, y: 28, width: 77, height: 14 }, // Slot date
        { x: 74, y: 53, width: 819, height: 3 }, // Capacity stroke
        { x: 450, y: 121, width: 443, height: 3 }, // Taken stroke
    ];
    const offsets = graphLabelOffsets(labels, obstacles, [], overviewPlotEnd);
    assert.ok(offsets.every(({ x }) => x === 0));
    const positions = labels.map((label, index) => ({ ...label, y: label.y + offsets[index].y }));
    for (const [index, label] of positions.entries()) {
        assert.ok(label.y >= top && label.y + label.height <= base);
        for (const later of [...positions.slice(index + 1), ...obstacles]) {
            assert.ok(label.y + label.height + 2 <= later.y || later.y + later.height + 2 <= label.y);
        }
    }
});

test('course labels clear the comparison stroke when a full-height divider blocks their anchor', () => {
    const labels = [
        { x: 1055, y: 169, width: 67, height: 14 }, // Capacity 20
        { x: 1072, y: 174, width: 50, height: 14 }, // Fall 2025
        { x: 1100, y: 178, width: 32, height: 14 }, // Time
    ];
    const comparison = { x: 1090, y: 160, width: 58, height: 3 };
    const strokes = [
        { x: 1110, y: top, width: 2, height: base - top, fullHeightRule: true },
        comparison,
    ];
    const offsets = graphLabelOffsets(labels, [], strokes, 1154);
    assert.ok(offsets.every(({ x }) => x === 0));
    const positioned = labels.map((box, index) => ({ ...box, y: box.y + offsets[index].y }));
    for (const [index, box] of positioned.entries()) {
        assert.ok(box.y >= top && box.y + box.height <= base);
        for (const other of [...positioned.slice(index + 1), comparison]) {
            assert.ok(box.y + box.height <= other.y || other.y + other.height <= box.y);
        }
    }
});

test('a label moves to the nearest free horizontal lane when series strokes block its anchor', () => {
    const label = { x: 100, y: 100, width: 20, height: 16 };
    const strokes = [
        { x: 110, y: top + 4, width: 3, height: base - top - 8 },
        { x: axis, y: 104, width: 102, height: 3 },
    ];
    assert.deepEqual(graphLabelOffsets([label], [], strokes, 200), [{ x: -12, y: 9 }]);
});

test('markers 7 px apart merge while those 9 px apart get their own lanes', () => {
    const markers = [
        { x: 67, label: 'New professor', colour: 'ink' },
        { x: 60, label: '−50 seats', colour: 'down' },
        { x: 76, label: '+10 seats', colour: 'up' },
        { x: 430, label: 'One section removed', colour: 'down' },
    ];
    const merged = mergeGraphMarkers(markers, 400);
    assert.deepEqual(merged.map(({ label, x, y, anchor }) => [label, x, y, anchor]), [
        ['2 changes', 60, 82, 'start'],
        ['+10 seats', 76, 100, 'start'],
        ['One section removed', 430, 118, 'end'],
    ]);
    assert.equal(mergeGraphMarkers([{ x: 60, label: 'one' }, { x: 68, label: 'two' }], 400).length, 2);
});

test('previous terms align by position for equal counts and by round and group for different counts', () => {
    const historical = [
        slot(first - 365 * day, 'P1', 'Y4+'),
        slot(first - 365 * day + 3 * hour, 'P1', 'Y2'),
        slot(first - 363 * day, 'P3', 'ALL'),
    ];
    assert.deepEqual(alignPreviousMilestones(slots, historical), [0, null, 1, 2]);
    assert.deepEqual(alignPreviousMilestones(slots, [...historical, slot(first, 'P4', 'Cap+')]),
        [0, 1, 2, 3]);
    const [begin, y2, all] = historical.map(slot => slot.t);
    const scale = createTimeScale(slots, width);
    const compare = buildPreviousSeries(slots, scale, {
        milestones: historical,
        taken: [[begin, 25], [begin + 5 * minute, 30], [y2, 90], [all, 140]],
        capacity: [[begin, 50], [y2, 100], [all, 200]],
    }, 200);
    assert.deepEqual(compare.segments, [
        [[74, 100], [94, 120], [174, 120]],
        [[274, 180], [374, 180], [374, 140], [474, 140]],
    ]);
    assert.equal(compare.takenAt(first + 5 * minute), 30);
    assert.equal(compare.takenAt(slots[1].t), null);
    assert.equal(compare.takenAt(slots[2].t), 90);
    assert.equal(rescalePrevious(50, 0, 200), null);
});

test('previous deadlines align by name and missing deadlines leave gaps', () => {
    const drop = first + 12 * day;
    const close = first + 14 * day;
    const milestones = [...slots, deadline(drop, 'Drop'), deadline(close, 'Close')];
    const priorSlots = slots.map(item => ({ ...item, t: item.t - 365 * day }));
    const waitlist = deadline(drop - 365 * day, 'Waitlist');
    const priorClose = deadline(close - 365 * day, 'Close');
    const historical = [...priorSlots, waitlist, priorClose];
    assert.deepEqual(alignPreviousMilestones(milestones, historical), [0, 1, 2, 3, null, 5]);
    const scale = createTimeScale(milestones, width + 200);
    const previous = buildPreviousSeries(milestones, scale, {
        milestones: historical,
        taken: [[priorSlots[0].t, 5], [waitlist.t, 10], [priorClose.t, 15]],
        capacity: [[priorSlots[0].t, 20]],
    }, 20);
    assert.equal(previous.takenAt(drop), null);
    assert.equal(previous.takenAt(close), 15);
    assert.equal(previous.segments.at(-1)[0][0], scale.columnX(5));
});

test('scrub text uses Astana times, slot context, and actual previous-term values', () => {
    const now = first + 4.5 * hour;
    const fixture = {
        t: slots[1].t + 4 * minute, now, termState: 'live', slots,
        taken: 17_206, capacity: 37_044, prevName: 'Fall 2025', prevTaken: 12_100,
    };
    assert.equal(formatGraphReadout(fixture),
        '11:04, P1 Y3 +4 min, 17,206 of 37,044 taken, Fall 2025 12,100');
    assert.equal(formatGraphReadout({ ...fixture, termState: 'ended' }),
        'Wed 17 Dec 11:04, P1 Y3 +4 min, 17,206 of 37,044 taken, Fall 2025 12,100');
    assert.equal(formatGraphReadout({ ...fixture, t: first - day, prevTaken: null }),
        'Tue 09:00, before P1, 17,206 of 37,044 taken');
    assert.match(formatGraphReadout({ ...fixture, t: first + day }), /P1 Y2 → P3 ALL/u);
    const close = first + 14 * day;
    assert.match(formatGraphReadout({ ...fixture, t: close, now: close }), /^09:00, P3 ALL \+17,280 min/u);
    assert.equal(valueAt([[1, 2], [5, 9]], 4), 2);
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
