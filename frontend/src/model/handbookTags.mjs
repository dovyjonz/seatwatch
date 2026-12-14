export const TAGS_SCHEMA_VERSION = 1;

/** @typedef {{ tags: string[], courses: Record<string, number[]> }} ProgramTags */
/**
 * @typedef {{
 *   profileYears: (number | null)[],
 *   profileMap: Record<string, Record<string, string>>,
 *   programs: Record<string, Record<string, ProgramTags>>,
 * }} HandbookTags
 */

/**
 * @param {HandbookTags} data
 * @param {import('./profile.mjs').Profile | null} profile
 */
export function profileHandbook(data, profile) {
    if (!data || !profile?.major) return null;
    const year = profile.entryYear ?? data.profileYears[Math.min(profile.year, 5) - 1];
    const majors = data.profileMap[year];
    return majors && Object.hasOwn(majors, profile.major) ? data.programs[year][majors[profile.major]] : null;
}

/** @param {HandbookTags | null} data @returns {ProgramTags | null} */
export function allHandbookTags(data) {
    if (!data) return null;
    const tags = new Map();
    const courses = Object.create(null);
    for (const programs of Object.values(data.programs)) {
        for (const handbook of Object.values(programs)) {
            const indexes = handbook.tags.map(tag => {
                if (!tags.has(tag)) tags.set(tag, tags.size);
                return tags.get(tag);
            });
            for (const [code, source] of Object.entries(handbook.courses)) {
                const course = courses[code] ??= new Set();
                for (const index of source) course.add(indexes[index]);
            }
        }
    }
    return { tags: [...tags.keys()], courses: Object.fromEntries(Object.entries(courses).map(([code, indexes]) => [code, [...indexes]])) };
}

/** @param {ProgramTags | null} handbook @param {string} code */
export function courseTagLabels(handbook, code) {
    return (handbook?.courses[code] ?? []).map(index => handbook.tags[index]);
}
