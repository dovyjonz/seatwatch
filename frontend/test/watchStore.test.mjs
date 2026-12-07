import assert from 'node:assert/strict';
import test from 'node:test';

import { createWatchStore } from '../src/model/watchStore.mjs';

function memoryStorage(initial = {}) {
    const data = new Map(Object.entries(initial));
    return {
        getItem: key => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, value),
    };
}

const summary = { courses: { 'PHIL 210': {}, 'MATH 161': {}, 'WCS 200': {} } };

test('the list keeps only codes in the current semester, from the existing key', () => {
    const storage = memoryStorage({ courseBookmarks: '["WCS 200","OLD 999","PHIL 210",7]' });
    const store = createWatchStore(summary, { storage });
    assert.deepEqual(store.list(), ['PHIL 210', 'WCS 200']);
    assert.equal(store.has('PHIL 210'), true);
    assert.equal(store.has('OLD 999'), false);
    assert.equal(store.has('MATH 161'), false);
});

test('add and remove write courseBookmarks and keep other semesters\' codes', () => {
    const storage = memoryStorage({ courseBookmarks: '["OLD 999","PHIL 210"]' });
    const store = createWatchStore(summary, { storage });
    assert.equal(store.add('MATH 161'), true);
    assert.equal(store.add('MATH 161'), false);
    assert.equal(store.add('NOPE 100'), false);
    assert.equal(store.remove('PHIL 210'), true);
    assert.equal(store.remove('PHIL 210'), false);
    assert.deepEqual(store.list(), ['MATH 161']);
    assert.deepEqual(JSON.parse(storage.getItem('courseBookmarks')).sort(), ['MATH 161', 'OLD 999']);

    // A new page load reads the same state back.
    assert.deepEqual(createWatchStore(summary, { storage }).list(), ['MATH 161']);
});

test('subscribers hear each change until they unsubscribe', () => {
    const store = createWatchStore(summary, { storage: memoryStorage() });
    const heard = [];
    const unsubscribe = store.subscribe(() => heard.push(store.list()));
    store.add('WCS 200');
    store.add('WCS 200');
    store.add('NOPE 100');
    store.add('PHIL 210');
    store.remove('WCS 200');
    unsubscribe();
    store.remove('PHIL 210');
    assert.deepEqual(heard, [['WCS 200'], ['PHIL 210', 'WCS 200'], ['PHIL 210']]);
});

test('blocked storage leaves an empty, working in-memory list', () => {
    const blocked = {
        getItem() { throw new DOMException('blocked', 'SecurityError'); },
        setItem() { throw new DOMException('blocked', 'SecurityError'); },
    };
    const store = createWatchStore(summary, { storage: blocked });
    assert.deepEqual(store.list(), []);
    assert.equal(store.add('PHIL 210'), true);
    assert.deepEqual(store.list(), ['PHIL 210']);
});
