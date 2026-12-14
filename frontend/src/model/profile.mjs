import { readStoredString, writeStoredJson } from '../safeStorage.mjs';

const PROFILE_KEY = 'seatwatch.profile';
const OVERRIDES_KEY = 'seatwatch.overrides';
export const OVERRIDE_VALUES = ['P1', 'P2', 'P3', 'permission', 'notListed'];

/** @typedef {{year: number, school: string | null, major: string | null, undeclared: boolean, entryYear?: number}} Profile */

export function isEntryYear(value) {
    return Number.isInteger(value) && value >= 1900 && value <= 9999;
}

export function derivedEntryYear(semester, year) {
    const [season, calendarYear] = semester.split(' ');
    return Number(calendarYear) - Number(season !== 'Fall') - (Math.min(year, 5) - 1);
}

function readJson(key, options) {
    try {
        return JSON.parse(readStoredString(key, 'null', options));
    } catch {
        return null;
    }
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @returns {Profile | null} */
export function readProfile(options) {
    const value = readJson(PROFILE_KEY, options);
    if (!isRecord(value) || !Number.isInteger(value.year) || value.year < 1 || value.year > 6
        || (value.school !== null && (typeof value.school !== 'string' || !value.school))
        || typeof value.undeclared !== 'boolean'
        || (value.undeclared && (!value.school || value.major !== null))
        || (value.major !== null && (!value.school || typeof value.major !== 'string' || !value.major))) return null;
    if (value.entryYear !== undefined && !isEntryYear(value.entryYear)) {
        delete value.entryYear;
    }
    return value;
}

/**
 * @param {Profile | null} profile
 * @param {object} [options]
 */
export function saveProfile(profile, options) {
    return writeStoredJson(PROFILE_KEY, profile, options);
}

function overridesFor(all, semester) {
    const term = isRecord(all) && Object.hasOwn(all, semester) ? all[semester] : null;
    return isRecord(term) ? Object.fromEntries(
        Object.entries(term).filter(([, value]) => OVERRIDE_VALUES.includes(value)),
    ) : {};
}

export function readOverrides(semester, options) {
    return overridesFor(readJson(OVERRIDES_KEY, options), semester);
}

export function saveOverride(semester, code, value, options) {
    if (value !== null && !OVERRIDE_VALUES.includes(value)) return false;
    const stored = readJson(OVERRIDES_KEY, options);
    const all = isRecord(stored) ? stored : {};
    let term = overridesFor(all, semester);
    if (value === null) delete term[code];
    else term = { ...term, [code]: value };
    if (Object.keys(term).length) return writeStoredJson(OVERRIDES_KEY, { ...all, [semester]: term }, options);
    delete all[semester];
    return writeStoredJson(OVERRIDES_KEY, all, options);
}

export function profileLabel(profile) {
    if (!profile) return 'Set your year and major';
    const year = profile.year >= 5 ? 'Y5+' : `Y${profile.year}`;
    const program = profile.undeclared ? `Undeclared (${profile.school})` : profile.major ?? profile.school;
    return program ? `${year} · ${program}` : year;
}
