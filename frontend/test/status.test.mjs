import assert from 'node:assert/strict';
import test from 'node:test';

import { limitingTypeLabel, sectionTypeName, shortSectionType } from '../src/model/sectionTypes.mjs';
import { seatStatus } from '../src/model/status.mjs';

// availability.SECTION_TYPE_NAMES as the summary emits it.
const summary = {
    sectionTypeNames: {
        L: 'Lecture', S: 'Seminar', R: 'Recitation', D: 'Discussion', B: 'Lab', Lb: 'Lab',
        Int: 'Internship', P: 'Project', IS: 'Independent Study', T: 'Tutorial',
    },
};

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
    assert.equal(sectionTypeName(summary, 'Wsh'), 'Wsh');
    assert.equal(sectionTypeName(summary, 'Clin  Pract'), 'Clin Pract');
    assert.equal(sectionTypeName(summary, ''), 'Other');
    assert.equal(sectionTypeName(summary, null), 'Other');
    assert.equal(sectionTypeName(summary, 'toString'), 'toString');
});

test('the limiting type is named only when it is not the lecture', () => {
    assert.equal(limitingTypeLabel(summary, { limitingType: 'Lecture' }), '');
    assert.equal(limitingTypeLabel(summary, { limitingType: 'L' }), '');
    assert.equal(limitingTypeLabel(summary, { limitingType: 'Recitation' }), 'Recitation');
    assert.equal(limitingTypeLabel(summary, { limitingType: 'B' }), 'Lab');
    assert.equal(limitingTypeLabel(summary, { limitingType: null }), '');
});

test('short section type labels follow the design for registrar codes and canonical names', () => {
    const expected = {
        L: 'Lec', S: 'Sem', B: 'Lab', R: 'Rec', T: 'Tut', Int: 'Int',
        P: 'Prac', IS: 'Ind', ClinPract: 'Clin', Wsh: 'Wsh', CP: 'CP',
    };
    for (const [code, label] of Object.entries(expected)) {
        assert.equal(shortSectionType(summary, code), label, code);
        assert.equal(shortSectionType(summary, code.toUpperCase()), label, code);
        if (Object.hasOwn(summary.sectionTypeNames, code)) {
            assert.equal(shortSectionType(summary, summary.sectionTypeNames[code]), label, code);
        }
    }
    assert.equal(shortSectionType(summary, ' Lb '), 'Lab');
    assert.equal(shortSectionType(summary, 'D'), 'D');
    assert.equal(shortSectionType(summary, 'OtherType'), 'OtherType');
});
