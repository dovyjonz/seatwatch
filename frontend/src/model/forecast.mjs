import { formatNumber } from './format.mjs';
export const FORECAST_SCHEMA_VERSION = 1;
export const LIVE_SCHEMA_VERSION = 1;
const FIRST_SLOT = 'P1 Y4+';
const SLOTS = ['P1 Y3', 'P1 Y2', 'P1 Y1', 'P2 Y4+', 'P2 Y3', 'P2 Y2', 'P2 Y1', 'P3'];

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isProbability(value) {
    return typeof value === 'number' && value >= 0 && value <= 1;
}

function isNonnegativeNumber(value) {
    return typeof value === 'number' && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}

function isReason(fact) {
    if (!isRecord(fact) || typeof fact.code !== 'string') return false;
    switch (fact.code) {
        case 'history':
            return typeof fact.term === 'string' && Boolean(fact.term.trim())
                && ['instructor', 'course'].includes(fact.match)
                && [null, FIRST_SLOT, ...SLOTS].includes(fact.fullBy ?? null)
                && ['as', 'prof'].every(key => !Object.hasOwn(fact, key) || typeof fact[key] === 'string');
        case 'seats':
            return Number.isSafeInteger(fact.cap) && fact.cap >= 0 && isNonnegativeNumber(fact.prevCap);
        case 'new': {
            const level = fact.level ?? 0;
            return (!Object.hasOwn(fact, 'dept') || typeof fact.dept === 'string')
                && isNonnegativeNumber(level) && level % 100 === 0;
        }
        case 'popular':
            return (!Object.hasOwn(fact, 'prof') || typeof fact.prof === 'string') && isProbability(fact.share);
        default:
            return true;
    }
}

function validateThresholds(thresholds) {
    if (!isRecord(thresholds) || !isProbability(thresholds.fillsBy)) {
        throw new Error('Invalid forecast thresholds.fillsBy');
    }
    for (const round of ['1', '2', '3']) {
        const cuts = thresholds[round];
        if (!Array.isArray(cuts) || cuts.length !== 2 || !isProbability(cuts[0])) {
            throw new Error(`Invalid forecast thresholds.${round}`);
        }
        const [open, full] = cuts;
        if (!(round === '1' && full === null)
            && !(isProbability(full) && open <= full)) {
            throw new Error(`Invalid forecast thresholds.${round}`);
        }
    }
}

function validateCourses(courses) {
    if (!isRecord(courses)) throw new Error('Invalid forecast courses');
    for (const [code, course] of Object.entries(courses)) {
        if (!isRecord(course) || !isRecord(course.sections)
            || typeof course.permission !== 'boolean' || typeof course.changed !== 'boolean'
            || ('tiersChanged' in course && typeof course.tiersChanged !== 'boolean')) {
            throw new Error(`Invalid forecast course ${code}`);
        }
        for (const key of ['p1', 'p2']) {
            const counts = course[key];
            if (!Array.isArray(counts) || counts.length !== 4
                || counts.some(count => !Number.isSafeInteger(count) || count < 0)) {
                throw new Error(`Invalid forecast ${code}.${key}`);
            }
        }
        for (const [sectionCode, section] of Object.entries(course.sections)) {
            if (!isRecord(section) || !Array.isArray(section.p)
                || section.p.length !== SLOTS.length || !section.p.every(isProbability)
                || !Array.isArray(section.reasons)
                || !section.reasons.every(isReason)) {
                throw new Error(`Invalid forecast section ${code} ${sectionCode}`);
            }
        }
    }
}

