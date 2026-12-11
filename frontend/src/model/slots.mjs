import { readStoredString, writeStoredString } from '../safeStorage.mjs';
import { formatTime } from './format.mjs';

const HOUR = 3_600_000;
const STALE_AFTER = 3 * HOUR;
const PHONE_SLOTS = 4;
const SLOT_KEY = 'seatwatch.slot';
const NO_SLOT = 'none';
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

export function recapMilestones(milestones) {
    return milestones.filter(milestone => milestone.kind === 'slot' || milestone.label === 'Drop');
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
    const { milestones } = summary;
    const slots = getSlots(summary);
    const browserOpenSlotIndex = openSlotAt(slots, now);
    const browserMilestoneIndex = openSlotAt(milestones, now);
    const buildOpenSlotIndex = summary.openSlotIndex ?? null;
    const buildMilestoneIndex = openSlotAt(milestones, toInstant(summary.asOf));
    const termEnd = summary.termEnd ? toInstant(summary.termEnd) : Infinity;
    let termState = 'live';
    if (!isLatest || now >= termEnd) termState = 'ended';
    else if (browserOpenSlotIndex === null) termState = 'before';
    const stale = termState === 'live' && (
        (browserOpenSlotIndex ?? -1) > (buildOpenSlotIndex ?? -1)
        || now - toInstant(summary.asOf) > STALE_AFTER
    );
    return { milestones, slots, now, termState, browserMilestoneIndex, browserOpenSlotIndex, buildOpenSlotIndex, buildMilestoneIndex, stale };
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

export function slotLabel({ kind, label, round, group }) {
    return kind === 'deadline' ? label : `${round} ${group}`;
}

export function readYourSlot(slots, { inferredSlot = null, ...options } = {}) {
    const allowed = slots.map(slotLabel);
    const inferred = allowed.includes(inferredSlot) ? inferredSlot : NO_SLOT;
    const value = readStoredString(SLOT_KEY, inferred, { ...options, allowed: [...allowed, NO_SLOT] });
    return value === NO_SLOT ? null : value;
}

export function saveYourSlot(slot, options) {
    return writeStoredString(SLOT_KEY, slot || NO_SLOT, options);
}

function yearNumber(text) {
    const match = /^Y(\d)(\+?)$/.exec(text);
    return match ? { year: Number(match[1]), andUp: match[2] === '+' } : null;
}

/**
 * Whether a settings group (`Y4+`, `Y3`, `Y3+`, `Y1+`, `ALL`) contains a year.
 * `Yn` is that year only, `Yn+` is that year and later, anything else is everyone.
 */
export function yearInGroup(year, group) {
    const own = YEARS.includes(year) ? yearNumber(year) : null;
    if (!own || !group) return false;
    const range = yearNumber(group);
    if (!range) return true;
    return range.andUp ? own.year >= range.year : own.year === range.year;
}

/**
 * The phone strip shows a window of four milestones around the current one.
 * Before registration it starts at the beginning. Afterward it shows the last four.
 */
export function phoneMilestoneWindow({ milestones, termState, browserMilestoneIndex }) {
    const lastStart = Math.max(0, milestones.length - PHONE_SLOTS);
    const start = termState === 'ended' ? lastStart
        : Math.max(0, Math.min(lastStart, (browserMilestoneIndex ?? 0) - 1));
    return { start, end: Math.min(start + PHONE_SLOTS, milestones.length) };
}
