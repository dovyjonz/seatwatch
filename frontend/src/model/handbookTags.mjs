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

/** @param {ProgramTags | null} handbook @param {string} code */
export function courseTagLabels(handbook, code) {
    return (handbook?.courses[code] ?? []).map(index => handbook.tags[index]);
}
