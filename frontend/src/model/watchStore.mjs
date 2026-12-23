import { errorMessage } from './miniappApi.mjs';
import { readStoredString, writeStoredJson } from './safeStorage.mjs';

/** @typedef {{ id: string, semester: string, course: string, section: string }} SavedWatch */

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

/** The watches kept in this browser, for connecting it to Telegram. Old stars have no term. */
export function browserWatches(options) {
    return (readBrowserWatches(options) ?? []).map(entry => typeof entry === 'string'
        ? { course: entry, section: '' }
        : { semester: entry.semester, course: entry.course, section: entry.section });
}

/** Drop the watches that moved to Telegram. Other terms' watches stay. */
export function removeBrowserWatches(semester, options) {
    const saved = readBrowserWatches(options);
    if (saved === null) return;
    writeStoredJson(WATCH_KEY, saved.filter(entry => typeof entry !== 'string' && entry.semester !== semester), options);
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
 * @param {{storage?: Storage, request?: ReturnType<typeof import('./miniappApi.mjs').createMiniAppRequest>,
 *          saved?: { semester: string | null, watches: SavedWatch[], loadedAt: number },
 *          reportError?: (message: string) => void}} [options]
 */
export function createWatchStore(summary, options = {}) {
    const listeners = new Set();
    const notify = () => {
        for (const listener of listeners) listener();
    };
    const state = options.request
        ? telegramStore(summary, options, notify)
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
        offline: false,
        loadedAt: 0,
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

/** The bot's list. A connected browser passes its last loaded list, which shows until the bot answers. */
function telegramStore(summary, { request, saved, reportError }, notify) {
    const codes = new Set(Object.keys(summary.courses));
    let activeSemester = null;
    let loaded = false;
    let loadedAt = 0;
    let offline = false;
    let error = '';
    /** @type {SavedWatch[]} */
    let confirmed = [];
    // Changes the bot hasn't answered yet. They show at once, and disappear if it refuses.
    const changes = [];
    let grouped = new Map();
    let pending = Promise.resolve(false);

    function regroup() {
        let watches = confirmed;
        for (const { add, code, section } of changes) {
            const others = watches.filter(watch => watch.course !== code);
            const same = watches.filter(watch => watch.course === code);
            const added = { id: '', semester: activeSemester, course: code, section };
            if (!add) {
                watches = [...others, ...same.filter(watch => section !== undefined && watch.section !== section)];
            } else if (codes.has(code) && !same.some(watch => watch.section === '' || watch.section === section)) {
                // Like the bot: a course watch replaces its section watches, and covers new ones.
                watches = [...others, ...section ? same : [], added];
            }
        }
        grouped = Map.groupBy(watches, watch => watch.course);
    }

    function apply(result) {
        activeSemester = result.semester;
        loaded = true;
        loadedAt = result.loadedAt ?? Date.now();
        confirmed = result.watches.filter(watch =>
            watch.semester === activeSemester && codes.has(watch.course));
        regroup();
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
                // Without an answer from the bot, the saved list is only for reading.
                if (saved && !(failure?.status < 500)) offline = true;
                reportError?.(error);
                notify();
                return false;
            }
            error = '';
            if (changed) offline = false;
            notify();
            return changed;
        });
        return pending;
    }

    /** Show a change now and send it in turn. `send` sees only what the bot has confirmed. */
    function change(entry, send) {
        if (offline) return Promise.resolve(false);
        changes.push(entry);
        regroup();
        notify();
        return enqueue(async () => {
            try {
                return !offline && canWatch(entry.code, entry.section) && await send();
            } finally {
                changes.splice(changes.indexOf(entry), 1);
                regroup();
            }
        });
    }

    function refresh() {
        return enqueue(async () => {
            apply(await request('GET', '/watches'));
            return true;
        });
    }

    if (saved) apply(saved);
    void refresh();
    return {
        kind: 'telegram',
        /** True when a connected browser can't reach the bot, so its watches can't change. */
        get offline() { return offline; },
        get loadedAt() { return loadedAt; },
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
        add: (code, section = '') => change({ add: true, code, section }, async () => {
            if (confirmed.some(watch => watch.course === code && watch.section === section)) return false;
            // The server drops this course's section watches when it adds the course watch.
            const target = { semester: summary.semester, course: code };
            if (section) target.section = section;
            apply(await request('POST', '/watches', target));
            return true;
        }),
        remove: (code, section = undefined) => change({ add: false, code, section }, async () => {
            const targets = confirmed.filter(watch => watch.course === code
                && (section === undefined || watch.section === section));
            if (!targets.length) return false;
            for (const { id } of targets) {
                apply(await request('DELETE', `/watches/${encodeURIComponent(id)}`));
            }
            return true;
        }),
        refresh,
    };
}
