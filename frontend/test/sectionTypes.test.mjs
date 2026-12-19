import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSections, limitingTypeLabel } from '../src/model/sectionTypes.mjs';

test('sections sort by type and then by section number', () => {
    const sections = ['1INT', '1LB', '1S', '2L', '1L'];
    assert.deepEqual(sections.sort((a, b) => compareSections(a, b)), ['1L', '2L', '1S', '1LB', '1INT']);
    assert.deepEqual(
        ['2INT', '2CLB', '1CHLB', '10L', '3B', '2L', '1PLB', '1R', '4LB', '1D']
            .sort((a, b) => compareSections(a, b)),
        ['2L', '10L', '1R', '1CHLB', '1PLB', '2CLB', '3B', '4LB', '1D', '2INT'],
    );
});

test('a section type is named only when it limits the course', () => {
    const summary = { sectionTypeNames: {} };
    const row = (type, left) => [`1${type}`, type, 100 - left, 100];
    assert.equal(limitingTypeLabel(summary, [row('L', 59)]), '');
    assert.equal(limitingTypeLabel(summary, [row('L', 30), row('R', 30)]), '');
    assert.equal(limitingTypeLabel(summary, [row('L', 340), row('T', 195)]), 'Tutorial');
    assert.equal(limitingTypeLabel(summary, [row('L', 5), row('R', 30)]), 'Lecture');
    assert.equal(limitingTypeLabel(summary, [row('L', 0), row('R', 0), row('B', 3)]), 'Lecture');
    assert.equal(limitingTypeLabel(summary, []), '');
});
