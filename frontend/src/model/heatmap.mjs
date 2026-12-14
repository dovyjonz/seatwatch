import {
    buildSectionActivityTimeline, getInstructorAtSnapshot, normalizeInstructorName,
} from '../historicalComparison.mjs';
import { allChangesEntry, sectionChips } from './eventText.mjs';
import { formatDelta, formatNumber } from './format.mjs';
import { compareSections } from './sectionTypes.mjs';
import { fullByLabel, openSlotAt, slotLabel, toInstant } from './slots.mjs';

const sectionOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const markByKind = {
    profAssigned: 'professor', profReplaced: 'professor', profNowTBA: 'professor', coTeacher: 'professor',
    added: 'added', capRaised: 'added', capCut: 'cut',
};

export function heatmapColumns(milestones) {
    return milestones.filter(milestone => milestone.kind === 'slot' || ['Drop', 'Close'].includes(milestone.label));
}

export function defaultHeatmapColumn(state, selectedSlot) {
    const columns = heatmapColumns(state.milestones);
    const chosen = columns.findIndex(slot => slotLabel(slot) === selectedSlot);
    return chosen >= 0 ? chosen : openSlotAt(columns, state.now) ?? 0;
}

export function otherTermSummary({ name, slots, data }, selected) {
    if (!data) return `Not offered in ${name}`;
    const answer = data.answers[slots.findIndex(slot => slotLabel(slot) === selected)];
    if (!answer) return `${name}: no matching slot`;
    return `${name}: ${answer.count ? `${answer.value} sections had seats at this slot` : answer.description}`;
}

function sampleSections(detail, timestamps) {
    return Object.entries(detail.s)
        .sort(([a, x], [b, y]) => compareSections(a, b, x.t, y.t))
        .map(([code, section]) => {
            const activity = buildSectionActivityTimeline(code, section, detail.ev, timestamps, detail);
            return {
                code, section,
                at(index) {
                    return activity.isActiveAt(index) ? section.h.findLast(point => point.i <= index) : undefined;
                },
            };
        });
}

/** Latest classified removals, with raw removal events for sections lacking a classified change. */
export function removedSections(detail, timestamps, changes, changeTimestamps) {
    const removals = new Map();
    for (const change of changes.toSorted((a, b) => toInstant(changeTimestamps[a.t]) - toInstant(changeTimestamps[b.t]))) {
        const code = change.kind === 'removed' ? change.section : change.related;
        if (!code || Object.hasOwn(detail.s, code)) continue;
        const loss = change.kind === 'removed' && Number.isFinite(change.value) ? -Math.abs(change.value) : null;
        removals.set(code, { time: toInstant(changeTimestamps[change.t]), loss });
    }
    for (const { et, sc, timestampIdx } of detail.ev) {
        if (et !== 'section_removed' || timestampIdx === undefined || removals.has(sc) || Object.hasOwn(detail.s, sc)) continue;
        removals.set(sc, { time: toInstant(timestamps[timestampIdx]), loss: null });
    }
    return removals;
}

function removalLines(removals, slots) {
    const groups = new Map();
    for (const [code, { time, loss }] of removals) {
        const slot = openSlotAt(slots, time) ?? -1;
        const group = groups.get(slot) ?? { sections: [], seats: 0 };
        group.sections.push(code);
        group.seats = group.seats === null || loss === null ? null : group.seats + loss;
        groups.set(slot, group);
    }
    return [...groups.entries()].sort(([a], [b]) => a - b).map(([index, { sections, seats }]) => {
        const when = index < 0 ? 'before P1' : `in ${slotLabel(slots[index])}`;
        const total = seats === null ? '' : ` (${formatDelta(seats) || '0'} seats)`;
        return `Removed ${when}: ${sections.sort((a, b) => compareSections(a, b)).join(', ')}${total}`;
    });
}

