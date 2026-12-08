import { readStoredString, writeStoredString } from '../safeStorage.mjs';
import { formatAstanaTime, formatCountdown, formatTime } from './format.mjs';

const HOUR = 3_600_000;
const STALE_AFTER = 3 * HOUR;
const PHONE_SLOTS = 4;
const YEAR_KEY = 'seatwatch.year';
const ASTANA_OFFSET = '+05:00';
const localTimestamp = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?$/;
const dayName = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
});
const calendarDay = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const YEARS = Object.freeze(['Y1', 'Y2', 'Y3', 'Y4+']);

/**
 * Epoch milliseconds for a summary timestamp. Python writes registrar times
 * without an offset; they are Astana wall-clock times (UTC+5).
 */
export function toInstant(value) {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && localTimestamp.test(value)) {
        return Date.parse(`${value.replace(' ', 'T')}${ASTANA_OFFSET}`);
    }
    return Date.parse(value);
}

export function getSlots(summary) {
    return summary.milestones.filter(milestone => milestone.kind === 'slot');
}

/** Index of the latest slot whose start is at or before `time`, or null. */
export function openSlotAt(slots, time) {
    const index = slots.findLastIndex(slot => toInstant(slot.time) <= time);
    return index < 0 ? null : index;
}

/**
 * Term state, open slot by browser clock and by build, and the stale flag (§3, §4.5).
 * `isLatest` is false when the page shows a semester other than the latest one.
 */
export function getSlotState(summary, { isLatest = true, now = Date.now() } = {}) {
    const slots = getSlots(summary);
    const browserOpenSlotIndex = openSlotAt(slots, now);
    const buildOpenSlotIndex = summary.openSlotIndex ?? null;
    const termEnd = summary.termEnd ? toInstant(summary.termEnd) : Infinity;
    let termState = 'live';
    if (!isLatest || now >= termEnd) termState = 'ended';
    else if (browserOpenSlotIndex === null) termState = 'before';
    const stale = termState === 'live' && (
        (browserOpenSlotIndex ?? -1) > (buildOpenSlotIndex ?? -1)
        || now - toInstant(summary.asOf) > STALE_AFTER
    );
    return { slots, now, termState, browserOpenSlotIndex, buildOpenSlotIndex, stale };
}

/** `Y2 slot` / `P3 slot`; `ALL` groups are named by their round. */
export function slotGroupLabel(slot) {
    return slot.group === 'ALL' ? slot.round : slot.group;
}

/**
 * Header of the slot gain column. Null in `before` (the column is hidden);
 * `Full by` in `ended`. Uses the build's open slot, as the data do.
 */
export function slotGainHeader({ termState, slots, buildOpenSlotIndex }) {
    if (termState === 'ended') return { label: 'Full by', sortLabel: 'Full by' };
    const slot = slots[buildOpenSlotIndex ?? -1];
    if (termState === 'before' || !slot) return null;
    return { label: `${slotGroupLabel(slot)} slot`, sortLabel: `Since ${formatTime(slot.time)}` };
}

/** `fullBy` is a slot index or −1. Rust for the first three slots, muted otherwise. */
export function fullByLabel(slots, index) {
    const slot = index >= 0 ? slots[index] : undefined;
    if (!slot) return { text: 'never', className: 'mute' };
    return { text: `${slot.round} ${slot.group}`, className: index < 3 ? 'fl' : 'mute' };
}

/**
 * The summary's day window with its label (its start time) and heading. On a
 * quiet day the `asOf` day is not today, so the heading names the day.
 */
export function getDayWindow(summary, now = Date.now()) {
    const { start, end } = summary.dayWindow;
    const asOf = toInstant(summary.asOf);
    const today = calendarDay.format(asOf) === calendarDay.format(now);
    return {
        start: toInstant(start),
        end: toInstant(end),
        label: formatTime(start),
        today,
        heading: today ? 'Section changes today' : `Section changes, ${dayName.format(asOf).replace(',', '')}`,
    };
}

export function readYear(options) {
    return readStoredString(YEAR_KEY, null, { ...options, allowed: YEARS });
}

export function saveYear(year, options) {
    return YEARS.includes(year) && writeStoredString(YEAR_KEY, year, options);
}

function yearNumber(text) {
    const match = /^Y(\d)(\+?)$/.exec(text);
    return match ? { year: Number(match[1]), andUp: match[2] === '+' } : null;
}

/**
 * Whether a settings group (`Y4+`, `Y3`, `Y3+`, `Y1+`, `ALL`, `Cap+`) contains a year.
 * `Yn` is that year only, `Yn+` is that year and later, anything else is everyone.
 */
export function yearInGroup(year, group) {
    const own = YEARS.includes(year) ? yearNumber(year) : null;
    if (!own || !group) return false;
    const range = yearNumber(group.replace(/^_+/, ''));
    if (!range) return true;
    return range.andUp ? own.year >= range.year : own.year === range.year;
}

/**
 * Your slot (§3): the open slot if it is yours, else your next, else your last.
 * Null when no year is picked (the KPI shows the picker) or no slot is yours.
 */
export function getYourSlot({ slots, termState, browserOpenSlotIndex, now }, year) {
    if (!YEARS.includes(year)) return null;
    const open = browserOpenSlotIndex ?? -1;
    if (termState === 'live' && open >= 0 && yearInGroup(year, slots[open].group)) {
        return { slot: slots[open], index: open, status: 'open', text: 'open now' };
    }
    if (termState !== 'ended') {
        const next = slots.findIndex((slot, index) => index > open && yearInGroup(year, slot.group));
        if (next >= 0) {
            const slot = slots[next];
            return { slot, index: next, status: 'next', text: formatCountdown(toInstant(slot.time) - now) };
        }
    }
    const last = slots.findLastIndex((slot, index) => (termState === 'ended' || index <= open)
        && yearInGroup(year, slot.group));
    if (last < 0) return null;
    const slot = slots[last];
    return {
        slot, index: last, status: 'past', text: `opened ${formatAstanaTime(slot.time, now)}`,
    };
}

/**
 * Phone slot strip window, `[start, end)`: the last done slot, the open slot and
 * the two after it, clamped to the list. First 4 in `before`, last 4 in `ended`.
 */
export function phoneSlotWindow({ slots, termState, browserOpenSlotIndex }) {
    const lastStart = Math.max(0, slots.length - PHONE_SLOTS);
    let start = 0;
    if (termState === 'ended') start = lastStart;
    else if (termState === 'live') start = Math.max(0, Math.min(lastStart, (browserOpenSlotIndex ?? 0) - 1));
    return { start, end: Math.min(start + PHONE_SLOTS, slots.length) };
}
