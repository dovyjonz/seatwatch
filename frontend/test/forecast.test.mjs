import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
    applyLiveForecast, fillsBy, fillsByText, forecastTimestampText,
    reasons, validateForecast, validateLiveForecast, verdict,
} from '../src/model/forecast.mjs';
import { createPriorityLookup, registrationFor } from '../src/model/priority.mjs';
import { courseForecast, forecastSlot } from '../src/model/registrationForecast.mjs';

const vectors = JSON.parse(readFileSync(new URL('../../tests/fixtures/forecast/verdict_cases.json', import.meta.url), 'utf8'));
const priorityVectors = JSON.parse(readFileSync(new URL('../../tests/fixtures/priorities/round_cases.json', import.meta.url), 'utf8'));
const { thresholds } = vectors;
const semester = 'Spring 2027';
const now = Date.parse(vectors.now);

function slotResult({ status, slot }) {
    if (!slot && !status) return null;
    return { status: status ?? 'round', round: slot ? Number(slot[1]) : null, slot };
}

for (const entry of vectors.verdicts) {
    test(`shared verdict: ${entry.name}`, () => {
        const { input } = priorityVectors.roundCases[entry.priorityCase];
        const profile = entry.noProfile ? null : { ...input.profile, year: entry.profileYear ?? input.profile.year };
        const allRounds = entry.allRounds ?? input.allRounds;
        const slots = ['P1 Y4+', ...vectors.slots].flatMap(label => {
            const [round, year] = label.split(' ');
            const all = allRounds.includes(Number(round[1]));
            if (all && year && year !== 'Y4+') return [];
            const group = all ? 'ALL' : year;
            const time = (all ? round : label) === entry.slot && entry.opensAt ? entry.opensAt : now + 48 * 3_600_000;
            return [{ kind: 'slot', round, group, time }];
        });
        const lookup = createPriorityLookup(input.courses, priorityVectors.aliases);
        const registration = registrationFor(lookup, input.courseCode, profile, { slots, now }, entry.override);
        const { result, opensAt } = forecastSlot(registration, now);
        assert.deepEqual(result, slotResult(entry));
        const sections = entry.missingSection ? {} : { '1L': { p: entry.probabilities } };
        const course = entry.missingCourse ? null : { sections };
        assert.equal(
            verdict(result, course, '1L', now, { thresholds, opensAt, liveFull: entry.liveFull }),
            entry.expected,
        );
    });
}

for (const entry of vectors.courseVerdicts) {
    test(`shared Spring 2027 course verdict: ${entry.code}`, () => {
        assert.equal(entry.semester, semester);
        const slot = { result: slotResult(entry), opensAt: now + 60_000, opened: false, now };
        const forecast = { slots: vectors.slots, thresholds };
        const course = { sections: { [entry.section]: { p: entry.probabilities } } };
        const seats = { limitingType: entry.type, sections: [[entry.section, entry.type, 0, entry.capacity]] };
        const result = courseForecast(forecast, course, slot, { sectionTypeNames: {} }, seats);
        assert.equal(result.best.outcome, entry.expected);
    });
}

test('best outcome and its fill slot use forecasted open sections of the limiting type', () => {
    const course = { sections: {
        '1L': { p: [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1] },
        '1R': { p: [0.1, 0.1, 0.1, 0.5, 0.8, 0.8, 0.8, 0.8] },
        '2R': { p: [0.1, 0.1, 0.1, 0.1, 0.3, 0.5, 0.6, 0.7] },
        '3R': { p: [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1] },
    } };
    const slot = forecastSlot({
        status: 'round', round: 2, label: 'P2 Y3', slot: { time: now + 60_000 },
    }, now);
    const summary = { sectionTypeNames: { L: 'Lecture', R: 'Recitation' } };
    const sections = [
        ['1L', 'L', 5, 20], ['1R', 'R', 5, 20], ['2R', 'R', 5, 20],
        ['3R', 'R', 20, 20], ['4R', 'R', 5, 20],
    ];
    const prediction = courseForecast(vectors, course, slot, summary, { limitingType: 'Recitation', sections });
    assert.equal(prediction.best.outcome, 'risky');
    assert.equal(prediction.best.fullBy, 'P2 Y2');
    assert.equal(prediction.count, 1);
    assert.equal(prediction.total, 2);
});

for (const entry of vectors.fillsBy) {
    test(`shared fills by: ${entry.slot} / ${entry.fullBy}`, () => {
        const fullBy = fillsBy({ p: entry.probabilities }, thresholds);
        assert.equal(fullBy, entry.fullBy);
        assert.equal(fillsByText(fullBy, entry.outcome, entry.slot), entry.expected);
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


for (const entry of vectors.liveCases) {
    test(`shared live forecast: ${entry.name}`, () => {
        const live = entry.stale ? { ...vectors.liveExample, forecastBuiltAt: vectors.now } : vectors.liveExample;
        const section = {
            p: Array(8).fill(0.1),
            reasons: [{ code: 'history', term: 'Spring 2026', match: 'course', fullBy: 'P2 Y4+' }],
        };
        const course = { sections: { '1L': section }, p1: [0, 0, 0, 0], p2: [0, 0, 0, 0] };
        const forecast = applyLiveForecast(
            { builtAt: vectors.liveExample.forecastBuiltAt, courses: { 'CSCI 101': course } },
            validateLiveForecast(live, semester),
        );
        const slot = slotResult(entry);
        const opensAt = entry.opensAt ? new Date(entry.opensAt) : null;
        assert.equal(verdict(slot, course, '1L', new Date(vectors.now), {
            thresholds, opensAt, liveFull: entry.liveFull,
        }), entry.expected);
        if (entry.reasons) assert.deepEqual(reasons(slot, course, '1L', 3, { semester }), entry.reasons);
        assert.equal(forecastTimestampText(forecast), entry.timestamp);
    });
}

test('fill captions agree for every outcome and pair of reader and fill slots', () => {
    const possibilities = {
        'likely open': [false, false, true, true],
        risky: [false, false, false, true],
        'likely full': [true, true, false, false],
    };
    for (const [outcome, captions] of Object.entries(possibilities)) {
        for (const [readerIndex, reader] of ['P1 Y4+', ...vectors.slots].entries()) {
            for (const [fillIndex, slot] of [null, ...vectors.slots].entries()) {
                const direction = slot ? Math.sign(fillIndex - readerIndex) + 1 : 3;
                const answer = captions[direction] ? slot ? `Often full by ${slot}` : 'Might not fill' : null;
                assert.equal(fillsByText(slot, outcome, reader), answer);
            }
        }
    }
});
