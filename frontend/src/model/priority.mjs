import { slotLabel, yearInGroup } from './slots.mjs';

export const PRIORITIES_SCHEMA_VERSION = 1;

function priorityNames({ majors = {}, schools = {} } = {}) {
    const names = new Map(Object.entries(majors).flatMap(([variant, canonical]) => [
        [variant.toLowerCase(), canonical], [canonical.toLowerCase(), canonical],
    ]));
    function majorName(name) {
        const cleaned = name.trim().replace(/\s+/g, ' ').toLowerCase();
        return names.get(cleaned)?.toLowerCase() ?? cleaned;
    }
    function majorsMatch(first, second) {
        const left = majorName(first);
        const right = majorName(second);
        return left === right || (left.length >= 6 && right.includes(left))
            || (right.length >= 6 && left.includes(right));
    }
    function schoolName(school, major) {
        const code = school.trim().toUpperCase();
        if (!major || !Object.hasOwn(schools, code)) return code;
        return Object.entries(schools[code]).find(([name]) => majorsMatch(name, major))?.[1] ?? code;
    }
    return { majorsMatch, schoolName };
}

function matchingRules(aliases) {
    const { majorsMatch, schoolName } = priorityNames(aliases);
    return (rule, { school, major, year, undeclared }, yearFourCoversFive = true) => {
        const isUndeclared = undeclared || major?.trim().toLowerCase() === 'undeclared';
        return (rule.school === null || (school && schoolName(rule.school, major) === schoolName(school, major)))
            && (!rule.undeclared || isUndeclared)
            && (rule.major === null || (!isUndeclared && typeof major === 'string' && majorsMatch(rule.major, major)))
            && (rule.year === null || rule.year === Math.min(year, 5) || (rule.year === 4 && year >= 4 && yearFourCoversFive));
    };
}

function courseKey(code) {
    return code.split('/').map(part => part.trim()).join('/');
}

/** Index of the first tier listing this profile, or -1. A year-4 rule covers year 5+ only
 * when no rule names year 5 for the same cohort (explicit Y5 wins). */
function firstTier(tiers, matchesRule, profile) {
    const covers = profile.year < 5 || !tiers.flat().some(rule => rule.year === 5 && matchesRule(rule, profile));
    return tiers.findIndex(tier => tier.some(rule => matchesRule(rule, profile, covers)));
}

/** Match the published course row, as in the shared registrar rule vectors. */
export function createPriorityLookup(courses, aliases) {
    const byCode = new Map(Object.entries(courses).map(([code, course]) => [courseKey(code), course]));
    const matchesRule = matchingRules(aliases);

    return (code, profile) => {
        const course = byCode.get(courseKey(code));
        if (!course) return { status: 'unknown', tiers: [], tier: null };

        const tiers = course.rawTiers ?? [];
        if (!profile?.school || (!profile.major && !profile.undeclared)) return { status: null, tiers, tier: null };

        const index = firstTier(course.tiers, matchesRule, profile);
        if (index >= 0) {
            return {
                status: 'round', round: Math.min(index + 1, 3), tiers, tier: index + 1,
                matchedText: tiers[index] ?? '',
            };
        }
        return { status: course.permission ? 'permission' : 'notListed', tiers, tier: null };
    };
}

export function profileYear(year) {
    return year >= 4 ? 'Y4+' : `Y${year}`;
}

export function courseRound(lookup, code, profile, allRounds = []) {
    const result = lookup(code, profile);
    if (result.status !== 'round') return { status: result.status, round: null, slot: null };
    const round = `P${result.round}`;
    return {
        status: 'round', round: result.round,
        slot: allRounds.includes(result.round) ? round : `${round} ${profileYear(profile.year)}`,
    };
}

export function registrationFor(lookup, code, profile, slots, override) {
    const list = lookup(code, profile);
    const round = override?.startsWith('P') ? Number(override[1]) : list.round;
    const status = override ? (override.startsWith('P') ? 'round' : override) : profile ? list.status : null;
    const slot = status === 'round' ? slots.find(item => item.round === `P${round}`
        && (item.group === 'ALL' || (profile && yearInGroup(profileYear(profile.year), item.group)))) : null;
    return {
        ...list, status, round: status === 'round' ? round : null,
        label: slot ? (slot.group === 'ALL' ? slot.round : slotLabel(slot)) : status === 'round' ? `P${round}` : '',
        slot, overridden: Boolean(override),
    };
}

export const PRIORITY_STATUS_LABELS = {
    permission: 'Permission only', notListed: 'Not open to you', unknown: 'Not in the priority list',
};

