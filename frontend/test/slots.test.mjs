import assert from 'node:assert/strict';
import test from 'node:test';

import {
    fullByLabel, getDayWindow, getSlotState, getYourSlot, phoneSlotWindow, readYear, saveYear,
    slotGainHeader, toInstant, yearInGroup,
} from '../src/model/slots.mjs';

// v2 summary shapes (spec §5.1). Python writes Astana wall-clock times without an offset.
const slot = (time, round, group) => ({ time, label: group, color: '#000', kind: 'slot', round, group });
const deadline = (time, label) => ({ time, label, color: '#000', kind: 'deadline', round: null, group: null });
const at = text => Date.parse(`${text}+05:00`);

const spring2027 = {
    semester: 'Spring 2027',
    asOf: '2026-12-22T13:30:00',
    openSlotIndex: 2,
    termEnd: '2027-01-23T17:30:00',
    dayWindow: { start: '2026-12-22T08:00:00', end: '2026-12-22T13:30:00' },
    milestones: [
        slot('2026-12-22T09:00:00', 'P1', 'Y4+'),
        slot('2026-12-22T11:00:00', 'P1', 'Y3'),
        slot('2026-12-22T13:00:00', 'P1', 'Y2'),
        slot('2026-12-22T15:00:00', 'P1', 'Y1'),
        slot('2026-12-23T09:00:00', 'P2', 'Y4+'),
        slot('2026-12-23T11:00:00', 'P2', 'Y3'),
        slot('2026-12-23T13:00:00', 'P2', 'Y2'),
        slot('2026-12-23T15:00:00', 'P2', 'Y1'),
        slot('2026-12-24T09:00:00', 'P3', 'ALL'),
        deadline('2027-01-20T12:00:00', 'Drop'),
        deadline('2027-01-22T17:30:00', 'Close'),
    ],
};

const summer2026 = {
    semester: 'Summer 2026',
    asOf: '2026-05-13T10:20:00',
    openSlotIndex: 4,
    termEnd: '2026-06-06T17:30:00',
    dayWindow: { start: '2026-05-13T09:00:00', end: '2026-05-13T10:20:00' },
    milestones: [
        slot('2026-05-12T10:00:00', 'P1', 'Y4+'),
        slot('2026-05-12T11:00:00', 'P1', 'Y3'),
        slot('2026-05-12T12:00:00', 'P1', 'Y2'),
        slot('2026-05-12T13:00:00', 'P1', 'Y1'),
        slot('2026-05-13T10:00:00', 'P2', 'Y3+'),
        slot('2026-05-13T11:00:00', 'P2', 'Y1+'),
        slot('2026-05-14T10:00:00', 'P3', 'ALL'),
        slot('2026-05-18T15:00:00', 'P4', 'Cap+'),
        deadline('2026-06-03T12:00:00', 'Drop'),
        deadline('2026-06-05T17:30:00', 'Close'),
    ],
};

function memoryStorage(initial = {}) {
    const data = new Map(Object.entries(initial));
    return {
        getItem: key => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, value),
    };
}

test('offsetless summary times are Astana wall-clock times', () => {
    assert.equal(toInstant('2026-12-22T09:00:00'), Date.parse('2026-12-22T04:00:00Z'));
    assert.equal(toInstant('2026-12-22T09:00:00+05:00'), Date.parse('2026-12-22T04:00:00Z'));
    assert.equal(toInstant('2026-12-22T04:00:00Z'), Date.parse('2026-12-22T04:00:00Z'));
});

test('term state follows the browser clock, the term end and the latest semester', () => {
    const state = now => getSlotState(spring2027, { isLatest: true, now: at(now) }).termState;
    assert.equal(state('2026-12-22T08:59:59'), 'before');
    assert.equal(state('2026-12-22T09:00:00'), 'live');
    assert.equal(state('2027-01-23T17:29:00'), 'live');
    assert.equal(state('2027-01-23T17:30:00'), 'ended');
    assert.equal(getSlotState(spring2027, { isLatest: false, now: at('2026-12-22T13:30:00') }).termState, 'ended');
});

test('the browser open slot moves on while the build keeps its own', () => {
    const live = getSlotState(spring2027, { isLatest: true, now: at('2026-12-22T13:45:00') });
    assert.equal(live.browserOpenSlotIndex, 2);
    assert.equal(live.buildOpenSlotIndex, 2);
    assert.equal(live.stale, false);

    const moved = getSlotState(spring2027, { isLatest: true, now: at('2026-12-22T15:05:00') });
    assert.equal(moved.browserOpenSlotIndex, 3);
    assert.equal(moved.buildOpenSlotIndex, 2);
    assert.equal(moved.stale, true);

    // Same slot, but the data are more than 3 h old.
    const old = getSlotState({ ...spring2027, openSlotIndex: 3, asOf: '2026-12-22T15:00:00' },
        { isLatest: true, now: at('2026-12-22T18:01:00') });
    assert.equal(old.stale, true);

    const before = getSlotState(spring2027, { isLatest: true, now: at('2026-12-21T12:00:00') });
    assert.equal(before.browserOpenSlotIndex, null);
    assert.equal(before.stale, false);
});

