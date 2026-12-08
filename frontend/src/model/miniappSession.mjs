import { initDataFromHash } from '../miniappApi.mjs';
import { readStoredString, writeStoredJson, writeStoredString } from '../safeStorage.mjs';

const SESSION_KEY = 'seatwatch.miniapp';
const NAVIGATION_KEY = 'seatwatch.miniapp.navigation';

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

export function markMiniAppNavigation(destination, current = globalThis.location, storage = sessionStorageOrNull()) {
    if (destination.origin !== current.origin || !readStoredString(SESSION_KEY, null, { storage })) return;
    const route = destination.pathname + destination.search;
    if (route !== current.pathname + current.search) writeStoredString(NAVIGATION_KEY, route, { storage });
}

export function consumeMiniAppNavigation(current, storage = sessionStorageOrNull()) {
    const route = readStoredString(NAVIGATION_KEY, null, { storage });
    if (!route) return false;
    writeStoredString(NAVIGATION_KEY, '', { storage });
    return route === current.pathname + current.search;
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
