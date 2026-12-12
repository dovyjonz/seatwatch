import { fillsBy, verdict } from './forecast.mjs';
import { sectionTypeName } from './sectionTypes.mjs';
import { toInstant } from './slots.mjs';

const verdictRank = ['likely open', 'risky', 'likely full', 'permission only'];

export function forecastSlot(registration, now) {
    const opensAt = registration?.slot ? toInstant(registration.slot.time) : null;
    return {
        result: registration?.status ? {
            status: registration.status,
            round: registration.round,
            slot: registration.slot ? registration.label : null,
        } : null,
        opensAt,
        opened: opensAt !== null && opensAt <= now,
        now,
    };
}

export function sectionForecast(forecast, course, slot, { code, enrolled, capacity }) {
    if (!course || !Object.hasOwn(course.sections, code) || enrolled >= capacity
        || slot.opened || slot.result?.status === 'notListed') return null;
    const { thresholds } = forecast;
    const outcome = verdict(slot.result, course, code, slot.now, { thresholds, opensAt: slot.opensAt });
    return { code, capacity, outcome, fullBy: fillsBy(course.sections[code], thresholds) };
}

export function courseForecast(forecast, course, slot, summary, { limitingType, sections }) {
    if (limitingType === null) return null;
    const limitingName = sectionTypeName(summary, limitingType);
    const predictions = [];
    for (const [code, type, enrolled, capacity] of sections) {
        if (sectionTypeName(summary, type) !== limitingName) continue;
        const section = sectionForecast(forecast, course, slot, { code, enrolled, capacity });
        if (section) predictions.push(section);
    }
    if (!predictions.length) return null;

    let best = predictions[0];
    let latest = best.fullBy;
    for (const prediction of predictions.slice(1)) {
        if (verdictRank.indexOf(prediction.outcome) < verdictRank.indexOf(best.outcome)) best = prediction;
        // A section that usually has seats is later than any predicted fill slot.
        if (latest !== null && (prediction.fullBy === null
            || forecast.slots.indexOf(prediction.fullBy) > forecast.slots.indexOf(latest))) latest = prediction.fullBy;
    }
    return {
        best, latest, total: predictions.length,
        count: predictions.filter(prediction => prediction.outcome === best.outcome).length,
    };
}
