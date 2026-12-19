import { changeRange } from './changeTime.mjs';
import { sectionTypeName } from './sectionTypes.mjs';
import { formatDuration } from './format.mjs';

const almaty = { timeZone: 'Asia/Almaty' };
const day = new Intl.DateTimeFormat('en-US', { ...almaty, dateStyle: 'short' });
const weekday = new Intl.DateTimeFormat('en-US', { ...almaty, weekday: 'short' });
const historyDay = new Intl.DateTimeFormat('en-GB', {
    ...almaty, weekday: 'short', day: 'numeric', month: 'short',
});
const clock = new Intl.DateTimeFormat('en-GB', {
    ...almaty, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const number = new Intl.NumberFormat('en-US');
const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero' });

const rank = {
    removed: 0, moved: 0, replaced: 0, typeChanged: 0,
    profAssigned: 1, profReplaced: 1, profNowTBA: 1, coTeacher: 1,
    capRaised: 2, capCut: 2, capReverted: 2, added: 2,
};

function delta(value) {
    return value ? signed.format(value).replace('-', '−') : '';
}

function timestamp(change, { timestamps }) {
    return Date.parse(timestamps[change.t]);
}

function slotAt(time, slots) {
    return slots.findLast(slot => Date.parse(slot.time) <= time);
}

function referenceTime({ timestamps, now = timestamps.at(-1) }) {
    return new Date(now).getTime();
}

export function eventTime(change, context) {
    const time = timestamp(change, context);
    if (context.termState === 'ended') {
        const slot = slotAt(time, context.slots ?? []);
        if (!slot) return 'before P1';
        const minutes = Math.floor((time - Date.parse(slot.time)) / 60_000);
        const label = [slot.round, slot.group].filter(Boolean).join(' ');
        return `in ${label}${minutes ? ` +${formatDuration(minutes)}` : ''}`;
    }
    const sameDay = day.format(time) === day.format(referenceTime(context));
    return sameDay ? clock.format(time) : `${weekday.format(time)} ${clock.format(time)}`;
}

function activeChanges(changes, context) {
    if (context.termState === 'ended') return changes;
    const now = referenceTime(context);
    const slot = slotAt(now, context.slots ?? []);
    const start = slot ? Date.parse(slot.time) : -Infinity;
    return changes.filter(change => {
        const time = timestamp(change, context);
        return time >= start && time <= now;
    });
}

function seatsSince(change, { sectionHistory = {} }) {
    const history = sectionHistory[change.course]?.[change.section];
    const atChange = history?.findLast(point => point.timestampIdx <= change.t);
    return atChange ? history.at(-1).enrollment - atChange.enrollment : 0;
}

function coTeacherChange({ old, new: next }) {
    const before = old.split(', ');
    const after = next.split(', ');
    const added = after.filter(name => !before.includes(name));
    const removed = before.filter(name => !after.includes(name));
    return {
        names: [...added.map(name => `+ ${name}`), ...removed.map(name => `− ${name}`)].join(', '),
        action: added.length && removed.length ? 'changed' : added.length ? 'added' : 'dropped',
    };
}

function typeSuffix(section) {
    return section.replace(/^\d+/, '');
}

function describeCut(over, count) {
    const excess = over ? `over by ${number.format(over)}` : '';
    const suffix = excess ? `, ${excess}` : '';
    return {
        colour: 'dn',
        watch: `cap ${count}${suffix}`, marker: count, overview: 'Cut', overviewValue: count, overviewSuffix: suffix,
    };
}

function describeProfessorReplacement(change, context) {
    const { old } = change;
    const since = context.termState === 'ended' ? '' : delta(seatsSince(change, context));
    const suffix = since ? `${since} since` : '';
    const was = `, was ${old}${suffix ? `, ${suffix}` : ''}`;
    return {
        colour: 'people', history: `New professor, ${change.new}${was}`,
        strike: old, watch: 'new professor', marker: 'prof',
        overview: 'New professor', overviewValue: suffix,
        overviewColour: since.startsWith('−') ? 'dn' : 'up',
    };
}

function describe(change, context) {
    const { kind, section, value, old, over, related } = change;
    const count = delta(value);
    switch (kind) {
        case 'capRaised':
            // From 0, the registrar listed the section without seats.
            if (old === 0) return {
                colour: 'up', watch: `seats opened, ${number.format(change.new)}`,
                marker: count, overview: 'Seats opened', overviewValue: number.format(change.new),
            };
            return {
                colour: 'up', watch: `cap ${count}`,
                marker: count, overview: 'Raised', overviewValue: count,
            };
        case 'capCut':
            if (change.new === 0) return {
                colour: 'dn', watch: 'seats removed', marker: count, overview: 'Seats removed',
            };
            return describeCut(over, count);
        case 'capReverted': {
            const text = `Cap ${delta(Math.abs(value))} then ${delta(-Math.abs(value))}`;
            return {
                colour: 'mu', history: text,
                marker: '', overview: 'Cap changed and reverted',
            };
        }
        case 'added':
            return {
                colour: 'up', watch: `added ${count}`,
                marker: count, overview: 'Added', overviewValue: count,
            };
        case 'removed': {
            const loss = delta(-Math.abs(value));
            return {
                colour: 'dn', watch: `removed ${loss}`,
                marker: loss, overview: 'Removed', overviewValue: loss,
            };
        }
        case 'moved':
            return {
                colour: 'mu', watch: `moved to ${section}`,
                watchSection: related, marker: 'moved', overview: `Moved ${related} → ${section}`,
            };
        case 'replaced':
            return {
                colour: 'mu',
                watch: `→ ${section}, ${count}`, watchSection: related,
                changeColour: value > 0 ? 'up' : 'dn', marker: count,
                overview: `Replaced ${related} → ${section}`, overviewValue: count,
            };
        case 'typeChanged': {
            const type = typeSuffix(section);
            const name = sectionTypeName({ sectionTypeNames: context.sectionTypeNames ?? {} }, type);
            return {
                colour: 'mu', watch: `now ${name.toLowerCase()}`,
                watchSection: related, overview: `Type ${typeSuffix(related)} → ${type}`,
            };
        }
        case 'profAssigned':
            return {
                colour: 'people', watch: 'professor assigned',
                marker: 'prof', overview: 'Professor assigned', history: `Professor assigned, ${change.new}`,
            };
        case 'profReplaced':
            return describeProfessorReplacement(change, context);
        case 'profNowTBA': {
            const text = `Now TBA, was ${old}`;
            return {
                colour: 'people', history: text, strike: old,
                watch: 'professor now TBA', marker: 'prof', overview: 'Professor removed',
            };
        }
        case 'coTeacher': {
            const { names, action } = coTeacherChange(change);
            return {
                colour: 'people', watch: names, history: `Co-teacher, ${names}`,
                marker: 'prof', overview: `Co-teacher ${action}`,
            };
        }
        default:
            return null;
    }
}

function newestFirst(a, b) {
    return b.t - a.t;
}

function chipOrder(a, b) {
    return rank[a.kind] - rank[b.kind] || newestFirst(a, b);
}

function classified(changes) {
    return changes.filter(change => Object.hasOwn(rank, change.kind));
}

function moreText(count) {
    return `${delta(count)} more`;
}

function capBatch(changes) {
    return changes.length > 1 && changes.every(change => (
        change.kind === 'capRaised' && change.t === changes[0].t && change.course === changes[0].course
    )) && new Set(changes.map(change => change.section)).size === changes.length;
}

function batchDelta(changes) {
    return delta(changes.reduce((sum, change) => sum + change.value, 0));
}

/** Watch notes for one course. The first note names the section. */
export function watchRow(changes, context) {
    if (context.termState === 'ended') return [];
    const visible = activeChanges(classified(changes), context)
        .filter(change => change.kind !== 'capReverted').toSorted(chipOrder);
    if (capBatch(visible)) {
        return [{ text: `${number.format(visible.length)} sections cap ${batchDelta(visible)}`, className: 'up' }];
    }
    const limit = visible.length > 2 ? 1 : 2;
    let previousSection;
    const notes = visible.slice(0, limit).map(change => {
        const description = describe(change, context);
        const section = description.watchSection ?? change.section;
        const text = section === previousSection ? description.watch : `${section} ${description.watch}`;
        previousSection = section;
        return { text, className: description.changeColour ?? description.colour };
    });
    if (visible.length > limit) notes.push({ text: moreText(visible.length - limit), className: 'mu' });
    return notes;
}

/** Combine markers that the graph has positioned less than 8 px apart. */
export function mergeGraphMarkers(markers) {
    const first = markers[0];
    if (markers.length < 2) return first ?? null;
    const count = markers.reduce((sum, marker) => sum + (marker.count ?? 1), 0);
    return { t: first.t, label: `${number.format(count)} changes`, count };
}

/** Markers in chronological order. Geometry and lane placement belong to the graph. */
export function graphMarkers(changes, context) {
    const visible = classified(changes).toSorted((a, b) => newestFirst(b, a));
    return [...Map.groupBy(visible, change => change.t).values()].flatMap(group => {
        const t = timestamp(group[0], context);
        const range = changeRange(t, context.previousSeenAt?.[group[0].t]);
        if (capBatch(group)) {
            return [{ t, label: `${number.format(group.length)} sections`, count: group.length, ...(range ? { range } : {}) }];
        }
        const markers = group.flatMap(change => {
            const description = describe(change, context);
            if (description.marker === undefined) return [];
            return [{ t, label: description.marker }];
        });
        const marker = mergeGraphMarkers(markers);
        return marker ? [{ ...marker, ...(range ? { range } : {}) }] : [];
    });
}

/**
 * Overview rows grouped by observation, newest first, for the supplied day window.
 * When present, place `value` after a space and style only it with `className`.
 * Append `suffix` unchanged as plain text.
 */
export function overviewRows(changes, context) {
    const visible = classified(changes).toSorted(newestFirst);
    return [...Map.groupBy(visible, change => change.t).values()].map(group => {
        const rows = [...Map.groupBy(group, change => change.course).values()].flatMap(courseChanges => {
            if (capBatch(courseChanges)) {
                return [{
                    course: courseChanges[0].course, section: null,
                    text: `${number.format(courseChanges.length)} sections`,
                    value: batchDelta(courseChanges), className: 'up',
                }];
            }
            return courseChanges.map(change => {
                const description = describe(change, context);
                const { overview: text, overviewValue: value, overviewSuffix: suffix } = description;
                const className = description.overviewColour ?? description.changeColour ?? description.colour;
                return {
                    course: change.course, section: change.section, text,
                    ...(value ? { value, className } : {}),
                    ...(suffix ? { suffix } : {}),
                };
            });
        });
        return {
            time: eventTime(group[0], context), rows: rows.slice(0, 5),
            more: rows.length > 5 ? moreText(rows.length - 5) : '',
        };
    });
}

/** One unabridged entry for All changes, including events outside the current slot. */
export function allChangesEntry(change, context) {
    const description = describe(change, context);
    if (!description && change.kind !== 'filled') return null;
    const observed = timestamp(change, context);
    const slot = slotAt(observed, context.slots ?? []);
    const minutes = slot ? Math.floor((observed - Date.parse(slot.time)) / 60_000) : Infinity;
    const time = changeRange(observed, context.previousSeenAt?.[change.t]) ?? (minutes < 60 ? `+${formatDuration(minutes)}` : `${historyDay.format(observed).replace(',', '')} ${clock.format(observed)}`);
    const { overview, overviewValue, overviewSuffix = '', history, strike } = description ?? {};
    const text = change.kind === 'filled' ? 'filled'
        : history ?? `${overview}${overviewValue ? ` ${overviewValue}` : ''}${overviewSuffix}`;
    return {
        section: change.section, time, text,
        ...(strike ? { strike } : {}),
    };
}
