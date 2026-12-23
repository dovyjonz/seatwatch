import { createMiniAppRequest } from './miniappApi.mjs';
import { saveProfile } from './profile.mjs';
import { readStoredString, writeStoredJson, writeStoredString } from './safeStorage.mjs';

// A connected browser keeps the bot's last list here. The session itself is a cookie only the bot can read.
const CONNECTION_KEY = 'seatwatch.telegram';
export const REQUEST_TIMEOUT = 10_000;

/** @typedef {{ id: string, semester: string | null, watches: import('./watchStore.mjs').SavedWatch[], loadedAt: number }} Connection */

/** @returns {Connection | null} */
export function readConnection(options) {
    try {
        const value = JSON.parse(readStoredString(CONNECTION_KEY, 'null', options));
        return typeof value?.id === 'string' && Array.isArray(value.watches) && Number.isFinite(value.loadedAt) ? value : null;
    } catch {
        return null;
    }
}

export function saveConnection(id, { semester, watches }, options) {
    return writeStoredJson(CONNECTION_KEY, { id, semester, watches, loadedAt: Date.now() }, options);
}

/** Whether this browser can keep a connection. Checked before anything changes in Telegram. */
export function canSaveConnection(options) {
    return writeStoredString('seatwatch.telegram.check', '1', options);
}

/** Forget Telegram's watches and profile. */
export function clearConnection(options) {
    writeStoredJson(CONNECTION_KEY, null, options);
    saveProfile(null, options);
}

/**
 * Requests for a connected browser. Each answer refreshes the saved list, unless the browser was
 * disconnected or connected again meanwhile.
 * @param {string} apiUrl
 * @param {string} id
 * @param {() => void} onEnded called once the bot no longer knows this browser
 */
export function createConnectedRequest(apiUrl, id, onEnded, options = {}) {
    const { fetchImpl = fetch, ...storage } = options;
    const request = createMiniAppRequest(apiUrl, { initData: '' }, (url, init) =>
        fetchImpl(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT) }));
    return async (method, path, body = undefined) => {
        const current = () => readConnection(storage)?.id === id;
        try {
            const result = await request(method, path, body);
            if (!current()) throw new Error('This browser is no longer connected to Telegram. Reload the page.');
            if (result.watches) saveConnection(id, result, storage);
            return result;
        } catch (failure) {
            if (failure.status === 401 && current()) {
                clearConnection(storage);
                onEnded();
            }
            throw failure;
        }
    };
}

/** The outcome Telegram's login left in the address, and the address without it. */
export function loginOutcome(hash) {
    const outcome = /^#telegram=(verified|cancelled|failed)$/.exec(hash)?.[1];
    return outcome ?? null;
}
