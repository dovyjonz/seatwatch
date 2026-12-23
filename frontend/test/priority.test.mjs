import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { courseRound, createPriorityLookup, priorityChanges, priorityGrid, priorityMoves, profileInTerm, registrationFor, registrationOrder } from '../src/model/priority.mjs';
import { readOverrides, readProfile, saveOverride, saveProfile } from '../src/model/profile.mjs';

const vectors = JSON.parse(readFileSync(new URL('../../tests/fixtures/priorities/round_cases.json', import.meta.url), 'utf8'));

for (const [index, { input, expected }] of vectors.roundCases.entries()) {
    test(`shared priority round ${index + 1}`, () => {
        const { courses, profile, courseCode, allRounds } = input;
        const lookup = createPriorityLookup(courses, vectors.aliases);
        assert.deepEqual(courseRound(lookup, courseCode, profile, allRounds), expected);
    });
}

test('registration uses the actual semester group and override opening time', () => {
    const profile = { year: 5, school: 'SCAI', major: null, undeclared: true };
    const lookup = createPriorityLookup({ MATH: {
        permission: false,
        tiers: [[], [{ school: 'SCAI', major: null, year: 4, undeclared: true }], [], []],
        rawTiers: ['', '4 year UG SCAI Undeclared', '', ''],
    } });
    const slots = [
        { round: 'P1', group: 'Y4+', kind: 'slot', time: '2026-05-12T09:00:00' },
        { round: 'P2', group: 'Y3+', kind: 'slot', time: '2026-05-13T11:00:00' },
        { round: 'P3', group: 'ALL', kind: 'slot', time: '2026-05-14T13:00:00' },
    ];
    const now = Date.parse('2026-05-12T08:00:00+05:00');
    const result = registrationFor(lookup, 'MATH', profile, { slots, now }, null);
    assert.equal(result.label, 'P2 Y3+');
    assert.equal(result.slot.time, '2026-05-13T11:00:00');
    assert.equal(result.matchedText, '4 year UG SCAI Undeclared');
    const override = registrationFor(lookup, 'MATH', profile, { slots, now }, 'P1');
    assert.equal(override.label, 'P1 Y4+');
    assert.equal(override.slot.time, '2026-05-12T09:00:00');
    assert.equal(override.overridden, true);
    assert.equal(registrationFor(lookup, 'MATH', profile, { slots, now }, 'notListed').slot, null);
    const later = registrationFor(lookup, 'MATH', profile, {
        slots, now: Date.parse('2026-05-13T10:30:00+05:00'),
    }, 'P1');
    assert.equal(later.label, 'P2 Y3+', 'P1 has closed, so the next round counts');
    assert.equal(later.round, 1, 'the round in the list stays');
});

test('profile and per-term overrides round-trip with reset and clear', () => {
    const saved = new Map();
    const storage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) };
    const first = { year: 3, school: 'SCAI', major: 'Computer Science', undeclared: false };
    const second = { year: 5, school: 'SSH', major: null, undeclared: true };
    assert.equal(readProfile({ storage }), null);
    assert.equal(saveProfile(first, { storage }), true);
    assert.deepEqual(readProfile({ storage }), first);
    saveProfile(second, { storage });
    assert.deepEqual(readProfile({ storage }), second);
    saveProfile(null, { storage });
    assert.equal(readProfile({ storage }), null);

    const slug = 'spring-2027';
    saveOverride(slug, 'MATH 161', 'P1', { storage });
    saveOverride(slug, 'CSCI 151', 'permission', { storage });
    saveOverride('fall-2026', 'MATH 161', 'notListed', { storage });
    assert.deepEqual(readOverrides(slug, { storage }), { 'MATH 161': 'P1', 'CSCI 151': 'permission' });
    assert.deepEqual(readOverrides('fall-2026', { storage }), { 'MATH 161': 'notListed' });
    saveOverride(slug, 'MATH 161', null, { storage });
    assert.deepEqual(readOverrides(slug, { storage }), { 'CSCI 151': 'permission' });
});

test('an incomplete profile from the bot gives no round instead of not listed', () => {
    const lookup = createPriorityLookup({ MATH: {
        permission: false,
        tiers: [[{ school: 'SCAI', major: 'Mathematics', year: 2, undeclared: false }], [], [], []],
        rawTiers: ['2 year UG SCAI Mathematics', '', '', ''],
    } });
    for (const profile of [
        { year: 2, school: null, major: null, undeclared: false },
        { year: 2, school: 'SCAI', major: null, undeclared: false },
    ]) assert.equal(lookup('MATH', profile).status, null);
    assert.equal(lookup('MATH', { year: 2, school: 'SCAI', major: 'Physics', undeclared: false }).status, 'notListed');
});

