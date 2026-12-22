import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildApiRequest,
    createMiniAppRequest,
    initDataFromHash,
    isTelegramLaunch,
    normalizeApiUrl,
    telegramHexColor,
    watchControls,
} from '../src/model/miniappApi.mjs';

test('only Telegram launch parameters count as a Telegram launch', () => {
    const hash = '#tgWebAppData=user%3D1%26hash%3Dabc&tgWebAppVersion=8.0';
    assert.equal(isTelegramLaunch(hash), true);
    assert.equal(initDataFromHash(hash), 'user=1&hash=abc');
    assert.equal(isTelegramLaunch('#CSCI-115'), false);
    assert.equal(isTelegramLaunch(''), false);
    assert.equal(initDataFromHash('#CSCI-115'), '');
});

test('the API URL must be https without a query', () => {
    assert.equal(normalizeApiUrl(' https://bot.example/miniapp/ '), 'https://bot.example/miniapp');
    for (const value of ['', undefined, 'http://bot.example/miniapp', 'https://bot.example/?x=1', 'nope']) {
        assert.equal(normalizeApiUrl(value), '');
    }
});

test('Telegram chrome expands minified hex colors and skips CSS system colors', () => {
    assert.equal(telegramHexColor(' #fff '), '#ffffff');
    assert.equal(telegramHexColor('#A0b'), '#AA00bb');
    assert.equal(telegramHexColor('#161615'), '#161615');
    assert.equal(telegramHexColor('Canvas'), null);
});

test('requests carry initData as the credential and nothing else', () => {
    const get = buildApiRequest('https://bot.example/miniapp', 'a=1', 'GET', '/watches');
    assert.equal(get.url, 'https://bot.example/miniapp/watches');
    assert.deepEqual(get.init.headers, { Authorization: 'tma a=1' });
    assert.equal(get.init.credentials, 'omit');
    assert.equal(get.init.body, undefined);

    const post = buildApiRequest('https://bot.example/miniapp', 'a=1', 'POST', '/watches', { course: 'CSCI 115' });
    assert.equal(post.init.headers['Content-Type'], 'application/json');
    assert.equal(post.init.body, '{"course":"CSCI 115"}');
});

test('the Mini App client returns watch state and keeps API failures free of credentials', async () => {
    const api = 'https://bot.example/miniapp';
    const session = { initData: 'launch' };
    const state = { semester: 'Fall 2026', watches: [] };
    const request = createMiniAppRequest(api, session, async (url, init) => {
        assert.equal(url, `${api}/watches`);
        assert.equal(init.headers.Authorization, `tma ${session.initData}`);
        return Response.json(state);
    });
    assert.deepEqual(await request('GET', '/watches'), state);

    const expired = createMiniAppRequest(api, session, async () => new Response('', { status: 401 }));
    await assert.rejects(expired('GET', '/watches'), /^Error: Telegram session expired\./);
    const unreachable = createMiniAppRequest(api, session, async () => { throw new Error('sensitive details'); });
    await assert.rejects(unreachable('POST', '/watches', { course: 'MATH 161' }),
        /^Error: Couldn’t update your watches\. Try again\.$/);
});

test('the authenticated profile client reads, changes the year, and clears the bot profile', async () => {
    const api = 'https://bot.example/miniapp';
    const requests = [];
    let profile = { year: 6, school: 'SCAI', major: 'Undeclared', undeclared: true };
    const request = createMiniAppRequest(api, { initData: 'launch' }, async (url, init) => {
        assert.equal(url, `${api}/profile`);
        assert.equal(init.headers.Authorization, 'tma launch');
        requests.push([init.method, init.body]);
        if (init.method === 'PUT') {
            assert.equal(init.headers['Content-Type'], 'application/json');
            profile = JSON.parse(init.body);
            if (profile?.undeclared) profile.major = 'Undeclared';
        }
        return Response.json({ profile });
    });

    const loaded = await request('GET', '/profile');
    assert.deepEqual(loaded.profile, { year: 6, school: 'SCAI', major: null, undeclared: true });
    const next = { ...loaded.profile, year: 3 };
    assert.deepEqual(await request('PUT', '/profile', next), { profile: next });
    assert.equal(profile.year, 3);
    assert.deepEqual(await request('PUT', '/profile', null), { profile: null });
    assert.deepEqual(requests, [['GET', undefined], ['PUT', JSON.stringify(next)], ['PUT', 'null']]);
});

test('profile responses accept skipped programs and reject malformed data', async () => {
    const api = 'https://bot.example/miniapp';
    const session = { initData: 'launch' };
    const profile = { year: 2, school: null, major: null, undeclared: false };
    const request = createMiniAppRequest(api, session, async () => Response.json({ profile }));
    assert.deepEqual(await request('GET', '/profile'), { profile });
    const invalid = createMiniAppRequest(api, session, async () => Response.json({ profile: { year: 3 } }));
    await assert.rejects(invalid('GET', '/profile'), /Couldn’t load your Telegram profile/);
});

const watch = (course, section = '', id = `${course}/${section}`) => ({
    id, semester: 'Fall 2026', course, section,
});
const base = { activeSemester: 'Fall 2026', semester: 'Fall 2026', course: 'CSCI 115', section: '' };

test('an unwatched course offers Watch; a watched one offers Unwatch', () => {
    assert.deepEqual(
        watchControls({ ...base, watches: [] }).map(c => [c.action, c.label]),
        [['add', 'Watch course']],
    );
    const [unwatch] = watchControls({ ...base, watches: [watch('CSCI 115', '', 'w1')] });
    assert.equal(unwatch.action, 'remove');
    assert.equal(unwatch.id, 'w1');
});

test('a selected section can be watched on its own', () => {
    const controls = watchControls({ ...base, section: '1L', watches: [watch('CSCI 115', '2L')] });
    assert.deepEqual(controls.map(c => c.label), ['Watch course', 'Watch section 1L']);
    assert.deepEqual(controls[1].target, { semester: 'Fall 2026', course: 'CSCI 115', section: '1L' });
    assert.equal(controls[1].disabled, false);

    const watched = watchControls({ ...base, section: '1L', watches: [watch('CSCI 115', '1L', 'w2')] });
    assert.deepEqual(watched.map(c => c.label), ['Watch course', 'Unwatch section 1L']);
    assert.equal(watched[1].id, 'w2');
});

test('a course watch already covers its sections', () => {
    const [, section] = watchControls({ ...base, section: '1L', watches: [watch('CSCI 115')] });
    assert.equal(section.disabled, true);
    assert.match(section.hint, /course watch/);
});

test('other semesters and other courses are not watchable or mixed in', () => {
    assert.equal(watchControls({ ...base, semester: 'Spring 2026', watches: [] }), null);
    assert.equal(watchControls({ ...base, activeSemester: null, watches: [] }), null);
    assert.equal(watchControls({ ...base, course: null, watches: [] }), null);
    const [courseControl] = watchControls({ ...base, watches: [watch('MATH 101')] });
    assert.equal(courseControl.action, 'add');
});
