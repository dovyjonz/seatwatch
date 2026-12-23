import assert from 'node:assert/strict';
import test from 'node:test';

import {
    clearConnection, createConnectedRequest, loginOutcome, readConnection, saveConnection,
} from '../src/model/telegramConnection.mjs';

const API = 'https://bot.example/miniapp';
const list = { semester: 'Fall 2026', watches: [{ id: 'a', semester: 'Fall 2026', course: 'MATH 161', section: '' }] };

function setup(fetchImpl) {
    const data = new Map();
    const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
    saveConnection('one', { semester: 'Fall 2026', watches: [] }, { storage });
    data.set('seatwatch.profile', '{"year":2}');
    const ended = [];
    return { data, storage, ended, request: createConnectedRequest(API, 'one', () => ended.push(true), { storage, fetchImpl }) };
}

test('requests use the session cookie with a time limit, and each answer is saved', async () => {
    const { storage, request } = setup(async (url, init) => {
        assert.equal(url, `${API}/watches`);
        assert.deepEqual(init.headers, {});
        assert.equal(init.credentials, 'include');
        assert.ok(init.signal instanceof AbortSignal);
        return Response.json(list);
    });
    await request('GET', '/watches');
    assert.deepEqual(readConnection({ storage }).watches, list.watches);
});

test('an ended session clears the watches and profile once', async () => {
    const { data, storage, ended, request } = setup(async () => new Response('', { status: 401 }));
    await assert.rejects(request('GET', '/watches'));
    await assert.rejects(request('GET', '/profile'));
    assert.equal(readConnection({ storage }), null);
    assert.equal(data.get('seatwatch.profile'), 'null');
    assert.equal(ended.length, 1);
});

test('a late answer never restores a disconnected list or replaces another connection', async () => {
    for (const change of [clearConnection, options => saveConnection('two', { semester: null, watches: [] }, options)]) {
        const context = setup(async () => {
            change({ storage: context.storage });
            return Response.json(list);
        });
        await assert.rejects(context.request('GET', '/watches'), /no longer connected/);
        assert.deepEqual(readConnection({ storage: context.storage })?.watches ?? [], []);
    }
});

test('damaged saved data and other addresses are not a connection or a login', () => {
    for (const value of ['nope', '[]', '{"id":1}', '{"id":"a","watches":{}}']) {
        assert.equal(readConnection({ storage: { getItem: () => value } }), null);
    }
    assert.equal(loginOutcome('#telegram=verified'), 'verified');
    for (const hash of ['', '#telegram=', '#telegram=evil', '#watching']) assert.equal(loginOutcome(hash), null);
});
