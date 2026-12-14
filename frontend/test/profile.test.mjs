import assert from 'node:assert/strict';
import test from 'node:test';

import { profileHandbook } from '../src/model/handbookTags.mjs';
import { derivedEntryYear, readProfile, saveProfile } from '../src/model/profile.mjs';

test('Counts as uses the saved entry-year override and returns to the derived cohort on reset', () => {
    const entries = new Map();
    const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
    const current = { tags: ['Current curriculum'], courses: {} };
    const older = { tags: ['Prior curriculum'], courses: {} };
    const catalog = {
        profileYears: [2026, 2025, 2024],
        profileMap: { 2024: { Physics: 'Physics' }, 2023: { Physics: 'Physics' } },
        programs: { 2024: { Physics: current }, 2023: { Physics: older } },
    };
    const profile = { year: 3, school: 'SSH', major: 'Physics', undeclared: false };
    assert.equal(derivedEntryYear('Spring 2027', profile.year), 2024);
    assert.equal(derivedEntryYear('Fall 2026', profile.year), 2024);
    saveProfile({ ...profile, entryYear: 2023 }, { storage });
    assert.equal(profileHandbook(catalog, readProfile({ storage })), older);
    saveProfile(profile, { storage });
    assert.equal(profileHandbook(catalog, readProfile({ storage })), current);
});