test('slot gain header names the build open slot, hides before and becomes Full by', () => {
    const header = (summary, now, isLatest = true) => slotGainHeader(getSlotState(summary, { isLatest, now: at(now) }));
    assert.deepEqual(header(spring2027, '2026-12-22T13:30:00'), { label: 'Y2 slot', sortLabel: 'Since 13:00' });
    // The browser has moved to Y1, the data still describe the Y2 slot.
    assert.deepEqual(header(spring2027, '2026-12-22T15:10:00'), { label: 'Y2 slot', sortLabel: 'Since 13:00' });
    assert.deepEqual(header({ ...spring2027, openSlotIndex: 8 }, '2026-12-24T09:30:00'),
        { label: 'P3 slot', sortLabel: 'Since 09:00' });
    assert.deepEqual(header(summer2026, '2026-05-13T10:20:00'), { label: 'Y3+ slot', sortLabel: 'Since 10:00' });
    assert.deepEqual(header({ ...summer2026, openSlotIndex: 7 }, '2026-05-18T15:30:00'),
        { label: 'Cap+ slot', sortLabel: 'Since 15:00' });
    assert.equal(header({ ...spring2027, openSlotIndex: null }, '2026-12-22T08:00:00'), null);
    assert.deepEqual(header(spring2027, '2026-12-22T13:30:00', false), { label: 'Full by', sortLabel: 'Full by' });
});

test('Full by names the slot, rust for the first three, never otherwise', () => {
    const { slots } = getSlotState(spring2027, { now: at('2027-02-01T00:00:00') });
    assert.deepEqual(fullByLabel(slots, 0), { text: 'P1 Y4+', className: 'fl' });
    assert.deepEqual(fullByLabel(slots, 2), { text: 'P1 Y2', className: 'fl' });
    assert.deepEqual(fullByLabel(slots, 3), { text: 'P1 Y1', className: 'mute' });
    assert.deepEqual(fullByLabel(slots, 8), { text: 'P3 ALL', className: 'mute' });
    assert.deepEqual(fullByLabel(slots, -1), { text: 'never', className: 'mute' });
});

test('day window says today, or names the day on a quiet P3 day', () => {
    const today = getDayWindow(spring2027, at('2026-12-22T14:00:00'));
    assert.equal(today.label, '08:00');
    assert.equal(today.heading, 'Section changes today');
    assert.equal(today.today, true);

    // Spring 2027 in P3: the last change was on Wednesday, the browser reads it on Friday.
    const quiet = {
        ...spring2027,
        asOf: '2027-01-13T16:42:00',
        openSlotIndex: 8,
        dayWindow: { start: '2027-01-13T08:00:00', end: '2027-01-13T16:42:00' },
    };
    const window = getDayWindow(quiet, at('2027-01-15T10:00:00'));
    assert.equal(window.today, false);
    assert.equal(window.label, '08:00');
    assert.equal(window.heading, 'Section changes, Wed 13 Jan');
    assert.equal(window.start, Date.parse('2027-01-13T03:00:00Z'));
    assert.equal(window.end, Date.parse('2027-01-13T11:42:00Z'));

    // Summer 2026 P2 day: the window opens an hour before the first slot.
    assert.equal(getDayWindow(summer2026, at('2026-05-13T10:30:00')).label, '09:00');
});

test('groups contain years as settings.toml labels them', () => {
    const contains = group => ['Y1', 'Y2', 'Y3', 'Y4+'].filter(year => yearInGroup(year, group));
    assert.deepEqual(contains('Y4+'), ['Y4+']);
    assert.deepEqual(contains('Y3'), ['Y3']);
    assert.deepEqual(contains('Y3+'), ['Y3', 'Y4+']);
    assert.deepEqual(contains('Y1+'), ['Y1', 'Y2', 'Y3', 'Y4+']);
    assert.deepEqual(contains('ALL'), ['Y1', 'Y2', 'Y3', 'Y4+']);
    assert.deepEqual(contains('Cap+'), ['Y1', 'Y2', 'Y3', 'Y4+']);
    assert.deepEqual(contains('_Cap+'), ['Y1', 'Y2', 'Y3', 'Y4+']);
    assert.equal(yearInGroup(null, 'ALL'), false);
});

function yourSlots(summary, now, isLatest = true) {
    const state = getSlotState(summary, { isLatest, now: at(now) });
    return Object.fromEntries(['Y1', 'Y2', 'Y3', 'Y4+'].map(year => {
        const mine = getYourSlot(state, year);
        return [year, mine && `${mine.slot.round} ${mine.slot.group}: ${mine.text}`];
    }));
}

