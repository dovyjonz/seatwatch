import assert from 'node:assert/strict';
import test from 'node:test';

import {
    consumeMiniAppNavigation, markMiniAppNavigation, readMiniAppSession, saveMiniAppSession,
} from '../src/model/miniappSession.mjs';

const key = 'seatwatch.miniapp';

function memoryStorage(initial = null) {
    const data = new Map([[key, initial]]);
    return {
        getItem: name => data.get(name) ?? null,
        setItem: (name, value) => data.set(name, value),
    };
}

test('a Telegram session resumes on a different page without a launch hash', () => {
    const storage = memoryStorage();
    const initial = readMiniAppSession('#tgWebAppData=query%3Dabc%2B%3D%26hash%3Dfake', storage);
    assert.deepEqual(initial, { initData: 'query=abc+=&hash=fake', colorScheme: null });
    saveMiniAppSession({ ...initial, colorScheme: 'dark' }, storage);
    assert.deepEqual(readMiniAppSession('', storage), { ...initial, colorScheme: 'dark' });
    assert.deepEqual(readMiniAppSession('#changes', storage), { ...initial, colorScheme: 'dark' });
});

test('a fresh launch replaces the prior session and theme', () => {
    const storage = memoryStorage(JSON.stringify({ initData: 'old', colorScheme: 'dark' }));
    const session = readMiniAppSession('#tgWebAppData=fresh', storage);
    assert.deepEqual(session, { initData: 'fresh', colorScheme: null });
    assert.deepEqual(JSON.parse(storage.getItem(key)), session);
});

test('only an in-app navigation grants a back entry on the matching destination', () => {
    const storage = memoryStorage();
    const overview = new URL('https://seatwatch.test/semesters/fall-2026/#tgWebAppData=launch');
    const course = new URL('https://seatwatch.test/courses/fall-2026/math-161/');
    readMiniAppSession('#tgWebAppData=launch', storage);
    assert.equal(consumeMiniAppNavigation(course, storage), false);

    markMiniAppNavigation(course, overview, storage);
    assert.equal(consumeMiniAppNavigation(course, storage), true);
    assert.equal(consumeMiniAppNavigation(course, storage), false);

    markMiniAppNavigation(course, overview, storage);
    assert.equal(consumeMiniAppNavigation(overview, storage), false);
    assert.equal(consumeMiniAppNavigation(course, storage), false);

    markMiniAppNavigation(new URL(course.pathname, 'https://other.test'), overview, storage);
    assert.equal(consumeMiniAppNavigation(course, storage), false);
});

test('unavailable or corrupted session storage does not affect ordinary page loads', () => {
    const unavailable = {
        getItem() { throw new DOMException('blocked', 'SecurityError'); },
        setItem() { throw new DOMException('blocked', 'SecurityError'); },
    };
    for (const storage of [unavailable, memoryStorage('{'), memoryStorage('{"initData":5}')]) {
        assert.equal(readMiniAppSession('', storage), null);
        assert.deepEqual(readMiniAppSession('#tgWebAppData=launch', storage),
            { initData: 'launch', colorScheme: null });
    }
});
