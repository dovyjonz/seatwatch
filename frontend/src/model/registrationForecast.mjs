import { fillsBy, verdict } from './forecast.mjs';
import { sectionTypeName } from './sectionTypes.mjs';
import { toInstant } from './slots.mjs';


export function forecastSlot(registration, now) {
    const opensAt = registration?.slot ? toInstant(registration.slot.time) : null;
    return {
        result: registration?.status ? {
            status: registration.status,
            round: registration.slot ? Number(registration.label[1]) : registration.round,
            slot: registration.slot ? registration.label : null,
        } : null,
        opensAt,
        opened: opensAt !== null && opensAt <= now,
        now,
    };
}

export function sectionForecast(forecast, course, slot, { code, enrolled, capacity }) {
    // No forecast for a section without seats (capacity 0) or a full one.
    if (!course || !Object.hasOwn(course.sections, code) || capacity <= 0 || enrolled >= capacity
        || slot.opened || slot.result?.status === 'notListed') return null;
    const { thresholds } = forecast;
    const outcome = verdict(slot.result, course, code, slot.now, { thresholds, opensAt: slot.opensAt });
    const section = course.sections[code];
    const label = slot.result?.slot;
    const probability = section.live?.p[label] ?? section.p[forecast.slots.indexOf(label)] ?? 0;
    return { code, capacity, outcome, probability, fullBy: fillsBy(section, thresholds) };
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
    for (const prediction of predictions.slice(1)) {
        if (prediction.probability < best.probability) best = prediction;
    }
    return {
        best, total: predictions.length,
        count: predictions.filter(prediction => prediction.outcome === best.outcome).length,
    };
}
