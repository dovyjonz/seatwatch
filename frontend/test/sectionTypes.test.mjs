import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSections } from '../src/model/sectionTypes.mjs';

test('sections sort by type and then by section number', () => {
    const sections = ['1INT', '1LB', '1S', '2L', '1L'];
    assert.deepEqual(sections.sort((a, b) => compareSections(a, b)), ['1L', '2L', '1S', '1LB', '1INT']);
    assert.deepEqual(
        ['2INT', '2CLB', '1CHLB', '10L', '3B', '2L', '1PLB', '1R', '4LB', '1D']
            .sort((a, b) => compareSections(a, b)),
        ['2L', '10L', '1R', '1CHLB', '1PLB', '2CLB', '3B', '4LB', '1D', '2INT'],
    );
});
