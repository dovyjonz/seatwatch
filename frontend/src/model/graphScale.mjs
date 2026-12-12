import { getHistoricalMilestoneAlignment } from '../historicalComparison.mjs';
import { formatDuration } from './format.mjs';
import { toInstant } from './slots.mjs';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const EARLY = 5 * MINUTE;
const MIDDLE = 30 * MINUTE;
const LATE = 120 * MINUTE;

export const GRAPH_FRAME = { height: 262, axis: 58, start: 74, right: 24, top: 44, base: 214 };
const { axis, start, right, top, base } = GRAPH_FRAME;

const almaty = { timeZone: 'Asia/Almaty' };
const clock = new Intl.DateTimeFormat('en-GB', { ...almaty, timeStyle: 'short' });
const date = new Intl.DateTimeFormat('en-GB', { ...almaty, day: 'numeric', month: 'short', weekday: 'short' });
const calendarDay = new Intl.DateTimeFormat('en-GB', { ...almaty, dateStyle: 'short' });
const weekday = new Intl.DateTimeFormat('en-GB', { ...almaty, weekday: 'short' });
const number = new Intl.NumberFormat('en-US');

export function formatGraphNumber(value) {
    return typeof value === 'number' ? number.format(value).replace('-', '−') : '—';
}

export function formatGraphTime(t, reference = t) {
    const hhmm = clock.format(t);
    return calendarDay.format(t) === calendarDay.format(reference) ? hhmm : `${weekday.format(t)} ${hhmm}`;
}

export function formatSlotDate(t, previous, { labelWidth = 0, maxWidth = Infinity } = {}) {
    const hhmm = clock.format(t);
    if (typeof previous === 'number' && calendarDay.format(t) === calendarDay.format(previous)) return hhmm;
    const dayLabel = labelWidth > maxWidth ? weekday.format(t) : date.format(t).replace(',', '');
    return `${dayLabel} ${hhmm}`;
}

export function beforeLabelX(before, fiveMinute) {
    const overlap = before.x + before.width + 2 - fiveMinute.x;
    return axis - Math.max(0, overlap);
}

/** Choose a clear span between the reference line and the other vertical rules. */
export function graphLabelAnchor(referenceX, width, plotEnd, rules, preferred = 'start') {
    const gap = 7;
    const boundaries = [axis, referenceX, plotEnd, ...rules].sort((a, b) => a - b);
    const spans = boundaries.slice(1).map((end, index) => ({ start: boundaries[index], end }));
    const fits = span => span.end - span.start >= width + 2 * gap;
    const right = spans.find(span => span.start >= referenceX && fits(span));
    const left = spans.findLast(span => span.end <= referenceX && fits(span));
    if (right && preferred === 'start') return { x: right.start + gap, anchor: 'start' };
    if (left) return { x: left.end - gap, anchor: 'end' };
    if (preferred === 'end') {
        const compactGap = 4;
        const compact = spans.findLast(span => span.end <= referenceX && span.end - span.start >= width + 2 * compactGap);
        if (compact) return { x: compact.end - compactGap, anchor: 'end' };
    }
    if (right) return { x: right.start + gap, anchor: 'start' };
    // At narrower chart widths even a whole slot may be smaller than the label.
    return plotEnd - referenceX >= width + gap
        ? { x: referenceX + gap, anchor: 'start' }
        : { x: referenceX - gap, anchor: 'end' };
}

