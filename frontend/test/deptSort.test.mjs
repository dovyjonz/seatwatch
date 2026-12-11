import assert from 'node:assert/strict';
import test from 'node:test';
import { departmentFill, departmentGain, sortDepartments } from '../src/model/deptSort.mjs';

const departments = Object.freeze({
    PHIL: { enrolled: 18, capacity: 36, atDayStart: 20 },
    MATH: { enrolled: 500, capacity: 999, atDayStart: 495 },
    ECON: { enrolled: 19, capacity: 38, atDayStart: 14 },
    CSCI: { enrolled: 5, capacity: 0, atDayStart: null },
    BIOL: { enrolled: 8, capacity: 10, atDayStart: 0 },
    ANT: { enrolled: 2, capacity: 5, atDayStart: 2 },
    ACCT: { enrolled: 1, capacity: 2, atDayStart: null },
});

test('sorts department codes alphabetically without altering the summary', () => {
    assert.deepEqual(sortDepartments(departments, 'az'), ['ACCT', 'ANT', 'BIOL', 'CSCI', 'ECON', 'MATH', 'PHIL']);
    assert.equal(Object.keys(departments)[0], 'PHIL');
});

test('sorts by exact fill ratio descending and alphabetizes ties', () => {
    assert.deepEqual(sortDepartments(departments, 'fill'), ['BIOL', 'MATH', 'ACCT', 'ECON', 'PHIL', 'ANT', 'CSCI']);
    assert.equal(departmentFill(departments.CSCI), 0);
});

test('sorts by signed seat gain with missing day baselines last', () => {
    assert.deepEqual(sortDepartments(departments, 'since'), ['BIOL', 'ECON', 'MATH', 'ANT', 'PHIL', 'ACCT', 'CSCI']);
    assert.equal(departmentGain(departments.BIOL), 8);
    assert.equal(departmentGain(departments.PHIL), -2);
    assert.equal(departmentGain(departments.CSCI), null);
});

test('sorts tiles by latest trend sample and full sections', () => {
    const tiles = {
        ANT: { ...departments.ANT, spark: [75, 25], fullSections: 2 },
        BIOL: { ...departments.BIOL, spark: [], fullSections: 5 },
        MATH: { ...departments.MATH, spark: [50], fullSections: 2 },
    };
    assert.deepEqual(sortDepartments(tiles, 'trend'), ['MATH', 'ANT', 'BIOL']);
    assert.deepEqual(sortDepartments(tiles, 'full'), ['BIOL', 'ANT', 'MATH']);
});
