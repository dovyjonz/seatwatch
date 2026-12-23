import assert from 'node:assert/strict';
import test from 'node:test';

import { browserWatches, createWatchStore, removeBrowserWatches, watchState } from '../src/model/watchStore.mjs';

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

const activeSemester = 'Fall 2026';
const current = { ...summary, semester: activeSemester };
const target = (id, course, section = '', semester = activeSemester) => ({ id, course, section, semester });

function watchApi(initial, fail = () => false) {
    let watches = initial;
    const calls = [];
    return {
        calls,
        async request(method, path, body) {
            calls.push([method, path, body]);
            if (fail(path)) throw new Error('Couldn’t update your watches. Try again.');
            if (method === 'POST') watches = [...watches, target(body.section || 'added', body.course, body.section)];
            if (method === 'DELETE') {
                const id = decodeURIComponent(path.slice('/watches/'.length));
                watches = watches.filter(watch => watch.id !== id);
            }
            return { semester: activeSemester, watches };
        },
    };
}

test('Mini App watches group course and section targets and remove all their IDs', async () => {
    const sectionForecast = {
        ...target('phil/1L', 'PHIL 210', '1L'),
        verdict: 'likely full',
        slot: 'P2 Y3',
        fillsBy: 'P2 Y4+',
    };
    const { request, calls } = watchApi([
        sectionForecast,
        target('phil/2L', 'PHIL 210', '2L'),
        target('phil', 'PHIL 210'),
        target('math', 'MATH 161'),
        target('old', 'PHIL 210', '1L', 'Spring 2026'),
    ]);
    const storage = memoryStorage({ courseBookmarks: '["WCS 200"]' });
    const store = createWatchStore(current, { request, storage });
    const ready = new Promise(resolve => store.subscribe(resolve));
    assert.equal(store.loaded, false);
    await ready;
    assert.deepEqual(store.list(), ['MATH 161', 'PHIL 210']);
    assert.deepEqual(store.details('PHIL 210'), { count: 3, sections: ['1L', '2L'], forecasts: [sectionForecast] });
    assert.equal(store.has('PHIL 210'), true);
    assert.equal(store.has('WCS 200'), false);
    assert.equal(await store.add('PHIL 210'), false);
    assert.equal(await store.remove('PHIL 210'), true);
    assert.deepEqual(store.list(), ['MATH 161']);
    assert.equal(await store.add('WCS 200'), true);
    assert.equal(storage.getItem('courseBookmarks'), '["WCS 200"]');
    assert.deepEqual(calls, [
        ['GET', '/watches', undefined],
        ['DELETE', '/watches/phil%2F1L', undefined],
        ['DELETE', '/watches/phil%2F2L', undefined],
        ['DELETE', '/watches/phil', undefined],
        ['POST', '/watches', { semester: activeSemester, course: 'WCS 200' }],
    ]);
});

test('browser course and section targets coexist, persist and stay in their term', () => {
    const storage = memoryStorage({ courseBookmarks: '["PHIL 210"]' });
    const store = createWatchStore(current, { storage });
    assert.equal(store.hasTarget('PHIL 210'), true);
    assert.equal(store.add('PHIL 210', '1L'), true);
    assert.equal(store.add('PHIL 210', '1L'), false);
    assert.equal(store.add('NOPE 100', '1L'), false);
    assert.equal(store.add('MATH 161', '2L'), true);
    assert.equal(store.add('MATH 161'), true);
    assert.equal(store.add('MATH 161', '2L'), true);
    assert.deepEqual(store.list(), ['MATH 161', 'PHIL 210']);
    assert.deepEqual(store.details('PHIL 210'), { count: 2, sections: ['1L'], forecasts: [] });

    const older = createWatchStore({ ...current, semester: 'Spring 2026' }, { storage });
    assert.deepEqual(older.list(), ['PHIL 210']);
    assert.equal(older.hasTarget('PHIL 210', '1L'), false);
    assert.equal(older.add('PHIL 210', '1L'), true);

    const reloaded = createWatchStore(current, { storage });
    assert.equal(reloaded.remove('MATH 161', ''), true);
    assert.equal(reloaded.hasTarget('MATH 161'), false);
    assert.equal(reloaded.has('MATH 161'), true);
    assert.equal(reloaded.remove('PHIL 210', '1L'), true);
    assert.equal(reloaded.hasTarget('PHIL 210'), true);
    older.refresh();
    assert.equal(older.hasTarget('PHIL 210', '1L'), true);
});

test('Mini App mutates exact section targets and deduplicates queued requests', async () => {
    const { request, calls } = watchApi([target('phil', 'PHIL 210'), target('2L', 'PHIL 210', '2L')]);
    const store = createWatchStore(current, { request });
    const first = store.add('PHIL 210', '1L');
    const duplicate = store.add('PHIL 210', '1L');
    assert.equal(await first, true);
    assert.equal(await duplicate, false);
    assert.equal(await store.remove('PHIL 210', '1L'), true);
    assert.equal(store.hasTarget('PHIL 210'), true);
    assert.equal(store.hasTarget('PHIL 210', '2L'), true);
    assert.equal(await store.remove('PHIL 210', ''), true);
    assert.deepEqual(store.details('PHIL 210'), { count: 1, sections: ['2L'], forecasts: [] });
    assert.deepEqual(calls, [
        ['GET', '/watches', undefined],
        ['POST', '/watches', { semester: activeSemester, course: 'PHIL 210', section: '1L' }],
        ['DELETE', '/watches/1L', undefined],
        ['DELETE', '/watches/phil', undefined],
    ]);
});