/** Keep each annotation as close to its data mark as the other measured labels allow. */
export function graphLabelOffsets(labels, obstacles, strokes, plotEnd) {
    const gap = 2;
    const positioned = [...obstacles];
    const requiredStrokes = strokes.filter(box => !box.fullHeightRule);
    function clearY(label, boxes) {
        const { x, y, width, height } = label;
        const preferred = clamp(y, top, base - height);
        const blocked = boxes.filter(box => x < box.x + box.width + gap && box.x < x + width + gap)
            .map(box => [box.y - height - gap, box.y + box.height + gap])
            .sort(([a], [b]) => a - b);
        const merged = [];
        for (const [from, to] of blocked) {
            const last = merged.at(-1);
            if (last && from < last[1]) last[1] = Math.max(last[1], to);
            else merged.push([from, to]);
        }
        const conflict = merged.find(([from, to]) => preferred > from && preferred < to);
        if (!conflict) return preferred;
        return conflict.filter(candidate => candidate >= top && candidate + height <= base)
            .sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0];
    }

    function closestPosition(label, requiredBoxes, allBoxes) {
        // A rule that spans the plot can block every y at this anchor.
        const y = clearY(label, allBoxes) ?? clearY(label, requiredBoxes);
        if (y !== undefined) return { x: label.x, y };
        // The preferred x has no open lane. Try the nearest horizontal edge
        // where an obstacle stops constraining y, keeping the label in the plot.
        const { width } = label;
        const edges = new Set([axis, plotEnd - width]);
        for (const box of requiredBoxes) {
            edges.add(box.x - width - gap);
            edges.add(box.x + box.width + gap);
        }
        const candidates = [...edges].filter(x => x >= axis && x + width <= plotEnd)
            .sort((a, b) => Math.abs(a - label.x) - Math.abs(b - label.x));
        for (const x of candidates) {
            const y = clearY({ ...label, x }, requiredBoxes);
            if (y !== undefined) return { x, y };
        }
        return { x: label.x, y: clamp(label.y, top, base - label.height) };
    }

    return labels.map(label => {
        const position = closestPosition(label, [...positioned, ...requiredStrokes], [...positioned, ...strokes]);
        positioned.push({ ...label, ...position });
        return { x: position.x - label.x, y: position.y - label.y };
    });
}

export function slotName(slot) {
    return `${slot.round} ${slot.group}`;
}

/** @typedef {{kind: 'slot' | 'deadline', label: string, round: string | null, group: string | null}} Milestone */

/** @param {{milestones: readonly (Milestone & {time: string})[], termEnd: string | null}} summary */
export function graphSchedule(summary) {
    return {
        milestones: summary.milestones.map(({ time, kind, label, round, group }) => ({
            t: toInstant(time), kind, label, round, group,
        })),
        termEnd: summary.termEnd ? toInstant(summary.termEnd) : undefined,
    };
}

export function milestoneName(milestone) {
    return milestone.kind === 'deadline' ? milestone.label : slotName(milestone);
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function lastAtOrBefore(items, t, getTime) {
    let low = 0;
    let high = items.length;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (getTime(items[mid]) <= t) low = mid + 1;
        else high = mid;
    }
    return low - 1;
}

export function valueAt(points, t) {
    return points[lastAtOrBefore(points, t, point => point[0])]?.[1] ?? null;
}

/**
 * All inputs use epoch milliseconds. Milestones are chronological.
 * @param {readonly {t: number, kind: 'slot' | 'deadline'}[]} milestones
 * @param {number} width
 * @param {{before?: number, termEnd?: number}} [options]
 */
export function createTimeScale(milestones, width, { before, termEnd } = {}) {
    const first = milestones[0].t;
    const last = milestones.at(-1);
    const end = termEnd ?? (last.t + (last.kind === 'deadline' ? DAY : 7 * DAY));
    const beforeStart = Math.min(before ?? first, first - MINUTE);
    const plotEnd = width - right;
    const columnWidth = (plotEnd - start) / milestones.length;
    const milestoneIndex = t => lastAtOrBefore(milestones, t, milestone => milestone.t);
    const columnX = index => start + index * columnWidth;
    function duration(index) {
        const milestone = milestones[index];
        const next = milestones[index + 1];
        // Keep the long registration interval and the time between deadlines visible.
        if (!next) return end - milestone.t;
        if (milestone.kind === 'deadline' || next.kind === 'deadline') return next.t - milestone.t;
        return LATE;
    }

    function fraction(t, index) {
        const elapsed = Math.max(0, t - milestones[index].t);
        const span = duration(index);
        if (elapsed >= span) return 1;
        if (span <= MIDDLE) return elapsed / span;
        if (elapsed <= EARLY) return 0.2 * elapsed / EARLY;
        if (elapsed <= MIDDLE) return 0.2 + 0.3 * (elapsed - EARLY) / (MIDDLE - EARLY);
        return 0.5 + 0.5 * (elapsed - MIDDLE) / (span - MIDDLE);
    }

    function timeAt(index, f) {
        const start = milestones[index].t;
        const span = duration(index);
        if (span <= MIDDLE) return start + f * span;
        if (f <= 0.2) return start + f / 0.2 * EARLY;
        if (f <= 0.5) return start + EARLY + (f - 0.2) / 0.3 * (MIDDLE - EARLY);
        const t = start + MIDDLE + (f - 0.5) / 0.5 * (span - MIDDLE);
        return Math.min(t, milestones[index + 1]?.t ?? end);
    }

    function xAt(t) {
        const index = milestoneIndex(t);
        if (index < 0) return axis + clamp((t - beforeStart) / (first - beforeStart), 0, 1) * (start - axis);
        return columnX(index) + fraction(t, index) * columnWidth;
    }

    function tAt(x) {
        if (x < start) return beforeStart + clamp((x - axis) / (start - axis), 0, 1) * (first - beforeStart);
        const column = clamp((x - start) / columnWidth, 0, milestones.length);
        // Snapping the boundary also avoids floating point drift one column over.
        const snapped = Math.abs(column - Math.round(column)) < 1e-9 ? Math.round(column) : column;
        const index = Math.min(milestones.length - 1, Math.floor(snapped));
        return Math.round(timeAt(index, snapped - index));
    }

    return { first, beforeStart, end, plotEnd, columnWidth, columnX, milestoneIndex, fraction, timeAt, xAt, tAt };
}

