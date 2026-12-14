import assert from 'node:assert/strict';
import test from 'node:test';
import {
    courseChoices, courseLevelOptions, filterCourses, pageCourses, parseCoursesState,
    serializeCoursesState, setCourseChoices, switchCoursesTerm,
} from '../src/model/coursesFilter.mjs';

const defaults = parseCoursesState('');
const courses = [
    { code: 'PHIL 210', department: 'PHIL', title: 'Éthics', instructors: ['Anya Gómez'],
        level: 200, left: 0, enrolled: 20, atSlotStart: 3, fullBy: 1 },
    { code: 'CSCI 600', department: 'CSCI', title: 'Computer Systems', instructors: ['A. Kim'],
        level: 600, left: 3, enrolled: 27, atSlotStart: 25, fullBy: -1 },
    { code: 'CSCI 501', department: 'CSCI', title: 'Algorithms', instructors: ['Anya Gómez'],
        level: 500, left: 4, enrolled: 26, atSlotStart: 26, fullBy: -1 },
    { code: 'CSCI 101', department: 'CSCI', title: 'Introduction to Programming', instructors: [],
        level: 100, left: 0, enrolled: 30, atSlotStart: null, fullBy: 0 },
];

function codes(state, termState = 'live') {
    return filterCourses(courses, { ...defaults, ...state }, termState).map(row => row.code);
}

test('filters normalized substrings in codes, titles and instructors', () => {
    assert.deepEqual(codes({ q: 'csci   50' }), ['CSCI 501']);
    assert.deepEqual(codes({ q: 'THICS' }), ['PHIL 210']);
    assert.deepEqual(codes({ q: 'omez' }), ['CSCI 501', 'PHIL 210']);
    assert.deepEqual(codes({ q: 'CSCI 999' }), []);
    assert.deepEqual(codes({ q: 'phli' }), []);
});

test('combines department, level and seats filters', () => {
    assert.deepEqual(codes({ d: 'CSCI', level: 500, seats: true }), ['CSCI 501', 'CSCI 600']);
    assert.deepEqual(codes({ d: 'CSCI', level: 200 }), []);
    assert.deepEqual(codes({ level: 200 }), ['PHIL 210']);
    assert.deepEqual(codes({ seats: true }), ['CSCI 501', 'CSCI 600']);
});

test('Level Any clears all selected levels and drops the level parameter', () => {
    const [any] = courseLevelOptions;
    assert.deepEqual(any, ['', 'Any']);
    const selected = { ...defaults, ...setCourseChoices(defaults, 'level', ['100', '500']) };
    const reset = { ...selected, ...setCourseChoices(selected, 'level', []) };
    assert.deepEqual(courseChoices(reset, 'level'), []);
    assert.equal(serializeCoursesState(reset, '?level=100&level=500').has('level'), false);
    assert.deepEqual(codes(reset), codes({}));
});

test('Counts as keeps courses with that handbook tag and applies the other filters', () => {
    const handbook = {
        tags: ['Tech elective', 'Major req'],
        courses: { 'CSCI 501': [0], 'CSCI 600': [1], 'PHIL 210': [0] },
    };
    const state = parseCoursesState('?tag=Tech+elective&seats=1');
    assert.deepEqual(
        filterCourses(courses, state, 'live', () => false, handbook).map(course => course.code),
        ['CSCI 501'],
    );
});

test('sorts course, left, slot gain and Full by, keeping unknown values last', () => {
    assert.deepEqual(codes({}), ['CSCI 101', 'CSCI 501', 'CSCI 600', 'PHIL 210']);
    assert.deepEqual(codes({ sort: 'left' }), ['CSCI 501', 'CSCI 600', 'CSCI 101', 'PHIL 210']);
    assert.deepEqual(codes({ sort: 'gain' }), ['PHIL 210', 'CSCI 600', 'CSCI 501', 'CSCI 101']);
    assert.deepEqual(codes({ sort: 'gain' }, 'ended'), ['CSCI 101', 'PHIL 210', 'CSCI 501', 'CSCI 600']);
    assert.deepEqual(codes({ sort: 'gain' }, 'before'), codes({}));
});