test('Your slot for each year in Spring 2027', () => {
    assert.deepEqual(yourSlots(spring2027, '2026-12-22T13:30:00'), {
        Y1: 'P1 Y1: in 1 h 30',
        Y2: 'P1 Y2: open now',
        Y3: 'P2 Y3: in 21 h 30',
        'Y4+': 'P2 Y4+: in 19 h 30',
    });
    assert.deepEqual(yourSlots(spring2027, '2026-12-22T08:35:00'), {
        Y1: 'P1 Y1: in 6 h 25',
        Y2: 'P1 Y2: in 4 h 25',
        Y3: 'P1 Y3: in 2 h 25',
        'Y4+': 'P1 Y4+: in 25 min',
    });
    // P3 is everyone's slot, so it is open for every year.
    assert.deepEqual(yourSlots(spring2027, '2026-12-28T12:00:00'), {
        Y1: 'P3 ALL: open now', Y2: 'P3 ALL: open now', Y3: 'P3 ALL: open now', 'Y4+': 'P3 ALL: open now',
    });
    assert.deepEqual(yourSlots(spring2027, '2026-12-28T12:00:00', false), {
        Y1: 'P3 ALL: opened Thu 09:00',
        Y2: 'P3 ALL: opened Thu 09:00',
        Y3: 'P3 ALL: opened Thu 09:00',
        'Y4+': 'P3 ALL: opened Thu 09:00',
    });
});

test('Your slot for each year in Summer 2026', () => {
    // P2 Y3+ (10:00) is open: Y3 and Y4+ are in it, Y1 and Y2 wait for Y1+ at 11:00.
    assert.deepEqual(yourSlots(summer2026, '2026-05-13T10:20:00'), {
        Y1: 'P2 Y1+: in 40 min',
        Y2: 'P2 Y1+: in 40 min',
        Y3: 'P2 Y3+: open now',
        'Y4+': 'P2 Y3+: open now',
    });
    // Late in P1 Y1 (13:00): Y1 is open; Y2's next slot is tomorrow's Y1+.
    assert.deepEqual(yourSlots(summer2026, '2026-05-12T13:10:00'), {
        Y1: 'P1 Y1: open now',
        Y2: 'P2 Y1+: in 21 h 50',
        Y3: 'P2 Y3+: in 20 h 50',
        'Y4+': 'P2 Y3+: in 20 h 50',
    });
    // After round 4 (_Cap+) every year's last slot is Cap+.
    assert.deepEqual(yourSlots(summer2026, '2026-06-10T09:00:00', true).Y2, 'P4 Cap+: opened Mon 15:00');
});

test('Your slot is null without a year, and the year persists in seatwatch.year', () => {
    const state = getSlotState(spring2027, { now: at('2026-12-22T13:30:00') });
    assert.equal(getYourSlot(state, null), null);
    assert.equal(getYourSlot(state, 'Y5'), null);

    const storage = memoryStorage();
    assert.equal(readYear({ storage }), null);
    assert.equal(saveYear('Y5', { storage }), false);
    assert.equal(saveYear('Y4+', { storage }), true);
    assert.equal(storage.getItem('seatwatch.year'), 'Y4+');
    assert.equal(readYear({ storage }), 'Y4+');
    assert.equal(readYear({ storage: memoryStorage({ 'seatwatch.year': 'junk' }) }), null);
});

test('phone shows a 4-slot window in before, live and ended', () => {
    const window = (summary, now, isLatest = true) => {
        const state = getSlotState(summary, { isLatest, now: at(now) });
        const { start, end } = phoneSlotWindow(state);
        return state.slots.slice(start, end).map(item => `${item.round} ${item.group}`);
    };
    assert.deepEqual(window(spring2027, '2026-12-21T12:00:00'), ['P1 Y4+', 'P1 Y3', 'P1 Y2', 'P1 Y1']);
    // Clamped at the start: the first slot is open, nothing is done yet.
    assert.deepEqual(window(spring2027, '2026-12-22T09:10:00'), ['P1 Y4+', 'P1 Y3', 'P1 Y2', 'P1 Y1']);
    // Last done, open, next and the one after.
    assert.deepEqual(window(spring2027, '2026-12-22T13:30:00'), ['P1 Y3', 'P1 Y2', 'P1 Y1', 'P2 Y4+']);
    // Clamped at the end in P3.
    assert.deepEqual(window(spring2027, '2026-12-28T12:00:00'), ['P2 Y3', 'P2 Y2', 'P2 Y1', 'P3 ALL']);
    assert.deepEqual(window(spring2027, '2027-02-01T12:00:00'), ['P2 Y3', 'P2 Y2', 'P2 Y1', 'P3 ALL']);
    assert.deepEqual(window(summer2026, '2026-05-13T10:20:00'), ['P1 Y1', 'P2 Y3+', 'P2 Y1+', 'P3 ALL']);
    assert.deepEqual(window(summer2026, '2026-05-13T10:20:00', false), ['P2 Y3+', 'P2 Y1+', 'P3 ALL', 'P4 Cap+']);
});
