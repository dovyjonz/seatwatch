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

const roundsByYear = (course, matchesRule) => who => PRIORITY_GRID_YEARS.map(year => {
    const index = firstTier(course, matchesRule, { ...who, year });
    return index < 0 ? null : Math.min(index + 1, 3);
});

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
    const vector = roundsByYear(course, matchesRule);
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

/** Name the groups of several change rows: a whole school once, and nearly a whole one by who is left out. */
function groupNames(rows, members) {
    const named = new Map();
    for (const { groups } of rows) for (const [school, names] of groups) {
        named.set(school, [...named.get(school) ?? [], ...names]);
    }
    const labels = [...members.keys()].filter(school => named.has(school)).map(school => {
        const names = named.get(school);
        const missing = members.get(school).filter(name => !names.includes(name));
        if (!school || names.length < 2) return names.join(', ');
        if (!missing.length) return schoolLabel(school);
        return missing.length < names.length - 1
            ? `${schoolLabel(school)} (except ${missing.join(', ')})` : names.join(', ');
    });
    const whole = [...members.keys()].every(school => named.get(school)?.length === members.get(school).length);
    return whole && members.size > 1 ? 'Everyone' : labels.join(', ');
}

/** Name the cohorts of several grid rows: a school once when all its rows are there. */
function cohortNames(rows, grid, programs) {
    const isWhole = ({ major, undeclared }) => !major && !undeclared;
    const cohorts = rows.flatMap(row => row.cohorts);
    const all = grid.rows.flatMap(row => row.cohorts);
    const complete = new Set(cohorts.filter(cohort => isWhole(cohort)
        && all.every(other => other.school !== cohort.school || cohorts.includes(other))).map(({ school }) => school));
    const schools = Object.keys(programs);
    if (cohorts.length === all.length && (complete.has(null)
        || schools.length > 1 && schools.every(school => complete.has(school)))) return 'Everyone';
    const names = cohorts.filter(cohort => isWhole(cohort) || !complete.has(cohort.school)).map(cohort => {
        const { school, major, undeclared } = cohort;
        if (major) return major;
        if (undeclared) return `Undeclared ${schoolLabel(school)}`;
        if (school === null) return 'Everyone else';
        return complete.has(school) ? schoolLabel(school) : `Other ${schoolLabel(school)}`;
    });
    // "Other SSH" reads best after the SSH majors it leaves out.
    const rank = name => name === 'Everyone else' ? 2 : name.startsWith('Other ') ? 1 : 0;
    return names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).join(', ');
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
export function registrationOrder(grid, programs = {}, profile = null) {
    const name = rows => cohortNames(rows, grid, programs);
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
 * school it had in that term. Groups with the same rounds share a row, and a school whose
 * groups all match is named once.
 * @param {any} current @param {any} previous Priorities with the course's own entry as `course`.
 */
export function priorityChanges(current, previous, profile = null) {
    const { majorsMatch, schoolName } = priorityNames(current.aliases);
    const now = roundsByYear(current.course, matchingRules(current.aliases));
    const then = roundsByYear(previous.course, matchingRules(previous.aliases));
    const rows = new Map();
    /** @type {Map<string, string[]>} Every group in a school, to tell when all of them moved together. */
    const members = new Map();
    const isReader = who => Boolean(profile?.school) && schoolName(who.school, who.major) === schoolName(profile.school, profile.major)
        && (who.undeclared ? profile.undeclared : Boolean(profile.major) && majorsMatch(who.major, profile.major));
    // The list can name a major without saying which school it is in, such as Chemistry.
    const known = Object.values(current.programs).flat();
    const unplaced = new Set(current.course.tiers.flat().filter(rule => rule.major && !rule.school
        && !known.some(name => majorsMatch(name, rule.major))).map(rule => rule.major));
    for (const [school, majors] of [...Object.entries(current.programs), ['', [...unplaced]]]) {
        for (const name of majors) {
            const undeclared = name === 'Undeclared';
            // A new school has no undeclared group to compare with.
            if (undeclared && !Object.hasOwn(previous.programs, school)) continue;
            const who = { school, major: undeclared ? null : name, undeclared };
            const rounds = now(who);
            const whoThen = profileInTerm(who, previous);
            if (!whoThen) continue;
            const oldRounds = then(whoThen);
            const group = undeclared ? `Undeclared ${schoolLabel(school)}` : name;
            members.set(school, [...members.get(school) ?? [], group]);
            if (![...rounds, ...oldRounds].some(Boolean)) continue;
            const key = `${rounds}|${oldRounds}`;
            const row = rows.get(key) ?? { rounds, oldRounds, groups: new Map(), yours: false };
            row.groups.set(school, [...row.groups.get(school) ?? [], group]);
            row.yours ||= isReader(who);
            rows.set(key, row);
        }
    }
    const isChanged = row => row.rounds.some((round, index) => round !== row.oldRounds[index]);
    const result = [...rows.values()].map(row => ({ ...row, label: groupNames([row], members) })).sort((a, b) => Number(isChanged(b)) - Number(isChanged(a)) || a.label.localeCompare(b.label));
    const yours = result.findIndex(row => row.yours);
    return { rows: result, members, yours: yours < 0 ? null : yours, changed: result.some(isChanged) };
}