export function validateForecast(value, semester) {
    if (!isRecord(value) || value.schemaVersion !== FORECAST_SCHEMA_VERSION) {
        throw new Error('Unsupported forecast schema version');
    }
    if (value.semester !== semester) throw new Error('Forecast semester does not match');
    for (const field of ['builtAt', 'model']) {
        if (typeof value[field] !== 'string' || !value[field]) {
            throw new Error(`Invalid forecast ${field}`);
        }
    }
    const { thresholds, slots, programs, courses } = value;
    validateThresholds(thresholds);
    if (!Array.isArray(slots) || slots.length !== SLOTS.length
        || SLOTS.some((slot, index) => slots[index] !== slot)) {
        throw new Error('Invalid forecast slots');
    }
    if (!isRecord(programs) || Object.values(programs).some(
        majors => !Array.isArray(majors) || majors.some(major => typeof major !== 'string'),
    )) {
        throw new Error('Invalid forecast programs');
    }
    validateCourses(courses);
    return value;
}

function validLiveSection(section, later) {
    return isRecord(section) && isNonnegativeNumber(section.fill)
        && Number.isSafeInteger(section.sibFull) && Number.isSafeInteger(section.siblings)
        && section.siblings > 0 && section.sibFull >= 0 && section.sibFull <= section.siblings
        && isRecord(section.p) && Object.keys(section.p).length > 0
        && Object.entries(section.p).every(([slot, p]) => later.includes(slot) && isProbability(p));
}

export function validateLiveForecast(value, semester) {
    if (!isRecord(value) || value.schemaVersion !== LIVE_SCHEMA_VERSION
        || value.semester !== semester || typeof value.forecastBuiltAt !== 'string'
        || !value.forecastBuiltAt || !isRecord(value.courses)) {
        throw new Error('Invalid live forecast');
    }
    const { asOf } = value;
    const slots = [FIRST_SLOT, ...SLOTS];
    const index = slots.indexOf(asOf?.slot);
    if (!isRecord(asOf) || index < 0 || index === slots.length - 1
        || typeof asOf.snapshotAt !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(asOf.snapshotAt)
        || Number.isNaN(Date.parse(asOf.snapshotAt))) {
        throw new Error('Invalid live forecast asOf');
    }
    const later = slots.slice(index + 1);
    for (const sections of Object.values(value.courses)) {
        if (!isRecord(sections)) throw new Error('Invalid live forecast courses');
        if (!Object.values(sections).every(section => validLiveSection(section, later))) {
            throw new Error('Invalid live forecast section');
        }
    }
    return value;
}

export function applyLiveForecast(forecast, live) {
    if (!live || live.forecastBuiltAt !== forecast.builtAt) return forecast;
    for (const [code, sections] of Object.entries(live.courses)) {
        if (!Object.hasOwn(forecast.courses, code)) continue;
        const course = forecast.courses[code];
        for (const [sec, update] of Object.entries(sections)) {
            if (!Object.hasOwn(course.sections, sec)) continue;
            course.sections[sec].live = update;
            forecast.asOf = live.asOf;
        }
    }
    return forecast;
}

export function forecastTimestampText(forecast) {
    const iso = forecast.asOf?.snapshotAt ?? forecast.builtAt;
    // Display the registrar's recorded wall time in every browser time zone.
    const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    const month = date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
    const day = `${date.getUTCDate()} ${month}`;
    return forecast.asOf ? `Updated ${day} ${iso.slice(11, 16)}` : `Forecast from ${day}`;
}

function slotProbability(section, slot, index) {
    return section.live?.p[slot] ?? section.p[index];
}

export function verdict(slotResult, course, section, now, { thresholds, opensAt = null, liveFull = false }) {
    if (!course || !Object.hasOwn(course.sections, section) || liveFull || !slotResult) return null;
    if (slotResult.status === 'permission') return 'permission only';
    if (slotResult.status === 'notListed') return 'not open to you';
    if (slotResult.status === 'unknown' || (opensAt !== null && opensAt <= now)) return null;
    const { slot, round } = slotResult;
    if (slot === FIRST_SLOT) return 'likely open';
    const index = SLOTS.indexOf(slot);
    if (index < 0) return null;
    const p = slotProbability(course.sections[section], slot, index);
    const [open, full] = thresholds[round];
    if (p < open) return 'likely open';
    if (full !== null && p >= full) return 'likely full';
    return 'risky';
}