test('Mini App reports its active semester on other terms and never writes there', async () => {
    const { request, calls } = watchApi([target('phil', 'PHIL 210')]);
    const store = createWatchStore({ ...summary, semester: 'Spring 2026' }, { request });
    assert.equal(await store.add('PHIL 210'), false);
    assert.equal(await store.remove('PHIL 210'), false);
    assert.equal(store.activeSemester, activeSemester);
    assert.equal(store.canWatch('PHIL 210'), false);
    assert.deepEqual(store.list(), []);
    assert.deepEqual(calls, [['GET', '/watches', undefined]]);
});

test('Mini App retains confirmed state after a partial removal and can retry', async () => {
    let allowSecond = false;
    const { request, calls } = watchApi([
        target('first', 'PHIL 210', '1L'),
        target('second', 'PHIL 210', '2L'),
    ], path => path === '/watches/second' && !allowSecond);
    const failures = [];
    const store = createWatchStore(current, { request, reportError: error => failures.push(error) });
    assert.equal(await store.remove('PHIL 210'), false);
    assert.deepEqual(store.details('PHIL 210'), { count: 1, sections: ['2L'], forecasts: [] });
    assert.deepEqual(failures, ['Couldn’t update your watches. Try again.']);
    allowSecond = true;
    assert.equal(await store.remove('PHIL 210'), true);
    assert.deepEqual(store.list(), []);
    assert.equal(store.error, '');
    assert.deepEqual(calls.map(([, path]) => path), [
        '/watches', '/watches/first', '/watches/second', '/watches/second',
    ]);
});

test('adding a course watch leaves no section watch for that course', () => {
    const storage = memoryStorage();
    const store = createWatchStore(current, { storage });
    store.add('MATH 161', '1L');
    store.add('MATH 161', '2L');
    store.add('PHIL 210', '1L');
    assert.deepEqual(watchState(store, 'MATH 161'), { state: 'sections', sections: ['1L', '2L'] });
    assert.deepEqual(watchState(store, 'WCS 200'), { state: 'none', sections: [] });
    assert.equal(store.add('MATH 161'), true);
    assert.deepEqual(watchState(store, 'MATH 161'), { state: 'course', sections: [] });
    assert.deepEqual(store.details('MATH 161'), { count: 1, sections: [], forecasts: [] });
    assert.deepEqual(watchState(store, 'PHIL 210'), { state: 'sections', sections: ['1L'] });
    const saved = JSON.parse(storage.getItem('courseBookmarks'));
    assert.deepEqual(saved.filter(entry => entry.course === 'MATH 161'),
        [{ semester: activeSemester, course: 'MATH 161', section: '' }]);
});

test('stored course and section watches together read as a course watch', () => {
    const storage = memoryStorage({ courseBookmarks: JSON.stringify([
        { semester: activeSemester, course: 'MATH 161', section: '' },
        { semester: activeSemester, course: 'MATH 161', section: '1L' },
    ]) });
    assert.equal(watchState(createWatchStore(current, { storage }), 'MATH 161').state, 'course');
});

test('connecting sends every browser watch and removes only the ones that moved', () => {
    const other = { semester: 'Spring 2026', course: 'PHIL 210', section: '' };
    const storage = memoryStorage({
        courseBookmarks: JSON.stringify(['WCS 200', other, { semester: activeSemester, course: 'MATH 161', section: '1L' }]),
    });
    assert.deepEqual(browserWatches({ storage }), [
        { course: 'WCS 200', section: '' }, other, { semester: activeSemester, course: 'MATH 161', section: '1L' },
    ]);
    removeBrowserWatches(activeSemester, { storage });
    assert.deepEqual(browserWatches({ storage }), [other]);
});

test('a connected browser reads its saved list and locks it while the bot is unreachable', async () => {
    let down = true;
    const api = watchApi([target('b', 'PHIL 210')], () => down);
    const saved = { semester: activeSemester, watches: [target('a', 'MATH 161')], loadedAt: 1000 };
    const store = createWatchStore(current, { request: api.request, saved });
    assert.deepEqual(store.list(), ['MATH 161']);

    assert.equal(await store.refresh(), false);
    assert.equal(store.offline, true);
    assert.equal(store.loadedAt, 1000);
    assert.equal(await store.add('PHIL 210'), false);
    assert.equal(await store.remove('MATH 161'), false);
    assert.equal(store.offline, true);
    assert.deepEqual(store.list(), ['MATH 161']);

    down = false;
    await store.refresh();
    assert.equal(store.offline, false);
    assert.deepEqual(store.list(), ['PHIL 210']);
});

test('a change shows before the bot answers, and is undone if the bot refuses it', async () => {
    let refuse = false;
    const api = watchApi([target('1L', 'PHIL 210', '1L')], () => refuse);
    const store = createWatchStore(current, { request: api.request });
    await store.refresh();

    const added = store.add('MATH 161');
    assert.equal(store.has('MATH 161'), true);
    const stopped = store.remove('MATH 161');
    assert.equal(store.has('MATH 161'), false);
    assert.deepEqual([await added, await stopped], [true, true]);
    assert.deepEqual(store.list(), ['PHIL 210']);

    refuse = true;
    const refused = store.add('PHIL 210');
    assert.deepEqual(watchState(store, 'PHIL 210'), { state: 'course', sections: [] });
    assert.equal(await refused, false);
    assert.deepEqual(watchState(store, 'PHIL 210'), { state: 'sections', sections: ['1L'] });
    assert.equal(store.error, 'Couldn’t update your watches. Try again.');
});
