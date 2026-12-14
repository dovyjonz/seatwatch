import { slotLabel, yearInGroup } from './slots.mjs';

export const PRIORITIES_SCHEMA_VERSION = 1;

function matchingRules({ majors = {}, schools = {} } = {}) {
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

/** Match the published course row, as in the shared registrar rule vectors. */
export function createPriorityLookup(courses, aliases) {
    const byCode = new Map(Object.entries(courses).map(([code, course]) => [courseKey(code), course]));
    const matchesRule = matchingRules(aliases);

    return (code, profile) => {
        const course = byCode.get(courseKey(code));
        if (!course) return { status: 'unknown', tiers: [], tier: null };

        const tiers = course.rawTiers ?? [];
        if (!profile?.school || (!profile.major && !profile.undeclared)) return { status: null, tiers, tier: null };

        // A year-4 rule covers year 5+ only when no rule names year 5 for this cohort.
        const covers = profile.year < 5
            || !course.tiers.flat().some(rule => rule.year === 5 && matchesRule(rule, profile));
        for (const [index] of course.tiers.entries()) {
            if (course.tiers[index].some(rule => matchesRule(rule, profile, covers))) {
                return {
                    status: 'round', round: Math.min(index + 1, 3), tiers, tier: index + 1,
                    matchedText: tiers[index] ?? '',
                };
            }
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
