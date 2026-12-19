import { buildSectionActivityTimeline, normalizeInstructorName } from '../historicalComparison.mjs';
import { loadCourseIndex, loadDepartmentPayload, loadSemesterManifest } from '../manifestData.mjs';
import { semesterToSlug } from '../urlSlugs.mjs';
import { getSlots, toInstant } from './slots.mjs';
import { isFull } from './status.mjs';

export function priorYearTerm(semester) {
    const match = /^(Spring|Summer|Fall) (\d{4})$/.exec(semester);
    return match ? `${match[1]} ${Number(match[2]) - 1}` : null;
}

/**
 * Pass the page's previous manifest URL for its initial term. For an in-page
 * term switch, omit that URL and use the viewed semester's published term list.
 * @param {string} semester
 * @param {{ previousManifestUrl?: string, publishedSemesters?: string[],
 *     fetchImpl?: typeof fetch, signal?: AbortSignal, cryptoImpl?: Crypto }} [options]
 */
export async function loadPriorTerm(semester, { previousManifestUrl, publishedSemesters, ...options } = {}) {
    const name = priorYearTerm(semester);
    if (!name) return null;
    const url = previousManifestUrl
        || (publishedSemesters?.includes(name) ? `/data/${semesterToSlug(name)}/manifest.json` : null);
    if (!url) return null;
    const loaded = await loadSemesterManifest(url, options);
    const { manifest, manifestUrl, summary } = loaded;
    if (summary.semester !== name) return null;
    const index = await loadCourseIndex(manifest, manifestUrl, summary, options);
    const cache = new Map();
    return {
        ...loaded,
        index,
        /** @param {{ signal?: AbortSignal }} [overrides] */
        async loadCourse(code, overrides = {}) {
            const course = summary.courses[code];
            if (!course) return null;
            const payload = await loadDepartmentPayload(course.department, manifest, manifestUrl, cache, {
                ...options, ...overrides,
            });
            const detail = payload.courses[code];
            return detail ? { course, detail, payload } : null;
        },
    };
}

function normalizedProfessors(instructors) {
    return [...new Set(instructors.flatMap(value => value.split(',').map(normalizeInstructorName))
        .filter(Boolean))];
}

function capacityOf(sections = []) {
    return sections.length ? sections.reduce((total, [, , , capacity]) => total + capacity, 0) : null;
}

function slotEndSnapshots(summary, timestamps) {
    const times = timestamps.map(toInstant);
    const slots = getSlots(summary);
    const asOf = toInstant(summary.asOf);
    return slots.map((slot, index) => {
        if (!(toInstant(slot.time) <= asOf)) return -1;
        const end = toInstant(slots[index + 1]?.time ?? summary.termEnd ?? summary.asOf);
        return times.findLastIndex(time => time <= Math.min(end, asOf));
    });
}

function fullBySlot(code, section, detail, timestamps, snapshots) {
    const activity = buildSectionActivityTimeline(code, section, detail.ev, timestamps, detail);
    let observed = false;
    for (const [slot, snapshot] of snapshots.entries()) {
        if (!activity.isActiveAt(snapshot)) continue;
        const point = section.h.findLast(value => value.i <= snapshot);
        if (!point) continue;
        if (isFull(point.e, point.c)) return slot;
        observed = true;
    }
    return observed ? -1 : null;
}

function describePriorSections(sections, summary, priorCourse) {
    const detail = priorCourse?.detail;
    const timestamps = priorCourse?.payload.timestamps ?? [];
    const snapshots = detail ? slotEndSnapshots(summary, timestamps) : [];
    return sections.map(([code, type, enrolled, capacity]) => {
        const section = detail?.s[code];
        return {
            code, type, enrolled, capacity,
            professors: section ? normalizedProfessors([section.in]) : null,
            fullBy: section ? fullBySlot(code, section, detail, timestamps, snapshots) : null,
        };
    });
}

/**
 * Current and prior each have a decoded summary and course index. Pass the
 * result of prior.loadCourse(code) to add per-section instructors and Full by.
 */
export function comparePriorCourse(code, current, prior, priorCourse = null) {
    const term = priorYearTerm(current.summary.semester);
    const matchingPrior = term && prior?.summary.semester === term ? prior : null;
    const previousSections = matchingPrior?.index.courses[code]?.sections ?? [];
    const currentCapacity = capacityOf(current.index.courses[code]?.sections);
    const priorCapacity = capacityOf(previousSections);
    const currentNames = normalizedProfessors(current.summary.courses[code]?.instructors ?? []);
    const professors = normalizedProfessors(matchingPrior?.summary.courses[code]?.instructors ?? []);
    const newProfessors = professors.length ? currentNames.filter(name => !professors.includes(name)) : [];
    const seatsChanged = currentCapacity === null || priorCapacity === null
        ? null : currentCapacity - priorCapacity;
    return {
        term,
        sections: matchingPrior ? describePriorSections(previousSections, matchingPrior.summary, priorCourse) : [],
        currentCapacity,
        priorCapacity,
        professors,
        newProfessor: newProfessors.length > 0,
        newProfessors,
        seatsChanged,
        seatDirection: seatsChanged > 0 ? 'more' : seatsChanged < 0 ? 'fewer' : null,
    };
}
