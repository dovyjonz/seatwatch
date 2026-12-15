import assert from 'node:assert/strict';
import test from 'node:test';

import { courseTagLabels, filterHandbookCourses, handbookOptions, handbookScope, selectedHandbookTags } from '../src/model/handbookTags.mjs';

const handbook = {
    tags: [
        { id: 'Hum elective', label: 'Humanities elective', group: 'elective' },
        { id: 'Tech elective', label: 'Technical elective', group: 'elective' },
        { id: 'Major req', label: 'Major requirements', group: 'major' },
        { id: 'ASC 200', label: 'ASC 200', group: 'core' },
        { id: 'Research elective', label: 'Research elective', group: 'elective' },
        { id: 'SocSci elective', label: 'Social Sciences elective', group: 'elective' },
        { id: 'Major elective', label: 'Major elective', group: 'elective' },
        { id: 'NatSci elective', label: 'Natural Sciences elective', group: 'elective' },
        { id: 'Ethics', label: 'Ethics', group: 'core' },
    ],
    courses: {
        'PHYS 270': [1, 7],
        'WCS 210/ASC 200': [3],
        'PHYS 161': [2],
        'ANT 140': [0, 5],
        'CSCI 399': [1, 4, 6],
    },
};

test('Counts as orders curriculum groups and counts cross-listed offerings once', () => {
    const candidates = [...Object.keys(handbook.courses), 'WCS 210/ASC 200'].map(code => ({ code }));
    assert.deepEqual(handbookOptions(handbook, candidates).map(({ label, count }) => [label, count]), [
        ['Major requirements', 1],
        ['ASC 200', 1],
        ['Major elective', 1],
        ['Technical elective', 2],
        ['Natural Sciences elective', 1],
        ['Social Sciences elective', 1],
        ['Humanities elective', 1],
        ['Research elective', 1],
    ]);
    assert.deepEqual(courseTagLabels(handbook, 'PHYS 270'), ['Technical elective', 'Natural Sciences elective']);
    assert.deepEqual(handbookOptions(handbook, candidates.slice(0, 1)).map(({ id }) => id), ['Tech elective', 'NatSci elective']);
    assert.deepEqual(filterHandbookCourses(candidates, handbook, ['Tech elective', 'NatSci elective']).map(course => course.code),
        ['PHYS 270', 'CSCI 399']);
});

test('Counts as clears the previous curriculum tags when the profile changes and preserves scoped URL tags', () => {
    const profile = { year: 1, school: 'SCAI', major: 'Computer Science', undeclared: false };
    const programs = { CS: handbook, Robotics: handbook };
    const majors = { 'Computer Science': 'CS', 'Robotics Engineering': 'Robotics' };
    const catalog = { programs: { 2025: programs, 2026: programs }, profileMap: { 2025: { SCAI: majors }, 2026: { SCAI: majors } } };
    const current = handbookScope(catalog, profile, 'Spring 2027');
    const older = handbookScope(catalog, { ...profile, year: 2 }, 'Spring 2027');
    const other = handbookScope(catalog, { ...profile, major: 'Robotics Engineering' }, 'Spring 2027');
    const explicit = handbookScope(catalog, profile, 'Spring 2027', '2025|CS');
    const selected = ['Tech elective', 'Ethics'];

    assert.equal(current.program, 'CS');
    assert.deepEqual(selectedHandbookTags(current, current.key, selected), selected);
    assert.deepEqual(selectedHandbookTags(older, current.key, selected), []);
    assert.deepEqual(selectedHandbookTags(other, current.key, selected), []);
    assert.deepEqual(selectedHandbookTags(explicit, current.key, selected), selected);
    assert.deepEqual(selectedHandbookTags(explicit, undefined, [...selected, 'Unknown']), selected);
});
