import { buildSectionActivityTimeline } from './historicalComparison.mjs';
import { sectionTypeName } from './sectionTypes.mjs';
import { toInstant } from './slots.mjs';
import { buildRegistrationUnavailableIntervals } from './unavailable.mjs';

/** @typedef {[number, number | null]} Point */

function appendRun(points, time, value) {
    if ((points.at(-1)?.[1] ?? null) !== value) points.push([time, value]);
}

/** The section's count at an index, or null when it's inactive or has no seats. */
function seatPointAt(section, index) {
    while (section.history[section.cursor + 1]?.i <= index) section.cursor++;
    const point = section.history[section.cursor];
    // Sections without seats (capacity 0) don't count in seat totals.
    return point?.c && point.i <= index && section.activity.isActiveAt(index) ? point : null;
}

/** Reconstruct seat counts for each section, and totals for each type, at the department's observation times. */
export function buildCourseSeries(detail, timestamps, summary, course) {
    const times = timestamps.map(toInstant);
    const sections = Object.entries(detail.s).map(([code, section]) => ({
        code,
        type: sectionTypeName(summary, section.t),
        history: section.h,
        activity: buildSectionActivityTimeline(code, section, detail.ev, timestamps, detail),
        cursor: 0,
    }));
    const types = [...new Set(sections.map(({ type }) => type))].sort();
    const defaultType = types.includes(course.limitingType) ? course.limitingType : types[0];
    /** @type {Map<string, { taken: Point[], capacity: Point[] }>} */
    const byType = new Map(types.map(type => [type, { taken: [], capacity: [] }]));
    /** @type {Map<string, { type: string, taken: Point[], capacity: Point[] }>} */
    const bySection = new Map(sections.map(({ code, type }) => [code, { type, taken: [], capacity: [] }]));
    const availability = [];
    // Totals can change at a history point or at a section lifecycle boundary.
    const indices = new Set();
    for (const { history, activity } of sections) {
        for (const { i } of history) indices.add(i);
        for (const { start, end } of activity.intervals) {
            indices.add(start);
            if (end < times.length) indices.add(end);
        }
    }
    for (const index of [...indices].sort((a, b) => a - b)) {
        const totals = new Map();
        const time = times[index];
        for (const section of sections) {
            const point = seatPointAt(section, index);
            const series = bySection.get(section.code);
            appendRun(series.taken, time, point?.e ?? null);
            appendRun(series.capacity, time, point?.c ?? null);
            if (!point) continue;
            const total = totals.get(section.type) ?? { taken: 0, capacity: 0, left: 0 };
            total.taken += point.e;
            total.capacity += point.c;
            total.left += Math.max(0, point.c - point.e);
            totals.set(section.type, total);
        }
        for (const [type, series] of byType) {
            const total = totals.get(type);
            appendRun(series.taken, time, total?.taken ?? null);
            appendRun(series.capacity, time, total?.capacity ?? null);
        }
        const limitingTypes = types.filter(type => totals.get(type)?.left === 0);
        availability.push({ x: time, registrationUnavailable: totals.size > 1 && limitingTypes.length > 0, limitingTypes });
    }
    /** @type {[number, number][]} */
    const unavailable = buildRegistrationUnavailableIntervals(availability, toInstant(summary.asOf))
        .map(({ xMin, xMax }) => [xMin, xMax]);
    return { types, defaultType, byType, bySection, unavailable };
}
