import { initDataFromHash } from '../miniappApi.mjs';
import { readStoredString, writeStoredJson } from '../safeStorage.mjs';

const SESSION_KEY = 'seatwatch.miniapp';

function sessionStorageOrNull() {
    try {
        return globalThis.sessionStorage ?? null;
    } catch {
        return null;
    }
}

export function saveMiniAppSession(session, storage = sessionStorageOrNull()) {
    writeStoredJson(SESSION_KEY, session, { storage });
}

export function readMiniAppSession(hash, storage = sessionStorageOrNull()) {
    const launchData = initDataFromHash(hash);
    let stored;
    try {
        stored = JSON.parse(readStoredString(SESSION_KEY, 'null', { storage }));
    } catch {
        stored = null;
    }

    const initData = launchData || stored?.initData;
    if (typeof initData !== 'string' || !initData) return null;
    const colorScheme = stored?.initData === initData && ['light', 'dark'].includes(stored.colorScheme)
        ? stored.colorScheme
        : null;
    const session = { initData, colorScheme };
    if (launchData) saveMiniAppSession(session, storage);
    return session;
}
