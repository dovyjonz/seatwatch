import { isEntryYear } from './profile.mjs';
// Telegram Mini App launch data and authenticated requests.

export function isTelegramLaunch(hash) {
    return new URLSearchParams(String(hash).replace(/^#/, '')).has('tgWebAppData');
}

export function initDataFromHash(hash) {
    return new URLSearchParams(String(hash).replace(/^#/, '')).get('tgWebAppData') || '';
}

export function normalizeApiUrl(value) {
    try {
        const url = new URL(String(value || '').trim());
        if (url.protocol !== 'https:' || url.search || url.hash) return '';
        return url.href.replace(/\/+$/, '');
    } catch {
        return '';
    }
}

export function telegramHexColor(color) {
    const value = color.trim();
    if (/^#[0-9a-f]{6}$/i.test(value)) return value;
    if (/^#[0-9a-f]{3}$/i.test(value)) return value.replace(/[0-9a-f]/gi, digit => digit.repeat(2));
    return null;
}

/**
 * With initData the request comes from the Mini App. Without it, the browser's session cookie signs it.
 */
export function buildApiRequest(apiUrl, initData, method, path, body) {
    const headers = initData ? { Authorization: `tma ${initData}` } : {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return {
        url: `${apiUrl}${path}`,
        init: {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: 'no-store',
            credentials: initData ? 'omit' : 'include',
        },
    };
}

export function errorMessage(status, path, method) {
    if (status === 401) return 'Telegram session expired. Reopen the app from the bot.';
    if (path === '/profile') {
        return method === 'GET' ? 'Couldn’t load your Telegram profile. Try again.'
            : 'Couldn’t save your Telegram profile. Try again.';
    }
    if (status === 404) return 'That course isn’t in the latest enrollment data.';
    return 'Couldn’t update your watches. Try again.';
}

/** The bot's profile in the site's form, or undefined if it can't be read. */
export function decodeProfile(profile) {
    if (profile === null) return null;
    if (!profile || !Number.isInteger(profile.year) || profile.year < 1 || profile.year > 6
        || (profile.school !== null && (typeof profile.school !== 'string' || !profile.school))
        || (profile.major !== null && (typeof profile.major !== 'string' || !profile.major || !profile.school))
        || (profile.entryYear !== undefined && !isEntryYear(profile.entryYear))
        || profile.undeclared !== (profile.major === 'Undeclared')) return undefined;
    const { year, school, major, undeclared, entryYear } = profile;
    return { year, school, major: undeclared ? null : major, undeclared,
        ...(entryYear === undefined ? {} : { entryYear }) };
}

export function createMiniAppRequest(apiUrl, session, fetchImpl = fetch) {
    return async (method, path, body = undefined) => {
        const { url, init } = buildApiRequest(apiUrl, session.initData, method, path, body);
        const response = await fetchImpl(url, init).catch(() => {
            throw new Error(errorMessage(undefined, path, method));
        });
        if (!response.ok) {
            throw Object.assign(new Error(errorMessage(response.status, path, method)), { status: response.status });
        }
        const result = await response.json().catch(() => null);
        if (path === '/profile') {
            const profile = decodeProfile(result?.profile);
            if (profile !== undefined) return { profile };
            throw new Error(errorMessage(undefined, path, method));
        }
        if (!result || (result.semester !== null && typeof result.semester !== 'string')
            || !Array.isArray(result.watches) || !result.watches.every(watch => watch
                && ['id', 'semester', 'course', 'section'].every(field => typeof watch[field] === 'string'))) {
            throw new Error(errorMessage());
        }
        return result;
    };
}

// Buttons for the open course (and selected section). Returns null when the page
// is not for the semester the bot watches, since watches only cover that semester.
export function watchControls({ watches, activeSemester, semester, course, section }) {
    if (!course || !activeSemester || semester !== activeSemester) return null;
    const mine = watches.filter(watch => watch.semester === semester && watch.course === course);
    const courseWatch = mine.find(watch => !watch.section);
    const controls = [courseWatch
        ? control('remove', 'Unwatch course', { id: courseWatch.id })
        : control('add', 'Watch course', { target: { semester, course } })];
    if (section) {
        const sectionWatch = mine.find(watch => watch.section === section);
        if (sectionWatch) {
            controls.push(control('remove', `Unwatch section ${section}`, { id: sectionWatch.id }));
        } else {
            controls.push(control('add', `Watch section ${section}`, {
                target: { semester, course, section },
                disabled: Boolean(courseWatch),
                hint: courseWatch ? 'Covered by your course watch' : '',
            }));
        }
    }
    return controls;
}

function control(action, label, extra) {
    return { action, label, disabled: false, hint: '', ...extra };
}
