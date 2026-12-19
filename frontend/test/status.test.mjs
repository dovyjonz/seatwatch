import assert from 'node:assert/strict';
import test from 'node:test';

import { limitingTypeLabel, sectionTypeName, sectionGroupName, compareSections } from '../src/model/sectionTypes.mjs';
import { isFull, noSeatsDetail, seatFill, seatStatus } from '../src/model/status.mjs';

// availability.SECTION_TYPE_NAMES as the summary emits it.
const summary = {
    sectionTypeNames: {
        L: 'Lecture', S: 'Seminar', R: 'Recitation', D: 'Discussion', B: 'Lab', Lb: 'Lab',
        Int: 'Internship', P: 'Project', IS: 'Independent study', T: 'Tutorial',
    },
};

test('capacity 0 means no seats, never full or open', () => {
    assert.deepEqual(seatStatus(0, 0), { text: 'No seats', className: 'none' });
    assert.equal(seatStatus(0, 0, true).text, 'Gone');
    assert.equal(isFull(0, 0), false);
    assert.equal(isFull(3, 0), false);
    assert.equal(isFull(30, 30), true);
    assert.equal(seatFill(3, 0), 0);
    assert.equal(noSeatsDetail([], 0), 'Professor not assigned');
    assert.equal(noSeatsDetail(['Aliya Nurova'], 0), 'Aliya Nurova');
    assert.equal(noSeatsDetail([], 4), 'Professor not assigned, 4 enrolled');
});

test('status tags follow the shared seat rule', () => {
    const text = (left, capacity, removed) => seatStatus(left, capacity, removed).text;
    assert.equal(text(0, 30), 'Full');
    assert.equal(text(-2, 30), 'Full');
    // max(5, ceil(10% of capacity))
    assert.equal(text(5, 30), 'Few left');
    assert.equal(text(6, 30), 'Open');
    assert.equal(text(12, 120), 'Few left');
    assert.equal(text(13, 120), 'Open');
    assert.equal(text(11, 101), 'Few left');
    assert.equal(text(12, 101), 'Open');
    assert.equal(text(40, 50, true), 'Gone');
    assert.deepEqual(seatStatus(0, 30), { text: 'Full', className: 'full' });
    assert.deepEqual(seatStatus(3, 30), { text: 'Few left', className: 'fast' });
    assert.deepEqual(seatStatus(20, 30), { text: 'Open', className: '' });
    assert.deepEqual(seatStatus(20, 30, true), { text: 'Gone', className: 'gone' });
});

test('section type names come from the summary, as normalize_section_type does', () => {
    assert.equal(sectionTypeName(summary, 'L'), 'Lecture');
    assert.equal(sectionTypeName(summary, ' Lb '), 'Lab');
    assert.equal(sectionTypeName(summary, 'Lecture'), 'Lecture');
    assert.equal(sectionTypeName(summary, 'Wsh'), 'Workshop');
    assert.equal(sectionTypeName(summary, 'Clin  Pract'), 'Clin Pract');
    assert.equal(sectionTypeName(summary, ''), 'Other');
    assert.equal(sectionTypeName(summary, null), 'Other');
    assert.equal(sectionTypeName(summary, 'toString'), 'toString');
});

test('the limiting type is named from registrar codes, and a limiting lecture is named too', () => {
    assert.equal(limitingTypeLabel(summary, [['1L', 'L', 10, 40], ['1R', 'R', 10, 20]]), 'Recitation');
    assert.equal(limitingTypeLabel(summary, [['1L', 'L', 38, 40], ['1B', 'B', 10, 20]]), 'Lecture');
    // A type listed without seats doesn't limit the course.
    assert.equal(limitingTypeLabel(summary, [['1L', 'L', 10, 40], ['1S', 'S', 0, 0]]), '');
    assert.equal(limitingTypeLabel(summary, [['1L', 'L', 10, 40], ['1B', 'B', 10, 20], ['2B', 'B', 0, 20]]), '');
});

test('registrar lab subtypes retain separate, readable groups in natural order', () => {
    assert.equal(sectionGroupName(sectionTypeName(summary, 'CLB')), 'Computer labs');
    assert.equal(sectionGroupName(sectionTypeName(summary, 'ChLb')), 'Chemistry labs');
    assert.equal(sectionGroupName(sectionTypeName(summary, 'PLb')), 'Labs');
    assert.deepEqual(['10CLB', '1R', '2CLB', '3L'].sort((a, b) => compareSections(a, b)),
        ['3L', '1R', '2CLB', '10CLB']);
});
