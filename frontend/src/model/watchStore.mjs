import { errorMessage } from '../miniappApi.mjs';
import { readStoredString, writeStoredJson } from '../safeStorage.mjs';

const WATCH_KEY = 'courseBookmarks';

function validSection(section) {
    return typeof section === 'string' && section === section.trim();
}

function readBrowserWatches(options) {
    const raw = readStoredString(WATCH_KEY, null, options);
    if (raw === null) return null;
    try {
        const entries = JSON.parse(raw);
        return Array.isArray(entries) ? entries.filter(entry =>
            typeof entry === 'string' || (entry && typeof entry.semester === 'string'
                && typeof entry.course === 'string' && validSection(entry.section))) : [];
    } catch {
        return [];
    }
}

/**
 * How a course is watched: not at all, by some sections (with their codes), or as a whole.
 * A course watch wins over section watches left in older stored data.
 * @param {{ hasTarget(code: string, section?: string): boolean,
 *           details(code: string): { sections: string[] } | undefined }} store
 * @returns {{ state: 'none' | 'sections' | 'course', sections: string[] }}
 */
export function watchState(store, code) {
    if (store.hasTarget(code)) return { state: 'course', sections: [] };
    const sections = store.details(code)?.sections ?? [];
    return { state: sections.length ? 'sections' : 'none', sections };
}

/**
 * has/remove with just a course operate on all its targets; hasTarget and
 * add use an exact target. Pass an empty section to remove only the course watch.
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
    let watched = readBrowserWatches(options) ?? [];

    function courseInTerm(entry) {
        if (typeof entry === 'string') return entry;
        return entry.semester === summary.semester ? entry.course : null;
    }

    function sectionOf(entry) {
        return typeof entry === 'string' ? '' : entry.section;
    }

    function canWatch(code, section = '') {
        return codes.has(code) && validSection(section) && (!section || Boolean(summary.semester));
    }

    function matches(entry, code, section) {
        return courseInTerm(entry) === code && (section === undefined || sectionOf(entry) === section);
    }

    function has(code, section = undefined) {
        return canWatch(code, section) && watched.some(entry => matches(entry, code, section));
    }

    function setWatched(code, section, active) {
        if (!canWatch(code, section) || has(code, section) === active) return false;
        if (active) {
            if (!section) watched = watched.filter(entry => !matches(entry, code));
            watched.push(summary.semester ? { semester: summary.semester, course: code, section } : code);
        } else {
            watched = watched.filter(entry => !matches(entry, code, section));
        }
        writeStoredJson(WATCH_KEY, watched, options);
        notify();
        return true;
    }

    return {
        kind: 'web',
        activeSemester: summary.semester,
        loaded: true,
        error: '',
        list: () => [...new Set(watched.map(courseInTerm).filter(code => codes.has(code)))].sort(),
        has,
        hasTarget: (code, section = '') => has(code, section),
        canWatch,
        details(code) {
            if (!has(code)) return undefined;
            const targets = new Set(watched.filter(entry => matches(entry, code)).map(sectionOf));
            return { count: targets.size, sections: [...targets].filter(Boolean), forecasts: [] };
        },
        add: (code, section = '') => setWatched(code, section, true),
        remove: (code, section = undefined) => setWatched(code, section, false),
        refresh() {
            const saved = readBrowserWatches(options);
            if (saved === null) return;
            watched = saved;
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

    function canWatch(code, section = '') {
        return loaded && activeSemester === summary.semester && codes.has(code) && validSection(section);
    }

    function has(code, section = undefined) {
        const targets = canWatch(code, section) ? grouped.get(code) : undefined;
        return Boolean(targets?.some(target => section === undefined || target.section === section));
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
        hasTarget: (code, section = '') => has(code, section),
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
        add: (code, section = '') => enqueue(async () => {
            if (!canWatch(code, section) || has(code, section)) return false;
            // The server drops this course's section watches when it adds the course watch.
            const target = { semester: summary.semester, course: code };
            if (section) target.section = section;
            apply(await request('POST', '/watches', target));
            return true;
        }),
        remove: (code, section = undefined) => enqueue(async () => {
            if (!has(code, section)) return false;
            const targets = grouped.get(code);
            for (const { id } of targets.filter(target => section === undefined || target.section === section)) {
                apply(await request('DELETE', `/watches/${encodeURIComponent(id)}`));
            }
            return true;
        }),
        refresh,
    };
}
