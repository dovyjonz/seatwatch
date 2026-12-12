import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { courseRound, createPriorityLookup, registrationFor } from '../src/model/priority.mjs';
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
        { round: 'P1', group: 'Y4+', kind: 'slot', time: '09:00' },
        { round: 'P2', group: 'Y3+', kind: 'slot', time: '11:00' },
        { round: 'P3', group: 'ALL', kind: 'slot', time: '13:00' },
    ];
    const result = registrationFor(lookup, 'MATH', profile, slots, null);
    assert.equal(result.label, 'P2 Y3+');
    assert.equal(result.slot.time, '11:00');
    assert.equal(result.matchedText, '4 year UG SCAI Undeclared');
    const override = registrationFor(lookup, 'MATH', profile, slots, 'P1');
    assert.equal(override.label, 'P1 Y4+');
    assert.equal(override.slot.time, '09:00');
    assert.equal(override.overridden, true);
    assert.equal(registrationFor(lookup, 'MATH', profile, slots, 'notListed').slot, null);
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