test('priority grid groups cohorts by their rounds in each year and marks the reader', () => {
    const rule = (school, major, year, undeclared = false) => ({ school, major, year, undeclared });
    const course = {
        permission: false,
        tiers: [
            [rule('SSH', 'Anthropology', null), rule('SSH', null, null, true), rule('SSH', null, 5)],
            [rule('SSH', null, 1), rule('SSH', null, 2), rule('GSB', 'Economics', 1), rule('GSB', null, 1)],
            [rule('GSB', null, null), rule('SSH', null, null), rule('SCAI', null, null)],
            [],
        ],
        rawTiers: ['…', '…', 'GSB, SCAI, SSH', ''],
    };
    const grid = priorityGrid(course, {}, { school: 'SSH', major: 'Sociology', year: 2 });
    assert.deepEqual(grid.years, [5, 4, 3, 2, 1]);
    assert.deepEqual(grid.rows.map(row => [row.label, row.rounds]), [
        ['Anthropology, Undeclared SSH', [1, 1, 1, 1, 1]],
        ['Other SSH', [1, 3, 3, 2, 2]],
        // GSB Economics has the same rounds as GSB, so it is folded into the school row.
        ['GSB', [3, 3, 3, 3, 2]],
        ['SCAI', [3, 3, 3, 3, 3]],
    ]);
    assert.equal(grid.rows[grid.yours].label, 'Other SSH');
    assert.equal(priorityGrid(course, {}, { school: 'SoM', major: 'Nursing', year: 1 }).yours, null);
    assert.equal(priorityGrid({ tiers: [[], [], [], []], rawTiers: ['', '', '', ''] }, {}), null);
});

test('priority grid resolves legacy reader schools and a bare major’s school', () => {
    const rule = (school, major, year = null) => ({ school, major, year, undeclared: false });
    const course = { tiers: [
        [rule(null, 'Chemistry'), rule('SCAI', 'Computer Science', 3), rule('SOE', 'Geology')],
        [rule('SSH', null)],
    ] };
    const aliases = { schools: { SEDS: { 'Computer Science': 'SCAI' }, SMG: { Geology: 'SOE' } } };
    const programs = { SSH: ['Chemistry', 'Anthropology'] };
    const grid = priorityGrid(course, aliases, { school: 'SEDS', major: 'Computer Science', year: 2 }, programs);
    assert.deepEqual(grid.rows[grid.yours].rounds, [null, null, 1, null, null]);
    assert.ok(grid.rows.some(row => row.label === 'Other SSH'));
    const chemistry = priorityGrid(course, aliases, { school: 'SSH', major: 'Chemistry', year: 3 }, programs);
    assert.ok(chemistry.rows[chemistry.yours].label.includes('Chemistry'));
    const geology = priorityGrid(course, aliases, { school: 'SMG', major: 'Geology', year: 3 }, programs);
    assert.ok(geology.rows[geology.yours].label.includes('Geology'));
});

test('priority grid gives Year 5 its own tier when the registrar lists it (explicit Y5 wins)', () => {
    const cee = year => ({ school: 'SOE', major: 'Civil and Environmental Engineering', year, undeclared: false });
    const grid = priorityGrid({ tiers: [[cee(3)], [cee(4)], [cee(5)], []] }, {},
        { school: 'SOE', major: 'Civil and Environmental Engineering', year: 5 });
    assert.deepEqual(grid.rows[grid.yours].rounds, [3, 2, 1, null, null]);
});

test('priority changes look each student up under the school they had that term', () => {
    const rule = (school, major = null) => ({ school, major, year: null, undeclared: false });
    const aliases = { schools: { SEDS: { 'Computer Science': 'SCAI' } } };
    const previous = {
        aliases, programs: { SCAI: ['Computer Science', 'Undeclared'], SEDS: ['Undeclared'], SSH: ['Economics', 'Physics', 'Undeclared'] },
        course: { tiers: [[rule('SEDS'), rule('SSH', 'Physics')], [], [rule('SSH')], []] },
    };
    const current = {
        aliases, programs: { GSB: ['Economics', 'Undeclared'], SCAI: ['Computer Science'], SSH: ['Physics', 'Undeclared'] },
        course: { tiers: [[rule('GSB', 'Economics'), rule('SSH', 'Physics')], [rule('SCAI'), rule('GSB'), rule('SSH')], [], []] },
    };
    const economist = { school: 'GSB', major: 'Economics', year: 2, undeclared: false };
    assert.equal(profileInTerm(economist, previous).school, 'SSH');
    const changes = priorityChanges(current, previous, economist);
    const row = label => changes.rows.find(item => item.label === label);
    // Economics moved from SSH to GSB: P3 as an SSH major then, not "no slot".
    assert.deepEqual([row('Economics').oldRounds[0], row('Economics').rounds[0]], [3, 1]);
    assert.deepEqual([row('Computer Science').oldRounds[0], row('Computer Science').rounds[0]], [1, 2]);
    assert.deepEqual([row('Physics').oldRounds[0], row('Physics').rounds[0]], [1, 1]);
    assert.equal(changes.rows[changes.yours], row('Economics'));
    assert.ok(!changes.rows.some(item => /SEDS/.test(item.label)));
    assert.equal(changes.changed, true);
    assert.equal(priorityChanges(current, current).changed, false);
});

