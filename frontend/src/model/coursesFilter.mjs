export const COURSE_LEVELS = [0, 100, 200, 300, 400, 500];
export const COURSE_PAGE_SIZE = 60;

const defaults = { d: '', q: '', level: 0, seats: false, sort: 'code', term: '' };
const sorts = ['code', 'left', 'gain'];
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
    return {
        d: params.get('d')?.trim().toUpperCase() ?? defaults.d,
        q: params.get('q') ?? defaults.q,
        level: COURSE_LEVELS.includes(level) ? level : defaults.level,
        seats: params.get('seats') === '1',
        sort: sorts.includes(sort) ? sort : defaults.sort,
        term: params.get('term') ?? defaults.term,
    };
}

export function serializeCoursesState(state, search = '') {
    const params = new URLSearchParams(search);
    for (const [key, fallback] of Object.entries(defaults)) {
        params.delete(key);
        if (state[key] !== fallback) params.set(key, key === 'seats' ? '1' : String(state[key]));
    }
    return params;
}

export function switchCoursesTerm(state, term) {
    if (state.term === term) return state;
    return { ...state, term, sort: state.sort === 'gain' ? 'code' : state.sort };
}

export function courseGain(course) {
    return course.atSlotStart === null ? null : course.enrolled - course.atSlotStart;
}

export function filterCourses(courses, state, termState) {
    const query = normalize(state.q);
    const rows = courses.filter(course =>
        (!state.d || course.department === state.d)
        && (!state.level || (state.level === 500 ? course.level >= 500 : course.level === state.level))
        && (!state.seats || course.left > 0)
        && (!query || normalize([course.code, course.title, ...course.instructors].join(' ')).includes(query)),
    );

    function sortValue(course) {
        if (state.sort === 'left') return -course.left;
        if (state.sort !== 'gain' || termState === 'before') return 0;
        if (termState === 'ended') return course.fullBy === -1 ? Infinity : course.fullBy;
        const gain = courseGain(course);
        return gain === null ? Infinity : -gain;
    }

    return rows.sort((a, b) => sortValue(a) - sortValue(b) || byCode.compare(a.code, b.code));
}

export function pageCourses(rows, state, shown = COURSE_PAGE_SIZE) {
    const groups = [];
    for (const row of rows.slice(0, shown)) {
        const department = state.sort === 'code' && !state.d ? row.department : '';
        let group = groups.at(-1);
        if (!group || group.department !== department) {
            group = { department, rows: [] };
            groups.push(group);
        }
        group.rows.push(row);
    }
    return { groups, more: Math.min(COURSE_PAGE_SIZE, Math.max(0, rows.length - shown)) };
}
