import assert from 'node:assert/strict';
import test from 'node:test';

import { comparePriorCourse, loadPriorTerm, priorYearTerm } from '../src/model/priorTerm.mjs';

const code = 'PHYS 162';
const timestamps = ['09:00', '10:00', '10:30'].map(time => `2025-12-22T${time}:00+05:00`);
const milestones = timestamps.slice(0, 2).map(time => ({ time, kind: 'slot' }));
milestones.push({ time: '2025-12-22T11:00:00+05:00', kind: 'slot' });

function term(semester, instructors, sections) {
    return {
        summary: {
            semester, milestones, asOf: timestamps.at(-1),
            courses: { [code]: { instructors } },
        },
        index: { courses: { [code]: { sections } } },
    };
}

const current = term('Spring 2027', [' Ada   Lovelace , TBA', 'Nora James'], [['1L', 'L', 0, 140]]);
const prior = term('Spring 2026', ['ADA LOVELACE, Bob Smith'], [
    ['1L', 'L', 80, 80], ['2L', 'L', 19, 30], ['3L', 'L', 10, 10],
]);

test('prior year comes from the viewed term and never falls back to an older publication', async () => {
    assert.equal(priorYearTerm('Spring 2027'), 'Spring 2026');
    assert.equal(priorYearTerm('Spring 2026'), 'Spring 2025');
    assert.equal(priorYearTerm('Fall 2026'), 'Fall 2025');
    assert.equal(priorYearTerm('Summer 2026'), 'Summer 2025');
    assert.equal(priorYearTerm('2026'), null);
    assert.equal(await loadPriorTerm('Spring 2026', {
        publishedSemesters: ['Spring 2024'],
        fetchImpl: () => assert.fail('The prior semester has no publication'),
    }), null);
    assert.equal(await loadPriorTerm('Spring 2025', {
        previousManifestUrl: undefined,
        fetchImpl: () => assert.fail('No published prior year: the page omits the URL'),
    }), null);
    assert.equal(comparePriorCourse(code, current, { ...prior, summary: { semester: 'Spring 2025' } }).seatsChanged, null);
});

test('list comparison uses index capacity and the known normalized professor set', () => {
    const compared = comparePriorCourse(code, current, prior);
    assert.equal(compared.term, 'Spring 2026');
    assert.deepEqual(compared.professors, ['ada lovelace', 'bob smith']);
    assert.equal(compared.newProfessor, true);
    assert.deepEqual(compared.newProfessors, ['nora james']);
    assert.equal(compared.seatsChanged, 20);
    assert.equal(compared.seatDirection, 'more');
    assert.equal(compared.sections[0].fullBy, null);

    const smaller = term('Spring 2027', ['ada lovelace', 'TBA'], [['1L', 'L', 0, 100]]);
    const fewer = comparePriorCourse(code, smaller, prior);
    assert.equal(fewer.seatsChanged, -20);
    assert.equal(fewer.seatDirection, 'fewer');
    assert.equal(fewer.newProfessor, false);
    assert.equal(comparePriorCourse(code, current, null).seatsChanged, null);
    assert.equal(comparePriorCourse(code, current, null).newProfessor, false);
    assert.equal(comparePriorCourse(code, current, term('Spring 2026', ['TBA'], [])).priorCapacity, null);
});

test('course detail distinguishes filled, observed but never full, and missing history', () => {
    const detail = {
        s: {
            '1L': { in: 'Ada Lovelace', h: [{ i: 0, e: 76, c: 80 }, { i: 1, e: 80, c: 80 }] },
            '2L': { in: 'Bob Smith, TBA', h: [{ i: 2, e: 19, c: 30 }] },
            '3L': { in: 'TBA', h: [] },
        },
        ev: [{ et: 'section_added', sc: '2L', timestampIdx: 2 }],
    };
    const compared = comparePriorCourse(code, current, prior, { detail, payload: { timestamps } });
    assert.deepEqual(compared.sections, [
        { code: '1L', type: 'L', enrolled: 80, capacity: 80, professors: ['ada lovelace'], fullBy: 0 },
        { code: '2L', type: 'L', enrolled: 19, capacity: 30, professors: ['bob smith'], fullBy: -1 },
        { code: '3L', type: 'L', enrolled: 10, capacity: 10, professors: [], fullBy: null },
    ]);
});
