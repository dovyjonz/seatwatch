import { buildSectionActivityTimeline } from '../historicalComparison.mjs';
import { recapMilestones, toInstant } from './slots.mjs';

const seatsLeft = point => Math.max(0, point.c - point.e);

export function seatMovementKind(delta, left) {
    if (delta > 0) return 'seatsReleased';
    return left === 0 ? 'filled' : 'seatsTaken';
}

/**
 * Add these rows to the structural log, omitting its legacy 'filled' rows.
 * slotIndex indexes recapMilestones, or is -1 before the first slot. The
 * observation at the next slot's opening closes the preceding slot.
 */
export function netCourseSeatMovements({ course, detail, timestamps, milestones, asOf }) {
    const slots = recapMilestones(milestones);
    const times = timestamps.map(toInstant);
    const observed = toInstant(asOf);
    if (!Number.isFinite(observed)) return [];
    const bySnapshot = times.map(time => {
        const next = slots.findIndex(slot => toInstant(slot.time) >= time);
        return (next === -1 ? slots.length : next) - 1;
    });
    const rows = [];
    for (const [section, data] of Object.entries(detail.s)) {
        const { intervals } = buildSectionActivityTimeline(section, data, detail.ev, timestamps, detail);
        const totals = new Map();
        for (let index = 1; index < data.h.length; index++) {
            const previous = data.h[index - 1];
            const point = data.h[index];
            if (times[point.i] > observed) break;
            // A removal and re-addition are separate observations of capacity.
            if (!intervals.some(({ start, end }) => start <= previous.i && point.i < end)) continue;
            const left = seatsLeft(point);
            const delta = left - seatsLeft(previous);
            if (!delta) continue;
            const slotIndex = bySnapshot[point.i];
            const seatsLeftDelta = (totals.get(slotIndex)?.seatsLeftDelta ?? 0) + delta;
            totals.set(slotIndex, {
                course, section, slotIndex, timestamp: timestamps[point.i], left, seatsLeftDelta,
            });
        }
        for (const row of totals.values()) {
            if (row.seatsLeftDelta) {
                rows.push({ ...row, kind: seatMovementKind(row.seatsLeftDelta, row.left) });
            }
        }
    }
    return rows.sort((a, b) => toInstant(b.timestamp) - toInstant(a.timestamp));
}

/** Get the change in seats left from the selected slot's opening, by section. */
export function sectionSlotSeatsLeftDelta({ detail, timestamps, milestones, asOf, slotIndex }) {
    const slots = recapMilestones(milestones);
    const start = toInstant(slots[slotIndex]?.time);
    const observed = toInstant(asOf);
    if (!(start <= observed)) return {};
    const next = slots[slotIndex + 1] ?? milestones.find(item => item.label === 'Close');
    const end = next ? Math.min(observed, toInstant(next.time)) : observed;
    const times = timestamps.map(toInstant);
    const opening = times.findLastIndex(time => time <= start);
    const closing = times.findLastIndex(time => time <= end);
    return Object.fromEntries(Object.entries(detail.s).map(([code, section]) => {
        const { intervals } = buildSectionActivityTimeline(code, section, detail.ev, timestamps, detail);
        const continuous = intervals.some(({ start, end }) => start <= opening && closing < end);
        const before = continuous ? section.h.findLast(point => point.i <= opening) : undefined;
        const after = before ? section.h.findLast(point => point.i <= closing) : undefined;
        return [code, after ? seatsLeft(after) - seatsLeft(before) : null];
    }));
}
