import { readStoredStringArray, writeStoredJson } from '../safeStorage.mjs';

const WATCH_KEY = 'courseBookmarks';

export function createWatchStore(summary, options) {
    const codes = new Set(Object.keys(summary.courses));
    const watched = new Set(readStoredStringArray(WATCH_KEY, options));
    const listeners = new Set();

    function list() {
        return [...watched].filter(code => codes.has(code)).sort();
    }

    function has(code) {
        return codes.has(code) && watched.has(code);
    }

    function setWatched(code, active) {
        if (!codes.has(code) || has(code) === active) return false;
        if (active) watched.add(code);
        else watched.delete(code);
        writeStoredJson(WATCH_KEY, [...watched], options);
        for (const listener of listeners) listener();
        return true;
    }

    return {
        list,
        has,
        add: code => setWatched(code, true),
        remove: code => setWatched(code, false),
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}