/** One term's section rows by slot. `marked` holds the changes the reader chose to see. */
export function buildHeatmapTerm({ detail, timestamps, asOf, changes, marked = changes, context, milestones }) {
    const times = timestamps.map(toInstant);
    const observed = toInstant(asOf);
    const { slots } = context;
    const columns = heatmapColumns(milestones);
    const byCell = new Map();
    for (const change of marked) {
        const mark = markByKind[change.kind] ?? (change.kind === 'replaced'
            ? (change.value > 0 ? 'added' : 'cut') : undefined);
        const time = toInstant(context.timestamps[change.t]);
        if (!mark || time > observed) continue;
        const index = openSlotAt(columns, time);
        if (index === null) continue;
        const key = `${change.section}:${index}`;
        const cell = byCell.get(key) ?? { marks: new Set(), events: [] };
        const entry = allChangesEntry(change, context);
        cell.marks.add(mark);
        cell.events.push(`${entry.section} ${entry.text}, ${entry.time}`);
        byCell.set(key, cell);
    }
    const starts = columns.map(column => toInstant(column.time));
    const snapshots = starts.map(start => times.findLastIndex(time => time <= start));
    const rows = sampleSections(detail, timestamps).map(({ code, section, at }) => ({
        code, professor: section.in,
        professorChips: sectionChips(marked.filter(change => change.section === code
            && markByKind[change.kind] === 'professor'), context),
        cells: starts.map((start, index) => {
            const point = start <= observed ? at(snapshots[index]) : undefined;
            const cell = byCell.get(`${code}:${index}`);
            return {
                left: point ? Math.max(0, point.c - point.e) : null,
                capacity: point?.c ?? null,
                marks: [...(cell?.marks ?? [])],
                events: cell?.events ?? [],
            };
        }),
    }));
    const answers = starts.map((start, index) => {
        if (!(start <= observed)) {
            const description = columns[index].kind === 'deadline' ? 'milestone not reached yet' : 'slot not open yet';
            return { value: '—', description, count: '' };
        }
        const open = rows.map(row => row.cells[index].left).filter(left => left > 0);
        const n = formatNumber(open.length);
        const total = formatNumber(rows.length);
        const seats = formatNumber(open.reduce((sum, left) => sum + left, 0));
        return { value: `${n} of ${total}`, description: `sections open, ${seats} seats`, count: `${n}/${total}` };
    });
    return { rows, answers, removals: removalLines(removedSections(detail, timestamps, changes, context.timestamps), slots) };
}

function instructorNames(value) {
    return value.split(', ').filter(normalizeInstructorName);
}

/** Compare each selected-term professor with their active sections at prior slot ends. */
export function buildProfessorRows(detail, prior, timestamps, summary, slots) {
    const professors = new Map();
    for (const [code, section] of Object.entries(detail.s)) {
        for (const name of instructorNames(section.in)) {
            const key = normalizeInstructorName(name);
            const professor = professors.get(key) ?? { name, sections: [], left: 0 };
            professor.sections.push({ code, type: section.t, enrolled: section.ce, capacity: section.cc });
            professor.left += Math.max(0, section.cc - section.ce);
            professors.set(key, professor);
        }
    }

    const times = timestamps.map(toInstant);
    const observed = toInstant(summary.asOf);
    const samples = slots.map((slot, index) => {
        const end = toInstant(slots[index + 1]?.time ?? summary.termEnd ?? summary.asOf);
        return toInstant(slot.time) <= observed ? times.findLastIndex(time => time <= end) : -1;
    });
    const priorNames = new Set();
    const firstFull = new Map();
    const priorSections = sampleSections(prior, timestamps);
    const names = priorSections.map(({ section }) => section.in);
    for (const event of prior.ev) {
        if (event.et === 'instructor_changed') names.push(event.ov ?? '', event.nv ?? '');
    }
    for (const name of names.flatMap(instructorNames)) priorNames.add(normalizeInstructorName(name));
    for (const [slot, snapshot] of samples.entries()) {
        const full = new Map();
        for (const { code, section, at } of priorSections) {
            const point = at(snapshot);
            if (!point) continue;
            for (const name of instructorNames(getInstructorAtSnapshot(code, section, prior.ev, snapshot))) {
                const key = normalizeInstructorName(name);
                full.set(key, (full.get(key) ?? true) && point.e >= point.c);
            }
        }
        for (const [key, closed] of full) {
            if (closed && !firstFull.has(key)) firstFull.set(key, slot);
        }
    }

    return [...professors.entries()].map(([key, professor]) => ({
        ...professor,
        fullByIndex: firstFull.get(key),
        fullBy: priorNames.has(key) ? fullByLabel(slots, firstFull.get(key) ?? -1)
            : { text: '—', className: 'mute', title: `Didn't teach it in ${summary.semester}` },
    })).sort((a, b) => b.left - a.left || sectionOrder.compare(a.name, b.name));
}

/** A neutral sequential fill with a text-color flip past 55% taken. */
export function heatmapFillTone(fraction) {
    const fill = Math.max(0, Math.min(1, fraction));
    if (fill > 0.55) return { share: 73 + (fill - 0.55) / 0.45 * 17, inverse: true };
    return { share: fill / 0.55 * 34, inverse: false };
}