test('registration order lists each round’s students, oldest years first', () => {
    const rule = (school, major, year) => ({ school, major, year, undeclared: false });
    const programs = { SCAI: ['Computer Science'], SSH: ['Physics', 'Sociology'] };
    const reader = { school: 'SCAI', major: 'Computer Science', year: 3, undeclared: false };
    const order = tiers => {
        const { rounds, complete } = registrationOrder(priorityGrid({ tiers }, {}, reader, programs), programs, reader);
        return { complete, lines: rounds.flatMap(({ label, lines }) => lines.map(({ years, who, yours }) =>
            [label, years, who, ...yours ? ['You'] : []])) };
    };
    const both = year => [rule('SCAI', null, year), rule('SSH', null, year)];
    assert.deepEqual(order([both(4), [rule('SSH', null, 3), ...both(1)], [rule('SCAI', null, 3), ...both(2)], []]), {
        complete: true, lines: [
            ['P1', 'Y4+', 'Everyone'],
            ['P2', 'Y3', 'SSH'], ['P2', 'Y1', 'Everyone'],
            ['P3', 'Y3', 'SCAI', 'You'], ['P3', 'Y2', 'Everyone'],
        ],
    });
    assert.deepEqual(order([[rule('SSH', 'Physics', null)], [rule('SSH', null, 3), rule('SSH', null, 2)], [], []]), {
        complete: false, lines: [['P1', 'All years', 'Physics'], ['P2', 'Y2–Y3', 'Other SSH']],
    });
});

test('priority moves say who registers earlier, later, for the first time or no longer', () => {
    const rule = (school, major = null, year = null) => ({ school, major, year, undeclared: false });
    const programs = { SCAI: ['Computer Science', 'Mathematics'], SOM: ['Nursing'],
        SSH: ['Economics', 'History', 'Physics', 'Sociology'] };
    const term = tiers => ({ programs, course: { tiers } });
    const reader = { school: 'SCAI', major: 'Mathematics', year: 5, undeclared: false };
    const changes = priorityChanges(
        term([[rule('SSH', 'Economics'), rule('SSH', 'History'), rule('SSH', 'Physics')], [rule('SSH')], [rule('SCAI', null, 4)], []]),
        term([[rule('SCAI')], [rule('SSH')], [rule('SOM')], []]), reader);
    assert.deepEqual(priorityMoves(changes, reader).map(({ label, lines }) =>
        [label, ...lines.map(({ years, who, yours }) => [years, who, yours])]), [
        ['Earlier', ['All years', 'SSH (except Sociology)', false]],
        ['Later', ['Y4+', 'SCAI', true]],
        ['Removed', ['Y4+', 'Nursing', false], ['Y1–Y3', 'SCAI, Nursing', false]],
    ]);
});

test('priority changes keep majors the current list names without a school', () => {
    const rule = (school, major) => ({ school, major, year: null, undeclared: false });
    const previous = { programs: { SSH: ['Chemistry', 'Physics'] }, course: { tiers: [[], [rule('SSH', null)]] } };
    const current = { programs: { SSH: ['Physics'] },
        course: { tiers: [[rule(null, 'Chemistry'), rule(null, 'History')], [rule('SSH', null)]] } };
    assert.deepEqual(priorityChanges(current, previous).rows.map(row => [row.label, row.oldRounds[0], row.rounds[0]]),
        [['Chemistry', 2, 1], ['History', null, 1], ['Physics', 2, 2]]);
});

test('undeclared students are looked up under their school’s former name', () => {
    const rule = school => ({ school, major: null, year: null, undeclared: false });
    const aliases = { schools: { SEDS: { 'Computer Science': 'SCAI', 'Civil Engineering': 'SOE' }, SMG: { Geology: 'SOE' } } };
    const scai = { school: 'SCAI', major: null, year: 1, undeclared: true };
    const soe = { ...scai, school: 'SOE' };
    const term = tiers => ({ aliases, course: { tiers } });
    assert.equal(profileInTerm(scai, term([[rule('SEDS')]])).school, 'SEDS');
    assert.equal(profileInTerm(scai, term([[rule('SEDS')], [rule('SCAI')]])).school, 'SCAI');
    assert.equal(profileInTerm(soe, term([[rule('SEDS'), rule('SMG')]])).school, 'SEDS');
    // A rule for one major says nothing about undeclared students.
    assert.equal(profileInTerm(scai, term([[{ ...rule('SCAI'), major: 'Computer Science' }], [rule('SEDS')]])).school, 'SEDS');
    // Two former schools with different slots give no single answer.
    assert.equal(profileInTerm(soe, term([[rule('SEDS')], [rule('SMG')]])), null);

    const programs = { SOE: ['Undeclared'], SCAI: ['Computer Science', 'Undeclared'] };
    const changes = priorityChanges({ aliases, programs, course: { tiers: [[], [rule('SCAI'), rule('SOE')]] } },
        { ...term([[rule('SEDS')], [rule('SMG')]]), programs }, soe);
    assert.deepEqual(changes.rows.map(row => [row.label, row.oldRounds[0], row.rounds[0]]), [['SCAI', 1, 2]]);
});
