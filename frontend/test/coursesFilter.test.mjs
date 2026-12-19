import assert from 'node:assert/strict';
import test from 'node:test';
import { formatCapacityDeltas } from '../src/model/format.mjs';
import {
    courseChoices, courseLevelOptions, filterCourses, pageCourses, parseCoursesState,
    serializeCoursesState, setCourseChoices,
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

test('My slot matches only the selected priority rounds', () => {
    const rows = courses.map((course, index) => ({
        ...course,
        registration: index < 3 ? { status: 'round', round: index + 1 } : { status: 'permission' },
    }));
    const filtered = state => filterCourses(rows, state, 'before').map(row => row.code);
    for (let index = 0; index < 3; index++) {
        assert.deepEqual(filtered(parseCoursesState(`?slot=p${index + 1}`)), [rows[index].code]);
    }
    assert.equal(filtered(defaults).length, rows.length);
    assert.deepEqual(filtered({ ...defaults, ...setCourseChoices(defaults, 'slot', ['p1', 'p3']) }),
        ['CSCI 501', 'PHIL 210']);
});

test('capacity changes preserve increases and cuts even when they offset', () => {
    assert.equal(formatCapacityDeltas([8, -10, 2]), '+10 −10');
    assert.equal(formatCapacityDeltas([10, -5, -1]), '+10 −6');
    assert.equal(formatCapacityDeltas([0, 10, 2]), '+12');
    assert.equal(formatCapacityDeltas([-10, -2]), '−12');
    assert.equal(formatCapacityDeltas([0]), '');
});

test('Counts as keeps courses with that handbook tag and applies the other filters', () => {
    const handbook = {
        tags: [{ id: 'Tech elective' }, { id: 'Major req' }],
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
        d: 'CSCI', q: ' x & ß/4 ', level: 500, seats: true, noSeats: true, sort: 'gain', slot: 'p2', likely: true,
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

test('the No seats filter keeps courses whose every section has capacity 0', () => {
    const rows = [
        { code: 'KOR 101', department: 'KOR', instructors: [], level: 100, left: 0, capacity: 0,
            sections: [['1L', 'L', 0, 0]] },
        { code: 'KAZ 202', department: 'KAZ', instructors: [], level: 200, left: 5, capacity: 20,
            sections: [['1L', 'L', 15, 20], ['11L', 'L', 0, 0]] },
        { code: 'BIOL 110', department: 'BIOL', instructors: [], level: 100, left: 0, capacity: 30,
            sections: [['1L', 'L', 30, 30]] },
    ];
    const pick = state => filterCourses(rows, { ...defaults, ...state }, 'live').map(row => row.code);
    assert.deepEqual(pick({ noSeats: true }), ['KOR 101']);
    // Neither full nor open: "With seats" leaves them out.
    assert.deepEqual(pick({ seats: true }), ['KAZ 202']);
    assert.equal(serializeCoursesState({ ...defaults, noSeats: true }).toString(), 'noSeats=1');
});

test('live course sort uses seats-left movement, including capacity changes', () => {
    const rows = courses.map((course, index) => ({
        ...course, seatsLeftDelta: [1, 4, -3, null][index],
    }));
    const state = { ...defaults, sort: 'gain' };
    const sorted = filterCourses(rows, state, 'live');
    assert.deepEqual(sorted.map(course => course.code), ['CSCI 600', 'PHIL 210', 'CSCI 501', 'CSCI 101']);
});