export function createValueScale(peak) {
    // Use two round grid values and a little headroom over the highest series point.
    const half = Math.max(1, peak / 2);
    const magnitude = 10 ** Math.floor(Math.log10(half));
    const step = [1, 2, 2.5, 3, 5, 10].map(value => value * magnitude)
        .reduce((best, value) => Math.abs(half - value) < Math.abs(half - best) ? value : best);
    const max = Math.max(step * 2, Math.ceil(peak * 1.05 / (step / 10)) * (step / 10));
    return { max, ticks: [0, step, step * 2], yAt: value => base - value / max * (base - top) };
}

function alignPreviousSlots(slots, previousSlots) {
    if (slots.length === previousSlots.length) return slots.map((_, index) => index);
    // Match the compound label so the same group appearing in two rounds is distinct.
    const milestones = items => items.map((slot, index) => ({ time: slot.t, label: slotName(slot), index }));
    const matches = getHistoricalMilestoneAlignment({
        historicalMilestones: milestones(previousSlots),
        currentMilestones: milestones(slots),
    });
    const byIndex = new Map(matches.map(({ historical, current }) => [current.index, historical.index]));
    return slots.map((_, index) => byIndex.get(index) ?? null);
}

export function alignPreviousMilestones(milestones, previous) {
    const slotEntries = items => items.flatMap((item, index) => item.kind === 'slot' ? [{ ...item, index }] : []);
    const slots = slotEntries(milestones);
    const priorSlots = slotEntries(previous);
    const alignment = alignPreviousSlots(slots, priorSlots);
    const bySlot = new Map(slots.map(({ index }, slot) => [index, priorSlots[alignment[slot]]?.index]));
    const byDeadline = new Map(previous.flatMap((item, index) => item.kind === 'deadline' ? [[item.label, index]] : []));
    return milestones.map((item, index) => (item.kind === 'slot' ? bySlot.get(index) : byDeadline.get(item.label)) ?? null);
}

export function rescalePrevious(taken, capacity, currentCapacity) {
    if (typeof taken !== 'number' || !capacity || typeof currentCapacity !== 'number') return null;
    return taken / capacity * currentCapacity;
}

export function buildPreviousSeries(milestones, scale, previous, currentCapacity) {
    const { milestones: priorMilestones, taken, capacity } = previous;
    const prior = createTimeScale(priorMilestones, scale.plotEnd + right, {
        before: Math.min(taken[0]?.[0] ?? Infinity, capacity[0]?.[0] ?? Infinity),
        termEnd: previous.termEnd,
    });
    const alignment = alignPreviousMilestones(milestones, priorMilestones);
    const segments = [];
    const times = [...new Set([...taken, ...capacity].map(([t]) => t))].sort((a, b) => a - b);

    function addSegment(priorStart, priorEnd, xAt, xEnd, join) {
        const points = [[priorStart, valueAt(taken, priorStart), valueAt(capacity, priorStart)]];
        for (const t of times) {
            if (t > priorStart && t < priorEnd) points.push([t, valueAt(taken, t), valueAt(capacity, t)]);
        }
        let segment;
        for (const [t, takenAt, capAt] of points) {
            const value = rescalePrevious(takenAt, capAt, currentCapacity);
            if (value === null) {
                if (segment) {
                    segment.push([xAt(t), segment.at(-1)[1]]);
                    segments.push(segment);
                    segment = undefined;
                }
                continue;
            }
            (segment ??= []).push([xAt(t), value]);
        }
        if (!segment) return;
        segment.push([xEnd, segment.at(-1)[1]]);
        const preceding = segments.at(-1);
        if (join && preceding?.at(-1)[0] === segment[0][0]) preceding.push(...segment);
        else segments.push(segment);
    }

    addSegment(prior.beforeStart, prior.first, prior.xAt, start, false);
    alignment.forEach((priorIndex, index) => {
        if (priorIndex === null) return;
        const priorStart = priorMilestones[priorIndex].t;
        const priorEnd = priorMilestones[priorIndex + 1]?.t ?? prior.end + 1;
        const column = scale.columnX(index);
        const join = index === 0 ? priorIndex === 0 : alignment[index - 1] === priorIndex - 1;
        addSegment(priorStart, priorEnd, t => column + prior.fraction(t, priorIndex) * scale.columnWidth,
            scale.columnX(index + 1), join);
    });

    function takenAt(t) {
        const index = scale.milestoneIndex(t);
        if (index < 0) {
            const fraction = (t - scale.beforeStart) / (scale.first - scale.beforeStart);
            return valueAt(taken, prior.beforeStart + fraction * (prior.first - prior.beforeStart));
        }
        const priorIndex = alignment[index];
        if (priorIndex === null) return null;
        const priorTime = Math.min(prior.timeAt(priorIndex, scale.fraction(t, index)),
            (priorMilestones[priorIndex + 1]?.t ?? prior.end + 1) - 1);
        return valueAt(taken, priorTime);
    }
    return { segments, takenAt };
}

