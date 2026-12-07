import assert from 'node:assert/strict';
import test from 'node:test';
import { departmentFill, departmentGain, sortDepartments } from '../src/model/deptSort.mjs';

const departments = Object.freeze({
    PHIL: { enrolled: 18, capacity: 36, atSlotStart: 20 },
    MATH: { enrolled: 500, capacity: 999, atSlotStart: 495 },
    ECON: { enrolled: 19, capacity: 38, atSlotStart: 14 },
    CSCI: { enrolled: 5, capacity: 0, atSlotStart: null },
    BIOL: { enrolled: 8, capacity: 10, atSlotStart: 0 },
    ANT: { enrolled: 2, capacity: 5, atSlotStart: 2 },
    ACCT: { enrolled: 1, capacity: 2, atSlotStart: null },
});

test('sorts department codes alphabetically without altering the summary', () => {
    assert.deepEqual(sortDepartments(departments, 'az'), ['ACCT', 'ANT', 'BIOL', 'CSCI', 'ECON', 'MATH', 'PHIL']);
    assert.equal(Object.keys(departments)[0], 'PHIL');
});

test('sorts by exact fill ratio descending and alphabetizes ties', () => {
    assert.deepEqual(sortDepartments(departments, 'fill'), ['BIOL', 'MATH', 'ACCT', 'ECON', 'PHIL', 'ANT', 'CSCI']);
    assert.equal(departmentFill(departments.CSCI), 0);
});

test('sorts by signed seat gain with missing slot baselines last', () => {
    assert.deepEqual(sortDepartments(departments, 'since'), ['BIOL', 'ECON', 'MATH', 'ANT', 'PHIL', 'ACCT', 'CSCI']);
    assert.equal(departmentGain(departments.BIOL), 8);
    assert.equal(departmentGain(departments.PHIL), -2);
    assert.equal(departmentGain(departments.CSCI), null);
});