// Registration order: within a priority, older years register first.
export const PRIORITY_GRID_YEARS = [5, 4, 3, 2, 1];
const SCHOOL_LABELS = { SOE: 'SoE', SOM: 'SoM' };
const schoolLabel = code => SCHOOL_LABELS[code] ?? code;

/**
 * The registrar's priority list for one course as a cohort × year grid of rounds, years in
 * registration order (Y5+ first).
 * Rows are cohorts (a school, a major or a school's undeclared students); cohorts with the
 * same rounds in every year share a row, and a major or undeclared row identical to its
 * school's row is folded into it. Cohorts with no round in any year are left out.
 */
export function priorityGrid(course, aliases, profile = null, programs = {}) {
    if (!course?.tiers?.some(tier => tier.length)) return null;
    const matchesRule = matchingRules(aliases);
    const roundFor = who => {
        const index = firstTier(course.tiers, matchesRule, who);
        return index < 0 ? null : Math.min(index + 1, 3);
    };
    const vector = who => PRIORITY_GRID_YEARS.map(year => roundFor({ ...who, year }));
    const { majorsMatch, schoolName } = priorityNames(aliases);
    const schoolForMajor = major => {
        const schools = new Set(Object.entries(programs)
            .filter(([, names]) => names.some(name => majorsMatch(name, major)))
            .map(([school]) => schoolName(school, major)));
        return schools.size === 1 ? [...schools][0] : null;
    };
    const cohorts = new Map();
    const add = (school, major, undeclared) => {
        const key = `${school ?? ''}|${major ?? ''}|${undeclared}`;
        if (!cohorts.has(key)) cohorts.set(key, { school, major, undeclared });
    };
    const cohortSchool = rule => {
        if (!rule.major) return rule.school;
        return rule.school ? schoolName(rule.school, rule.major) : schoolForMajor(rule.major);
    };
    for (const rule of course.tiers.flat()) {
        const school = cohortSchool(rule);
        if (school || !rule.major) add(school, null, false);
        if (rule.major) add(school, rule.major, false);
        if (rule.undeclared) add(school, null, true);
    }
    const rows = [...cohorts.values()].map(cohort => ({
        cohort, rounds: vector({ school: cohort.school ?? '', major: cohort.major, undeclared: cohort.undeclared }),
    }));
    const schoolRow = school => rows.find(row => row.cohort.school === school && !row.cohort.major
        && !row.cohort.undeclared);
    const same = (first, second) => first.every((round, index) => round === second[index]);
    const shown = rows.filter(row => row.rounds.some(Boolean) && !((row.cohort.major || row.cohort.undeclared)
        && row.cohort.school && same(row.rounds, schoolRow(row.cohort.school)?.rounds ?? [])));
    const specific = new Set(shown.filter(row => row.cohort.major || row.cohort.undeclared)
        .map(row => row.cohort.school));
    const label = ({ school, major, undeclared }) => major ?? (undeclared ? `Undeclared ${schoolLabel(school)}`
        : school === null ? 'Everyone else' : `${specific.has(school) ? 'Other ' : ''}${schoolLabel(school)}`);
    const merged = new Map();
    for (const row of shown) {
        const key = row.rounds.join(',');
        if (!merged.has(key)) merged.set(key, { rounds: row.rounds, cohorts: [] });
        merged.get(key).cohorts.push(row.cohort);
    }
    // Earliest cohorts first: compare rounds year by year, a missing round last.
    const order = (a, b) => a.rounds.reduce((found, round, index) => found
        || (round ?? 9) - (b.rounds[index] ?? 9), 0) || a.label.localeCompare(b.label);
    const result = [...merged.values()].map(row => ({
        label: row.cohorts.map(label).join(', '), rounds: row.rounds, cohorts: row.cohorts,
    })).sort(order);
    let yours = null;
    if (profile?.school && (profile.major || profile.undeclared)) {
        const mine = vector(profile);
        const school = schoolName(profile.school, profile.major);
        const isUndeclared = profile.undeclared || profile.major?.trim().toLowerCase() === 'undeclared';
        const matchesReader = cohort => (cohort.school === null || schoolName(cohort.school, profile.major) === school)
            && (!cohort.major || (!isUndeclared && profile.major && majorsMatch(cohort.major, profile.major)))
            && (!cohort.undeclared || isUndeclared);
        yours = result.findIndex(row => same(row.rounds, mine) && row.cohorts.some(matchesReader));
        if (yours < 0) yours = null;
    }
    return { years: PRIORITY_GRID_YEARS, rows: result, yours };
}