export function fillsBy(section, thresholds) {
    return SLOTS.find((slot, index) => slotProbability(section, slot, index) >= thresholds.fillsBy) ?? null;
}

export function fillsByText(fullBy, outcome, yourSlot) {
    if (outcome && !['likely open', 'risky', 'likely full'].includes(outcome)) return null;
    if (!fullBy) return outcome === 'likely full' ? null : 'Might not fill';
    if (!outcome) return `Often full by ${fullBy}`;
    const at = SLOTS.indexOf(yourSlot);
    const by = SLOTS.indexOf(fullBy);
    const agrees = outcome === 'likely open' ? by > at : outcome === 'likely full' && by <= at;
    return agrees ? `Often full by ${fullBy}` : null;
}

function sum(counts) {
    let total = 0;
    for (const count of counts) total += count;
    return total;
}

function demandReason(course, section, slot, capacity) {
    const index = SLOTS.indexOf(slot);
    if (course.tiersChanged || index < 0) return null;
    const ahead = index < 3
        ? sum(course.p1.slice(3 - index))
        : sum(course.p1) + sum(course.p2.slice(7 - index));
    if (ahead) {
        const step = ahead >= 1000 ? 100 : ahead >= 100 ? 10 : 1;
        const count = formatNumber(Math.round(ahead / step) * step);
        const text = `About ${count} students can register before you.`;
        return capacity === null ? text : `${text} ${section} has ${formatNumber(capacity)} seats.`;
    }
    return sum(course.p1) ? 'No other students are expected to register before you.' : null;
}

function historyReason(history) {
    const course = history.as ? ` under ${history.as}` : '';
    const sections = history.match === 'instructor' && history.prof
        ? `the sections taught by ${history.prof}` : 'similar sections';
    const outcome = history.fullBy
        ? `at least half of ${sections}${course} were full by ${history.fullBy}`
        : `fewer than half of ${sections}${course} were full at any slot`;
    return `In ${history.term}, ${outcome}.`;
}

function liveReason(live, section, slot) {
    if (!live || (slot !== null && !Object.hasOwn(live.p, slot))) return null;
    return `At the last forecast update, ${section} was ${Math.round(live.fill * 100)}% full and ${live.sibFull} of ${live.siblings} sections were full.`;
}

export function reasons(slotResult, course, section, limit = 3, { semester, capacity = null }) {
    if (!course || !Object.hasOwn(course.sections, section)) return [];
    const prediction = course.sections[section];
    const facts = new Map(prediction.reasons.map(fact => [fact.code, fact]));
    const season = semester.split(' ')[0];
    const wording = [];
    const slot = slotResult?.status === 'round' ? slotResult.slot : null;
    const live = liveReason(prediction.live, section, slot);
    if (live) wording.push(live);
    const history = facts.get('history');
    const newCourse = facts.get('new');
    if (history) {
        wording.push(historyReason(history));
    } else if (newCourse) {
        const group = [newCourse.dept, newCourse.level ? `${newCourse.level}-level` : '']
            .filter(Boolean).join(' ');
        wording.push(`${section} has no history to compare with, so the estimate uses similar ${group ? `${group} ` : ''}courses.`);
    }
    const seats = facts.get('seats');
    if (seats) {
        wording.push(`${section} has ${formatNumber(seats.cap)} seats. Similar sections averaged ${formatNumber(seats.prevCap)} last ${season}.`);
    }
    const demand = demandReason(course, section, slot, seats ? null : capacity);
    if (demand) wording.push(demand);
    if (course.changed) wording.push(`The priority list changed since last ${season}, so the forecast is less certain.`);
    const popular = facts.get('popular');
    if (popular?.prof) wording.push(`At least half of ${popular.prof}'s past sections were full when P2 opened.`);
    return wording.slice(0, Math.max(0, Math.min(limit, 3)));
}
