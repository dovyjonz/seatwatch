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
    capRaised: 2, capCut: 2, reopenedByCap: 2, capReverted: 2, added: 2,
    reopened: 3,
};

const graphColours = {
    people: 'var(--ink)', dn: 'var(--down)', up: 'var(--up)', mu: 'var(--ink-2)',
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
        return `in ${label}${minutes ? ` ${delta(minutes)} min` : ''}`;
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

function describeReopen(change, context, count, at) {
    if (!change.repeats) {
        return {
            colour: 'up', chip: `Reopened ${count}${at}`, watch: `reopened ${count}`,
            marker: change.value > 1 ? count : '', overview: 'Reopened', overviewValue: count,
        };
    }
    const times = `×${number.format(change.repeats)}`;
    const today = day.format(timestamp(change, context)) === day.format(referenceTime(context));
    const when = context.termState !== 'ended' && today ? ' today' : at;
    return {
        colour: 'up', chip: `Reopened ${times}, ${count}${when}`,
        watch: `reopened ${times}`, overview: 'Reopened', overviewValue: count, overviewSuffix: ' total',
    };
}

function describeCut(over, count, at) {
    const excess = over ? `over by ${number.format(over)}` : '';
    const suffix = excess ? `, ${excess}` : '';
    return {
        colour: 'dn', chip: `Cap ${count}${suffix || at}`,
        watch: `cap ${count}${suffix}`, marker: count, overview: 'Cut', overviewValue: count, overviewSuffix: suffix,
    };
}

function describeProfessorReplacement(change, context, at) {
    const { old } = change;
    const since = context.termState === 'ended' ? '' : delta(seatsSince(change, context));
    const suffix = since ? `${since} since` : '';
    const was = `, was ${old}${suffix ? `, ${suffix}` : ''}`;
    return {
        colour: 'people', chip: `New${at}${was}`, history: `New professor, ${change.new}${was}`,
        strike: old, watch: 'new professor', marker: 'prof',
        overview: 'New professor', overviewValue: suffix,
        overviewColour: since.startsWith('−') ? 'dn' : 'up',
    };
}

function describe(change, context, time = '') {
    const { kind, section, value, old, over, related } = change;
    const count = delta(value);
    const at = time ? ` ${time}` : '';
    switch (kind) {
        case 'reopened':
            return describeReopen(change, context, count, at);
        case 'capRaised':
            return {
                colour: 'up', chip: `Cap ${count}${at}`, watch: `cap ${count}`,
                marker: count, overview: 'Raised', overviewValue: count,
            };
        case 'reopenedByCap':
            return {
                colour: 'up', chip: `Reopened by cap ${count}`, watch: `reopened by cap ${count}`,
                marker: count, overview: 'Raised (was full)', overviewValue: count,
            };
        case 'capCut':
            return describeCut(over, count, at);
        case 'capReverted': {
            const text = `Cap ${delta(Math.abs(value))} then ${delta(-Math.abs(value))}`;
            return {
                colour: 'mu', chip: text, history: text,
                marker: '', overview: 'Cap changed and reverted',
            };
        }
        case 'added':
            return {
                colour: 'up', chip: `Added${at}`, watch: `added ${count}`,
                marker: count, overview: 'Added', overviewValue: count,
            };
        case 'removed': {
            const loss = delta(-Math.abs(value));
            return {
                colour: 'dn', chip: `Removed${at}`, watch: `removed ${loss}`,
                marker: loss, overview: 'Removed', overviewValue: loss,
            };
        }
        case 'moved':
            return {
                colour: 'mu', chip: `Moved from ${related}${at}`, watch: `moved to ${section}`,
                watchSection: related, marker: 'moved', overview: `Moved ${related} → ${section}`,
            };
        case 'replaced':
            return {
                colour: 'mu', chip: `Replaces ${related}, cap ${count}`,
                watch: `→ ${section}, ${count}`, watchSection: related,
                changeColour: value > 0 ? 'up' : 'dn', marker: count,
                overview: `Replaced ${related} → ${section}`, overviewValue: count,
            };
        case 'typeChanged': {
            const type = typeSuffix(section);
            const name = context.sectionTypeNames?.[type] ?? type;
            return {
                colour: 'mu', chip: `Was ${related}`, watch: `now ${name.toLowerCase()}`,
                watchSection: related, overview: `Type ${typeSuffix(related)} → ${type}`,
            };
        }
        case 'profAssigned':
            return {
                colour: 'people', chip: `Assigned${at}`, watch: 'professor assigned',
                marker: 'prof', overview: 'Professor assigned', history: `Professor assigned, ${change.new}`,
            };
        case 'profReplaced':
            return describeProfessorReplacement(change, context, at);
        case 'profNowTBA': {
            const text = `Now TBA, was ${old}`;
            return {
                colour: 'people', chip: text, history: text, strike: old,
                watch: 'professor now TBA', marker: 'prof', overview: 'Professor removed',
            };
        }
        case 'coTeacher': {
            const { names, action } = coTeacherChange(change);
            return {
                colour: 'people', chip: `${names}${at}`, watch: names, history: `Co-teacher, ${names}`,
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

function reopenGroups(changes, context) {
    return Object.groupBy(changes.filter(change => change.kind === 'reopened'), change => (
        JSON.stringify([change.course, change.section, day.format(timestamp(change, context))])
    ));
}

function groupReopens(changes, context) {
    const reopens = Object.values(reopenGroups(changes, context)).map(group => {
        const latest = group.toSorted(newestFirst)[0];
        if (group.length === 1) return latest;
        return {
            ...latest, repeats: group.length,
            value: group.reduce((sum, change) => sum + change.value, 0),
        };
    });
    return [...changes.filter(change => change.kind !== 'reopened'), ...reopens];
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

/**
 * Section chips for one section, in display order.
 *
 * Context uses the change list's ISO timestamps and chronological registration slots.
 * `now` is the display reference (defaults to the latest observation). `sectionHistory` is
 * keyed by course code, then section code, with chronological {timestampIdx, enrollment} points.
 * All returned text is plain text. `strike` identifies the former name to render in <s>.
 */
export function sectionChips(changes, context) {
    const ordered = groupReopens(activeChanges(classified(changes), context), context).toSorted(chipOrder);
    const timesShown = new Set();
    const chips = ordered.slice(0, 2).map(change => {
        const time = timesShown.has(change.t) ? '' : eventTime(change, context);
        const { chip, colour, strike } = describe(change, context, time);
        if (time && chip.includes(time)) timesShown.add(change.t);
        return { text: chip, className: colour, ...(strike ? { strike } : {}) };
    });
    if (ordered.length > 2) chips.push({ text: moreText(ordered.length - 2), className: 'mu' });
    return chips;
}

/** Watch notes for one course. The first note names the section. */
export function watchRow(changes, context) {
    if (context.termState === 'ended') return [];
    const visible = groupReopens(activeChanges(classified(changes), context), context)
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
    const colour = Object.values(graphColours).find(candidate => (
        markers.some(marker => marker.colour === candidate)
    ));
    return { t: first.t, colour, label: `${number.format(count)} changes`, count };
}

/** Markers in chronological order. Geometry and lane placement belong to the graph. */
export function graphMarkers(changes, context) {
    const visible = classified(changes).toSorted((a, b) => newestFirst(b, a));
    const unlabelled = new Set(Object.values(reopenGroups(visible, context))
        .filter(group => group.length > 1).flat());
    return [...Map.groupBy(visible, change => change.t).values()].flatMap(group => {
        const t = timestamp(group[0], context);
        if (capBatch(group)) {
            return [{ t, colour: graphColours.up, label: `${number.format(group.length)} sections`, count: group.length }];
        }
        const markers = group.flatMap(change => {
            const description = describe(change, context);
            if (description.marker === undefined) return [];
            return [{
                t, colour: graphColours[description.changeColour ?? description.colour],
                label: unlabelled.has(change) ? '' : description.marker,
            }];
        });
        const marker = mergeGraphMarkers(markers);
        return marker ? [marker] : [];
    });
}

/**
 * Overview rows grouped by observation, newest first, for the supplied day window.
 * When present, place `value` after a space and style only it with `className`.
 * Append `suffix` unchanged as plain text.
 */
export function overviewRows(changes, context) {
    const visible = groupReopens(classified(changes), context)
        .filter(change => change.kind !== 'reopened' || change.value > 1).toSorted(newestFirst);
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

/** One unabridged entry for All changes, including events whose chips expired. */
export function allChangesEntry(change, context) {
    const description = describe(change, context);
    if (!description && change.kind !== 'filled') return null;
    const observed = timestamp(change, context);
    const slot = slotAt(observed, context.slots ?? []);
    const minutes = slot ? Math.floor((observed - Date.parse(slot.time)) / 60_000) : Infinity;
    const time = minutes < 60 ? `+${minutes} min` : `${historyDay.format(observed).replace(',', '')} ${clock.format(observed)}`;
    const { overview, overviewValue, overviewSuffix = '', history, strike } = description ?? {};
    let text = history ?? `${overview}${overviewValue ? ` ${overviewValue}` : ''}${overviewSuffix}`;
    if (change.kind === 'filled') text = 'filled';
    if (change.kind === 'reopened') {
        text = `reopened ${number.format(change.value)} ${change.value === 1 ? 'seat' : 'seats'}`;
    }
    return {
        section: change.section, time, text,
        ...(strike ? { strike } : {}),
    };
}