export function mergeGraphMarkers(markers, plotWidth) {
    const groups = [];
    let previousX = -Infinity;
    for (const marker of [...markers].sort((a, b) => a.x - b.x)) {
        if (marker.x - previousX < 8) {
            const group = groups.at(-1);
            group.count += 1;
            group.label = `${group.count} changes`;
            if (group.colour !== marker.colour) group.colour = 'ink';
        } else {
            groups.push({ ...marker, count: 1 });
        }
        previousX = marker.x;
    }

    // Use successive lanes for nearby labels and reuse lanes for dense charts.
    const lanes = Array.from({ length: 7 }, () => []);
    return groups.map((marker, index) => {
        const anchor = marker.x > axis + 0.75 * plotWidth ? 'end' : 'start';
        const length = (marker.label?.length ?? 0) * 6.5;
        const left = anchor === 'end' ? marker.x - 5 - length : marker.x + 5;
        const rightEdge = left + length;
        const preferred = Math.min(index, lanes.length - 1);
        const fits = lane => lane.every(([a, b]) => rightEdge + 8 <= a || left >= b + 8);
        const available = lanes.findIndex(fits);
        const lane = fits(lanes[preferred]) || available === -1 ? preferred : available;
        lanes[lane].push([left, rightEdge]);
        return { ...marker, anchor, lane, y: top + 38 + lane * 18 };
    });
}

export function formatGraphReadout({ t, now, termState, slots, taken, capacity, prevName, prevTaken }) {
    const index = lastAtOrBefore(slots, t, slot => slot.t);
    const slot = slots[index];
    const next = slots[index + 1];
    const minutes = slot ? Math.floor((t - slot.t) / MINUTE) : 0;
    let context = slot ? slotName(slot) : `before ${slots[0].round}`;
    if (minutes >= 120 && next) context += ` → ${slotName(next)}`;
    else if (minutes > 0) context += ` +${formatDuration(minutes)}`;

    const time = termState === 'ended' ? formatSlotDate(t, undefined) : formatGraphTime(t, now);
    const parts = [time, context, `${formatGraphNumber(taken)} of ${formatGraphNumber(capacity)} taken`];
    if (prevName && typeof prevTaken === 'number') parts.push(`${prevName} ${formatGraphNumber(prevTaken)}`);
    return parts.join(', ');
}

export function buildRegistrationUnavailableIntervals(points, domainEnd) {
    const intervals = [];
    let start = null;
    let limitingTypes = new Set();
    for (const point of points || []) {
        if (!Number.isFinite(point?.x)) continue;
        if (point.registrationUnavailable) {
            if (start === null) start = point.x;
            for (const value of point.limitingTypes || []) limitingTypes.add(value);
            continue;
        }
        if (start !== null && point.x > start) {
            intervals.push({ xMin: start, xMax: point.x, limitingTypes: [...limitingTypes] });
        }
        start = null;
        limitingTypes = new Set();
    }
    if (start !== null && Number.isFinite(domainEnd) && domainEnd > start) {
        intervals.push({ xMin: start, xMax: domainEnd, limitingTypes: [...limitingTypes] });
    }
    return intervals;
}
