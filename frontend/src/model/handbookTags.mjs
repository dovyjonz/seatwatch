import { derivedEntryYear } from './profile.mjs';

export const TAGS_SCHEMA_VERSION = 2;

export const handbookGroups = {
    major: 'Major requirements',
    core: 'Core Curriculum',
    elective: 'Electives',
};
const electiveOrder = ['Major elective', 'Tech elective', 'NatSci elective', 'SocSci elective', 'Hum elective'];
const groupOrder = Object.keys(handbookGroups);

/** @typedef {{ id: string, label: string, group: keyof typeof handbookGroups }} HandbookTag */
/** @typedef {{ tags: HandbookTag[], courses: Record<string, number[]> }} ProgramTags */
/**
 * @typedef {{
 *   profileMap: Record<string, Record<string, Record<string, string>>>,
 *   programs: Record<string, Record<string, ProgramTags>>,
 * }} HandbookTags
 */

/**
 * @param {HandbookTags | null} data
 * @param {import('./profile.mjs').Profile | null} profile
 * @param {string} profileTerm
 * @param {string} [explicitScope]
 */
export function handbookScope(data, profile, profileTerm, explicitScope = '') {
    const explicit = /^(\d{4})\|([^|]+)$/.exec(explicitScope);
    if (explicit) {
        const [key, year, program] = explicit;
        const programs = data?.programs[year] ?? {};
        const tags = Object.hasOwn(programs, program) ? programs[program] : null;
        return { year, program, key, tags, browsing: true };
    }
    if (!profile?.school || !profile.major || profile.undeclared) return null;
    const { school, major } = profile;
    const year = String(profile.entryYear ?? derivedEntryYear(profileTerm, profile.year));
    const majors = data?.profileMap[year]?.[school] ?? {};
    const program = Object.hasOwn(majors, major) ? majors[major] : null;
    return {
        year, program: program ?? major, key: `${year}|${program ?? `${school}|${major}`}`,
        tags: program ? data.programs[year][program] : null, browsing: false,
    };
}

/**
 * @param {ReturnType<typeof handbookScope>} scope
 * @param {string | null | undefined} previousKey
 * @param {string[]} selected
 */
export function selectedHandbookTags(scope, previousKey, selected) {
    if (!scope || (!scope.browsing && previousKey !== undefined && previousKey !== scope.key)) return [];
    const tags = scope.tags?.tags;
    return tags ? selected.filter(id => tags.some(tag => tag.id === id)) : scope.browsing ? selected : [];
}

function compareTags(a, b) {
    const group = groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group);
    function electiveRank(tag) {
        const rank = electiveOrder.indexOf(tag.id);
        return rank < 0 ? electiveOrder.length : rank;
    }
    return group || (a.group === 'elective' ? electiveRank(a) - electiveRank(b) : 0)
        || a.label.localeCompare(b.label, 'en');
}

/** @param {ProgramTags | null} handbook @param {string} code */
export function courseTagLabels(handbook, code) {
    return (handbook?.courses[code] ?? [])
        .map(index => handbook.tags[index]).sort(compareTags).map(tag => tag.label);
}

/** @param {ProgramTags | null} handbook @param {{ code: string }[]} courses */
export function handbookOptions(handbook, courses) {
    if (!handbook) return [];
    const counts = new Map();
    for (const code of new Set(courses.map(course => course.code))) {
        for (const index of handbook.courses[code] ?? []) {
            counts.set(index, (counts.get(index) ?? 0) + 1);
        }
    }
    return [...counts].map(([index, count]) => ({ ...handbook.tags[index], count })).sort(compareTags);
}

/**
 * @template {{ code: string }} T
 * @param {T[]} courses
 * @param {ProgramTags | null} handbook
 * @param {string[]} tags
 */
export function filterHandbookCourses(courses, handbook, tags) {
    if (!handbook || !tags.length) return courses;
    const selected = new Set(handbook.tags.flatMap(({ id }, index) => tags.includes(id) ? [index] : []));
    return courses.filter(course => handbook.courses[course.code]?.some(index => selected.has(index)));
}