test('reverses and persists sorts for the additional table columns before pagination', () => {
    const items = courses.map((course, index) => ({
        ...course, capacity: 30, sections: Array.from({ length: index + 1 }, () => ['1L', 'L', 1, 10]), spark: index ? [10, index * 10] : [],
    }));
    const isWatched = code => code === 'PHIL 210';
    const expected = {
        '-sections': 'CSCI 101', '-trend': 'CSCI 101', '-professors': 'CSCI 501',
        '-status': 'CSCI 101', '-watch': 'PHIL 210', '-code': 'PHIL 210', '-gain': 'CSCI 501',
    };
    for (const [sort, first] of Object.entries(expected)) {
        const state = parseCoursesState(serializeCoursesState({ ...defaults, sort }));
        assert.equal(state.sort, sort);
        const rows = filterCourses(items, state, 'live', isWatched);
        assert.equal(pageCourses(rows, state, 1).groups[0].rows[0].code, first);
    }
    assert.equal(filterCourses(items, { ...defaults, sort: '-trend' }, 'live').at(-1).code, 'PHIL 210');
});

test('changing term resets the gain column sort and preserves other filters and sorts', () => {
    const state = { ...defaults, q: 'math', d: 'MATH', level: 100, seats: true, sort: 'gain' };
    assert.equal(switchCoursesTerm(state, ''), state);
    const changed = switchCoursesTerm(state, 'fall-2025');
    assert.deepEqual(changed, { ...state, term: 'fall-2025', sort: 'code' });
    assert.equal(switchCoursesTerm({ ...changed, sort: 'left' }, '').sort, 'left');
});

test('pages by 60 courses, grouping only the All courses code sort', () => {
    const rows = Array.from({ length: 125 }, (_, index) => ({
        code: `TEST ${index}`, department: index < 58 ? 'A' : 'B',
    }));
    const first = pageCourses(rows, defaults);
    assert.equal(first.more, 60);
    assert.deepEqual(first.groups.map(group => [group.department, group.rows.length]), [['A', 58], ['B', 2]]);
    assert.equal(pageCourses(rows, defaults, 120).more, 5);
    assert.equal(pageCourses(rows, defaults, 180).more, 0);
    for (const state of [{ ...defaults, sort: 'left' }, { ...defaults, d: 'A' }]) {
        assert.deepEqual(pageCourses(rows, state).groups, [{ department: '', rows: rows.slice(0, 60) }]);
    }
});

test('round-trips the URL and handles omitted or invalid controls', () => {
    const state = {
        d: 'CSCI', q: ' x & ß/4 ', level: 500, seats: true, sort: 'gain', term: 'fall-2025', slot: 'p2', likely: true,
        tag: 'Tech elective', tagProgram: '2025|Computer Science',
    };
    const params = serializeCoursesState(state, '?other=1&d=ANT&q=old&seats=0');
    assert.equal(params.get('other'), '1');
    assert.equal(params.get('seats'), '1');
    assert.equal(params.get('likely'), '1');
    assert.deepEqual(parseCoursesState(params), state);
    assert.deepEqual(parseCoursesState('?level=501&sort=title&seats=yes'), defaults);
    assert.deepEqual(parseCoursesState('?d=csci'), { ...defaults, d: 'CSCI' });
    assert.equal(serializeCoursesState(defaults, params).toString(), 'other=1');
});

test('live course sort uses seats-left movement, including capacity changes', () => {
    const rows = courses.map((course, index) => ({
        ...course, seatsLeftDelta: [1, 4, -3, null][index],
    }));
    const state = { ...defaults, sort: 'gain' };
    const sorted = filterCourses(rows, state, 'live');
    assert.deepEqual(sorted.map(course => course.code), ['CSCI 600', 'PHIL 210', 'CSCI 501', 'CSCI 101']);
});
