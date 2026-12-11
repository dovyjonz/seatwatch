import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { fillsBy, fillsByText, reasons, validateForecast, verdict } from '../src/model/forecast.mjs';

const vectors = JSON.parse(readFileSync(new URL('../../tests/fixtures/forecast/verdict_cases.json', import.meta.url), 'utf8'));
const priorityVectors = JSON.parse(readFileSync(new URL('../../tests/fixtures/priorities/round_cases.json', import.meta.url), 'utf8'));
const { thresholds } = vectors;
const semester = 'Spring 2027';

function slotResult({ status, slot }) {
    if (!slot && !status) return null;
    return { status: status ?? 'round', round: slot ? Number(slot[1]) : null, slot };
}

for (const entry of vectors.verdicts) {
    test(`shared verdict: ${entry.name}`, () => {
        const result = slotResult(entry);
        if (entry.priorityCase !== undefined) {
            assert.deepEqual(result, priorityVectors.roundCases[entry.priorityCase].expected);
        }
        const sections = entry.missingSection ? {} : { '1L': { p: entry.probabilities } };
        const course = entry.missingCourse ? null : { sections };
        const opensAt = entry.opensAt ? new Date(entry.opensAt) : null;
        assert.equal(
            verdict(result, course, '1L', new Date(vectors.now), { thresholds, opensAt, liveFull: entry.liveFull }),
            entry.expected,
        );
    });
}

for (const entry of vectors.fillsBy) {
    test(`shared fills by: ${entry.slot} / ${entry.fullBy}`, () => {
        const fullBy = fillsBy({ p: entry.probabilities }, thresholds);
        assert.equal(fullBy, entry.fullBy);
        assert.equal(fillsByText(fullBy, entry.slot), entry.expected);
    });
}

for (const entry of vectors.reasons) {
    test(`shared reasons: ${entry.name}`, () => {
        const course = {
            sections: { '1L': { reasons: entry.facts } },
            p1: entry.p1 ?? [0, 0, 0, 0],
            p2: entry.p2 ?? [0, 0, 0, 0],
            changed: entry.changed,
            tiersChanged: entry.tiersChanged,
        };
        assert.deepEqual(
            reasons(slotResult(entry), course, '1L', entry.limit, { semester, capacity: entry.capacity }),
            entry.expected,
        );
    });
}

test('forecast requires valid thresholds and accepts a null round 1 full cutoff', () => {
    const payload = {
        schemaVersion: 1, semester, builtAt: vectors.now, model: 'v8',
        slots: vectors.slots, programs: {}, courses: {},
    };
    for (const invalid of vectors.invalidThresholds) {
        const forecast = invalid === null ? payload : { ...payload, thresholds: invalid };
        assert.throws(() => validateForecast(forecast, semester), /thresholds/);
    }
    assert.deepEqual(validateForecast({ ...payload, thresholds }, semester).thresholds, thresholds);
});
