import { errorMessage } from '../miniappApi.mjs';
import { readStoredString, readStoredStringArray, writeStoredJson } from '../safeStorage.mjs';

const WATCH_KEY = 'courseBookmarks';

/**
 * @param {{ semester?: string, courses: Record<string, unknown> }} summary
 * @param {{storage?: Storage, request?: ReturnType<typeof import('../miniappApi.mjs').createMiniAppRequest>,
 *          reportError?: (message: string) => void}} [options]
 */
export function createWatchStore(summary, options = {}) {
    const listeners = new Set();
    const notify = () => {
        for (const listener of listeners) listener();
    };
    const state = options.request
        ? miniAppStore(summary, options.request, options.reportError, notify)
        : browserStore(summary, options, notify);
    return Object.assign(state, {
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    });
}

function browserStore(summary, options, notify) {
    const codes = new Set(Object.keys(summary.courses));
    let watched = new Set(readStoredStringArray(WATCH_KEY, options));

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
        notify();
        return true;
    }

    return {
        kind: 'web',
        activeSemester: summary.semester,
        loaded: true,
        error: '',
        list,
        has,
        canWatch: code => codes.has(code),
        details: () => undefined,
        add: code => setWatched(code, true),
        remove: code => setWatched(code, false),
        refresh() {
            if (readStoredString(WATCH_KEY, null, options) === null) return;
            watched = new Set(readStoredStringArray(WATCH_KEY, options));
            notify();
        },
    };
}

function miniAppStore(summary, request, reportError, notify) {
    const codes = new Set(Object.keys(summary.courses));
    let activeSemester = null;
    let loaded = false;
    let error = '';
    let grouped = new Map();
    let pending = Promise.resolve(false);

    function apply(result) {
        activeSemester = result.semester;
        loaded = true;
        grouped = Map.groupBy(result.watches.filter(watch =>
            watch.semester === activeSemester && codes.has(watch.course)), watch => watch.course);
    }

    function canWatch(code) {
        return loaded && activeSemester === summary.semester && codes.has(code);
    }

    function has(code) {
        return canWatch(code) && grouped.has(code);
    }

    // Serialize GET and mutations so each response starts from the previous one.
    function enqueue(action) {
        pending = pending.then(async () => {
            let changed;
            try {
                changed = await action();
            } catch (failure) {
                error = failure instanceof Error ? failure.message : errorMessage();
                reportError?.(error);
                notify();
                return false;
            }
            if (changed || error) {
                error = '';
                notify();
            }
            return changed;
        });
        return pending;
    }

    function refresh() {
        return enqueue(async () => {
            apply(await request('GET', '/watches'));
            return true;
        });
    }

    void refresh();
    return {
        kind: 'miniapp',
        get activeSemester() { return activeSemester; },
        get loaded() { return loaded; },
        get error() { return error; },
        list: () => activeSemester === summary.semester ? [...grouped.keys()].sort() : [],
        has,
        canWatch,
        details(code) {
            if (!has(code)) return undefined;
            const watches = grouped.get(code);
            return {
                count: watches.length,
                sections: [...new Set(watches.map(watch => watch.section).filter(Boolean))],
                forecasts: watches.filter(watch => watch.verdict || watch.slot || watch.fillsBy),
            };
        },
        add: code => enqueue(async () => {
            if (!canWatch(code) || has(code)) return false;
            apply(await request('POST', '/watches', { semester: summary.semester, course: code }));
            return true;
        }),
        remove: code => enqueue(async () => {
            if (!has(code)) return false;
            for (const { id } of grouped.get(code)) {
                apply(await request('DELETE', `/watches/${encodeURIComponent(id)}`));
            }
            return true;
        }),
        refresh,
    };
}
