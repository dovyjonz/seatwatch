import { toInstant } from './slots.mjs';
import { seatStatus } from './status.mjs';

const courseLevels = [0, 100, 200, 300, 400, 500];
/** @type {[value: string, label: string][]} */
export const courseLevelOptions = courseLevels.map(level =>
    level === 0 ? ['', 'Any'] : [String(level), level === 500 ? '500+' : String(level)]);
export const COURSE_PAGE_SIZE = 60;

const defaults = {
    d: '', q: '', level: 0, seats: false, sort: 'code', term: '', slot: '', likely: false, tag: '', tagProgram: '',
};
const sorts = ['code', 'sections', 'trend', 'professors', 'left', 'slot', 'gain', 'status', 'watch'];
const byCode = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// Match the normalization in courseSearch.mjs. Its fuzzy search is for the legacy grid.
function normalize(text) {
    return String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '')
        .toLowerCase().replace(/\s+/g, ' ').trim();
}

export function parseCoursesState(search) {
    const params = new URLSearchParams(search);
    const level = Number(params.get('level'));
    const sort = params.get('sort');
    const slot = params.get('slot');
    return {
        d: params.get('d')?.trim().toUpperCase() ?? defaults.d,
        q: params.get('q') ?? defaults.q,
        level: courseLevels.includes(level) ? level : defaults.level,
        seats: params.get('seats') === '1',
        sort: sorts.includes(sort?.replace(/^-/, '')) ? sort : defaults.sort,
        term: params.get('term') ?? defaults.term,
        slot: ['open', 'p1', 'p2', 'p3'].includes(slot) ? slot : defaults.slot,
        likely: params.get('likely') === '1',
        tag: params.get('tag') ?? defaults.tag,
        tagProgram: params.get('tagProgram') ?? defaults.tagProgram,
    };
}

export function serializeCoursesState(state, search = '') {
    const params = new URLSearchParams(search);
    for (const [key, fallback] of Object.entries(defaults)) {
        params.delete(key);
        if ((state[key] ?? fallback) !== fallback) params.set(key, typeof fallback === 'boolean' ? '1' : String(state[key]));
    }
    return params;
}

export function switchCoursesTerm(state, term) {
    if (state.term === term) return state;
    return { ...state, term, sort: state.sort.replace(/^-/, '') === 'gain' ? 'code' : state.sort };
}

export function courseGain(course) {
    return course.atSlotStart === null ? null : course.enrolled - course.atSlotStart;
}

export function courseSortDirection(sort, termState) {
    const column = sort.replace(/^-/, '');
    const descending = column === 'left' || (column === 'gain' && termState !== 'ended');
    return descending !== sort.startsWith('-') ? 'descending' : 'ascending';
}

function matchesSlotFilter(registration, filter) {
    if (!filter) return true;
    if (filter === 'open') return registration?.status !== 'notListed';
    return registration?.status === 'round' && registration.round <= (filter === 'p1' ? 1 : filter === 'p2' ? 2 : 3);
}

export function courseChoices(state, key) {
    const extra = state.multiple?.[key] ?? [];
    const first = state[key] ? [String(state[key])] : [];
    const likely = key === 'verdict' && state.likely ? ['likely open'] : [];
    return [...new Set([...likely, ...first, ...extra])];
}

export function setCourseChoices(state, key, values) {
    const [first = '', ...more] = values;
    const multiple = { ...state.multiple, [key]: more };
    if (key === 'verdict') {
        const likely = values.includes('likely open');
        const others = values.filter(value => value !== 'likely open');
        return { likely, verdict: others[0] ?? '', multiple: { ...multiple, verdict: others.slice(1) } };
    }
    return { [key]: key === 'level' ? Number(first) : first, multiple };
}

/**
 * @param {(code: string) => boolean} [isWatched]
 * @param {import('./handbookTags.mjs').ProgramTags | null} [handbook]
 */
export function filterCourses(courses, state, termState, isWatched = () => false, handbook = null) {
    const query = normalize(state.q);
    const levels = courseChoices(state, 'level').map(Number);
    const slots = courseChoices(state, 'slot');
    const verdicts = courseChoices(state, 'verdict');
    const tags = courseChoices(state, 'tag');
    const tagIndexes = tags.map(tag => handbook?.tags.indexOf(tag) ?? -1);
    const rows = courses.filter(course =>
        (!state.d || course.department === state.d)
        && (!levels.length || levels.some(level => level === 500 ? course.level >= 500 : course.level === level))
        && (!state.seats || course.left > 0)
        && (!slots.length || slots.some(slot => matchesSlotFilter(course.registration, slot)))
        && (!verdicts.length || verdicts.includes(course.verdict))
        && (!tags.length || tagIndexes.some(index => handbook?.courses[course.code]?.includes(index)))
        && (!query || normalize([course.code, course.title, ...course.instructors].join(' ')).includes(query)),
    );

    const column = state.sort.replace(/^-/, '');
    const factor = courseSortDirection(state.sort, termState) === 'ascending' ? 1 : -1;
    function sortValue(course) {
        switch (column) {
            case 'code': return course.code;
            case 'sections': return course.sections.filter(([, , enrolled, capacity]) => enrolled < capacity).length;
            case 'trend': return course.spark.findLast(value => value !== null);
            case 'professors': return course.instructors.join(', ');
            case 'left': return course.left;
            case 'slot': return course.registration?.slot ? toInstant(course.registration.slot.time)
                : course.registration?.round
                ?? ({ permission: 4, notListed: 5, unknown: 6 }[course.registration?.status]);
            case 'gain': return termState === 'before' ? undefined
                : termState === 'ended' ? (course.fullBy >= 0 ? course.fullBy : undefined) : (Object.hasOwn(course, 'seatsLeftDelta') ? course.seatsLeftDelta : courseGain(course)) ?? undefined;
            case 'status': return seatStatus(course.left, course.capacity).text;
            case 'watch': return Number(isWatched(course.code));
            default: return undefined;
        }
    }

    return rows.sort((a, b) => {
        const left = sortValue(a);
        const right = sortValue(b);
        const compare = left === undefined || right === undefined ? Number(left === undefined) - Number(right === undefined)
            : factor * (typeof left === 'string' ? byCode.compare(left, right) : left - right);
        return compare || byCode.compare(a.code, b.code);
    });
}

export function pageCourses(rows, state, shown = COURSE_PAGE_SIZE) {
    const groups = [];
    for (const row of rows.slice(0, shown)) {
        const department = state.sort.replace(/^-/, '') === 'code' && !state.d ? row.department : '';
        let group = groups.at(-1);
        if (!group || group.department !== department) {
            group = { department, rows: [] };
            groups.push(group);
        }
        group.rows.push(row);
    }
    return { groups, more: Math.min(COURSE_PAGE_SIZE, Math.max(0, rows.length - shown)) };
}
