import { readerOpening, slotLabel } from './slots.mjs';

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

/** Whether the registrar left every priority cell empty, which leaves the course open to
 * everyone from P1. Unparsed text is not blank: it can restrict the course. */
export function hasBlankPriorities(course) {
    return Boolean(course?.rawTiers?.length) && course.rawTiers.every(cell => !cell.trim());
}

/** Index of the first tier listing this profile, or -1. A year-4 rule covers year 5+ only
 * when no rule names year 5 for the same cohort (explicit Y5 wins). */
function firstTier(course, matchesRule, profile) {
    if (hasBlankPriorities(course)) return 0;
    const { tiers } = course;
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

        const index = firstTier(course, matchesRule, profile);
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

/** The reader's round in the list, and the slot open now or next from that round on. */
export function registrationFor(lookup, code, profile, { slots, now }, override) {
    const list = lookup(code, profile);
    const round = override?.startsWith('P') ? Number(override[1]) : list.round;
    const status = override ? (override.startsWith('P') ? 'round' : override) : profile ? list.status : null;
    const slot = status === 'round' ? readerOpening(slots, profile ? profileYear(profile.year) : null, `P${round}`, now) : null;
    return {
        ...list, status, round: status === 'round' ? round : null,
        label: slot ? (slotLabel(slot)) : status === 'round' ? `P${round}` : '',
        slot, overridden: Boolean(override),
    };
}

export const PRIORITY_STATUS_LABELS = {
    permission: 'Permission only', notListed: 'Not open to you', unknown: 'Not in the priority list',
};

// Registration order: within a priority, older years register first.
export const PRIORITY_GRID_YEARS = [5, 4, 3, 2, 1];
const SCHOOL_LABELS = { SOE: 'SoE', SOM: 'SoM' };
export const schoolLabel = code => SCHOOL_LABELS[code] ?? code;

/**
 * The code on a major's own courses, which students know it by. Left out: Eurasian Business,
 * which has no courses of its own, and the two medical majors, which share NUSM.
 */
const MAJOR_CODES = {
    'Anthropology': 'ANT', 'Biological Sciences': 'BIOL', 'Business Administration (UG)': 'BBA',
    'Chemical and Materials Engineering': 'CHME', 'Chemistry': 'CHEM', 'Civil and Environmental Engineering': 'CEE',
    'Computer Science': 'CSCI', 'Economics': 'ECON', 'Electrical and Computer Engineering': 'ELCE', 'Geology': 'GEOL',
    'History': 'HST', 'Mathematics': 'MATH', 'Mechanical and Aerospace Engineering': 'MAE', 'Mining Engineering': 'MINE',
    'Nursing': 'NUR', 'Petroleum Engineering': 'PETE', 'Physics': 'PHYS',
    'Political Science and International Relations': 'PLS', 'Robotics Engineering': 'ROBT', 'Sociology': 'SOC',
    'World Languages, Literature and Culture': 'WLL',
};
const UNDECLARED = 'undeclared';

const roundsByYear = (course, matchesRule) => who => PRIORITY_GRID_YEARS.map(year => {
    const index = firstTier(course, matchesRule, { ...who, year });
    return index < 0 ? null : Math.min(index + 1, 3);
});

/**
 * Rounds by year (Y5+ first) for every major and undeclared group in a term's list. Groups with
 * the same rounds share a row. `vectors` gives a group's rounds, or null to leave it out.
 */
function groupRows({ programs, course, aliases }, profile, vectors) {
    const { majorsMatch, schoolName } = priorityNames(aliases);
    const isReader = who => Boolean(profile?.school) && schoolName(who.school, who.major) === schoolName(profile.school, profile.major)
        && (who.undeclared ? profile.undeclared : Boolean(profile.major) && majorsMatch(who.major, profile.major));
    // The list can name a major without saying which school it is in, such as Chemistry.
    const known = Object.values(programs).flat();
    const unplaced = new Set(course.tiers.flat().filter(rule => rule.major && !rule.school
        && !known.some(name => majorsMatch(name, rule.major))).map(rule => rule.major));
    const rows = new Map();
    /** @type {Map<string, string[]>} Every group in a school, to tell when all of them match. */
    const members = new Map();
    for (const [school, majors] of [...Object.entries(programs), ...unplaced.size ? [['', [...unplaced]]] : []]) {
        for (const name of majors) {
            const undeclared = name === 'Undeclared';
            const who = { school, major: undeclared ? null : name, undeclared };
            const found = vectors(who);
            if (!found) continue;
            const group = undeclared ? UNDECLARED : name;
            members.set(school, [...members.get(school) ?? [], group]);
            if (!Object.values(found).flat().some(Boolean)) continue;
            const key = JSON.stringify(found);
            const row = rows.get(key) ?? { ...found, groups: new Map(), yours: false };
            row.groups.set(school, [...row.groups.get(school) ?? [], group]);
            row.yours ||= isReader(who);
            rows.set(key, row);
        }
    }
    const result = [...rows.values()];
    const yours = result.findIndex(row => row.yours);
    return { rows: result, members, yours: yours < 0 ? null : yours };
}

/**
 * One course's priority list as groups of students with the same rounds. Null when it has no rules.
 * @param {any} current The term's priorities with the course's own entry as `course`.
 */
export function priorityGrid(current, profile = null) {
    if (!current.course?.tiers?.some(tier => tier.length)) return null;
    const rounds = roundsByYear(current.course, matchingRules(current.aliases));
    return groupRows(current, profile, who => ({ rounds: rounds(who) }));
}

/**
 * The same student in another term's list for one course: majors move between schools, and a
 * list can still use a school's former names. Null when those former names give undeclared
 * students different slots, so there is no one answer.
 * @param {any} profile @param {any} term The term's priorities with the course's own entry as `course`.
 */
export function profileInTerm(profile, { programs = {}, aliases, course }) {
    if (!profile) return profile;
    const { majorsMatch, schoolName } = priorityNames(aliases);
    if (!profile.major) {
        const named = new Set(course?.tiers.flat().filter(rule => !rule.major).map(rule => rule.school));
        if (named.has(profile.school)) return profile;
        const rounds = roundsByYear(course, matchingRules(aliases));
        const former = Object.entries(aliases?.schools ?? {})
            .filter(([school, majors]) => named.has(school) && Object.values(majors).includes(profile.school))
            .map(([school]) => ({ ...profile, school }));
        if (!former.length) return profile;
        return new Set(former.map(who => `${rounds(who)}`)).size === 1 ? former[0] : null;
    }
    const schools = new Set(Object.entries(programs)
        .filter(([, majors]) => majors.some(name => majorsMatch(name, profile.major)))
        .map(([school]) => schoolName(school, profile.major)));
    return schools.size === 1 ? { ...profile, school: [...schools][0] } : profile;
}

/** Name the students in several rows: a whole school once, nearly a whole one by who is left out. */
function groupNames(rows, members) {
    const named = new Map();
    for (const { groups } of rows) for (const [school, names] of groups) {
        named.set(school, [...named.get(school) ?? [], ...names]);
    }
    const whole = school => named.get(school)?.length === members.get(school).length;
    if (members.size > 1 && [...members.keys()].every(whole)) return 'Everyone';
    const short = name => MAJOR_CODES[name] ?? name;
    return [...members.keys()].filter(school => named.has(school)).map(school => {
        const names = named.get(school);
        if (school && names.length > 1 && whole(school)) return schoolLabel(school);
        const missing = members.get(school).filter(name => !names.includes(name));
        if (school && missing.length < names.length - 1) {
            return `${schoolLabel(school)} (except ${missing.map(short).sort().join(', ')})`;
        }
        return names.map(name => name === UNDECLARED ? `Undeclared ${schoolLabel(school)}` : short(name)).sort().join(', ');
    }).join(', ');
}

/** Name neighbouring years, listed oldest first: Y4+, Y3, Y1–Y2. */
function yearsLabel(years) {
    const [first, last] = [years[0], years.at(-1)];
    if (years.length === PRIORITY_GRID_YEARS.length) return 'All years';
    if (first === 5) return `Y${last}+`;
    return first === last ? `Y${first}` : `Y${last}–Y${first}`;
}

/** One line per run of neighbouring years, oldest first, in which the same rows match. */
function yearLines({ rows, yours }, profile, matches, name) {
    const lines = [];
    let run = null;
    for (const [column, year] of PRIORITY_GRID_YEARS.entries()) {
        const found = rows.filter(row => matches(row, column));
        const same = run && found.length === run.rows.length && found.every(row => run.rows.includes(row));
        if (same) run.years.push(year);
        else {
            run = { rows: found, years: [year] };
            if (found.length) lines.push(run);
        }
    }
    const readerYear = profile && yours !== null ? Math.min(profile.year, 5) : null;
    return lines.map(line => ({
        years: yearsLabel(line.years), who: name(line.rows),
        yours: line.years.includes(readerYear) && line.rows.includes(rows[yours]),
    }));
}

/**
 * Who registers first: each round, and in it the years and groups whose first round it is, in
 * the order their slots open. `complete` is false when some students have no slot at all.
 * @param {any} grid @param {any} profile
 */
export function registrationOrder(grid, profile = null) {
    const name = rows => groupNames(rows, grid.members);
    const rounds = [1, 2, 3].map(round => ({
        label: `P${round}`, lines: yearLines(grid, profile, (row, column) => row.rounds[column] === round, name),
    })).filter(({ lines }) => lines.length);
    return { rounds, complete: name(grid.rows) === 'Everyone' && grid.rows.every(row => row.rounds.every(Boolean)) };
}

/**
 * How demand moved between two terms: who registers earlier, later, for the first time or no longer.
 * @param {any} changes @param {any} profile
 */
export function priorityMoves(changes, profile = null) {
    /** @type {[string, (from: number | null, to: number | null) => boolean][]} */
    const kinds = [
        ['Earlier', (from, to) => Boolean(from && to && to < from)], ['Later', (from, to) => Boolean(from && to && to > from)],
        ['Added', (from, to) => !from && Boolean(to)], ['Removed', (from, to) => Boolean(from) && !to],
    ];
    return kinds.map(([label, isKind]) => ({
        label, lines: yearLines(changes, profile, (row, column) => isKind(row.oldRounds[column], row.rounds[column]),
            rows => groupNames(rows, changes.members)),
    })).filter(({ lines }) => lines.length);
}

/**
 * Both terms' rounds for every current major and undeclared group, each looked up under the
 * school it had in that term.
 * @param {any} current @param {any} previous Priorities with the course's own entry as `course`.
 */
export function priorityChanges(current, previous, profile = null) {
    const now = roundsByYear(current.course, matchingRules(current.aliases));
    const then = roundsByYear(previous.course, matchingRules(previous.aliases));
    const grid = groupRows(current, profile, who => {
        // A new school has no undeclared group to compare with.
        if (who.undeclared && !Object.hasOwn(previous.programs, who.school)) return null;
        const whoThen = profileInTerm(who, previous);
        return whoThen && { rounds: now(who), oldRounds: then(whoThen) };
    });
    return { ...grid, changed: grid.rows.some(row => row.rounds.some((round, index) => round !== row.oldRounds[index])) };
}
