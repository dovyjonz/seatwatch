import { formatTime } from './format.mjs';

const HOUR = 3_600_000;
const STALE_AFTER = 3 * HOUR;
const PHONE_SLOTS = 4;
const ASTANA_OFFSET = '+05:00';
const localTimestamp = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?$/;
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

export function slotLabel({ kind, label, round, group }) {
    if (kind === 'deadline') return label;
    return group === 'ALL' ? round : `${round} ${group}`;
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
 * When a slot stops taking registrations: about an hour before the next round begins.
 * Null for the last round, which stays open.
 */
export function slotCloses(slots, slot) {
    const later = slots.filter(item => item.round > slot.round).map(item => toInstant(item.time));
    return later.length ? Math.min(...later) - HOUR : null;
}

/**
 * Who can register while `slot` is the latest to open. Slots stay open for their whole
 * round, so it names every year let in so far, or just the round once all of them are.
 */
export function openSlotLabel(slots, slot) {
    const round = slots.filter(item => item.round === slot.round);
    if (slot === round.at(-1)) return `${slot.round} open now`;
    return `${slot.round} open to ${slot.group.replace(/\+$/, '')}+`;
}

/** The next time a slot opens, a round closes, or the term ends. Null when nothing is left. */
export function nextSlotChange(summary, now) {
    const slots = getSlots(summary);
    const times = [
        ...summary.milestones.map(item => toInstant(item.time)),
        ...slots.map(slot => slotCloses(slots, slot)),
        summary.termEnd && toInstant(summary.termEnd),
    ].filter(time => time > now);
    return times.length ? Math.min(...times) : null;
}

/**
 * The slot open now for a year, otherwise its next one. Priorities are cumulative: a
 * student listed in one round may register in every later one. `year` is null when
 * unknown; then only a first round open to everyone has a slot.
 */
export function readerOpening(slots, year, firstRound, now) {
    const mine = slots.filter(slot => slot.group === 'ALL' || yearInGroup(year, slot.group));
    const own = [];
    for (const slot of mine) {
        if (slot.round >= firstRound && own.at(-1)?.round !== slot.round) own.push(slot);
    }
    if (own[0]?.round !== firstRound) return null;
    return own.find(slot => {
        const closes = slotCloses(slots, slot);
        return toInstant(slot.time) > now || closes === null || now < closes;
    }) ?? null;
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
