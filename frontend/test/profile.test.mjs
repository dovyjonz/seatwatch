import assert from 'node:assert/strict';
import test from 'node:test';

import { handbookScope } from '../src/model/handbookTags.mjs';
import { derivedEntryYear, readProfile, saveProfile } from '../src/model/profile.mjs';

test('Counts as uses the saved entry-year override and returns to the derived cohort on reset', () => {
    const entries = new Map();
    const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
    const current = { tags: ['Current curriculum'], courses: {} };
    const older = { tags: ['Prior curriculum'], courses: {} };
    const catalog = {
        profileMap: { 2024: { SSH: { Physics: 'Physics' } }, 2023: { SSH: { Physics: 'Physics' } } },
        programs: { 2024: { Physics: current }, 2023: { Physics: older } },
    };
    const profile = { year: 3, school: 'SSH', major: 'Physics', undeclared: false };
    assert.equal(derivedEntryYear('Spring 2027', profile.year), 2024);
    assert.equal(derivedEntryYear('Fall 2026', profile.year), 2024);
    saveProfile({ ...profile, entryYear: 2023 }, { storage });
    assert.equal(handbookScope(catalog, readProfile({ storage }), 'Spring 2027').tags, older);
    saveProfile({ ...profile, entryYear: derivedEntryYear('Spring 2027', profile.year) }, { storage });
    assert.equal(handbookScope(catalog, readProfile({ storage }), 'Fall 2027').tags, current);
    assert.equal(handbookScope(catalog, profile, 'Spring 2027').tags, current);
    assert.equal(handbookScope(catalog, { ...profile, school: 'SCAI' }, 'Spring 2027').tags, null);
    assert.equal(handbookScope(catalog, { ...profile, year: 2 }, 'Spring 2027').tags, null);
    assert.equal(handbookScope(catalog, { ...profile, undeclared: true, major: null }, 'Spring 2027'), null);
});
