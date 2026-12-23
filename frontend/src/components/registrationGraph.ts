import { buildCourseSeries } from '../model/courseSeries.mjs';
import { formatNumber } from '../model/format.mjs';
import { heatmapColumns } from '../model/heatmap.mjs';
import { compareSections, sectionGroupName } from '../model/sectionTypes.mjs';
import { slotPosition, slotSample } from '../model/slotChart.mjs';
import { slotLabel, toInstant } from '../model/slots.mjs';
import { renderSlotChart, type Observation, type Track } from './slotChart';
import type { CourseTerm, SlotState } from './courseData';
import { isFull } from '../model/status.mjs';

type Chart = Parameters<typeof renderSlotChart>[0];
type Milestones = ReturnType<typeof heatmapColumns>;
type Series = { taken: [number, number | null][]; capacity: [number, number | null][] };
type CourseGraphOptions = {
    term: CourseTerm;
    state: SlotState;
    previous?: CourseTerm;
    priorName?: string;
    readerSlot?: string;
    removalTime?: number;
    events?: Chart['events'];
};

const percent = new Intl.NumberFormat('en', { style: 'percent' });

export const emptyTrack: Track = { points: [], end: 0 };

/**
 * Every observation of a series, placed in the equal-width slot columns of `target`.
 * Time runs linearly inside each slot, and the last column ends at `asOf`, the last observation.
 * A prior term passes its own milestones as `source`: it takes the same fraction of its slot.
 */
export function buildTrack(source: Milestones, series: Series, asOf: number, target: Milestones = source): Track {
    if (!source.length || !target.length) return emptyTrack;
    const starts = source.map(slot => toInstant(slot.time));
    const columns = new Map<string, number>(target.map((slot, index) => [slotLabel(slot), index]));
    const place = (time: number) => {
        const position = slotPosition(starts, asOf, Math.min(time, asOf)) ?? 0;
        const index = Math.min(source.length - 1, Math.floor(position));
        const column = columns.get(slotLabel(source[index]));
        return column === undefined ? null : column + position - index;
    };
    const points: Observation[] = [];
    let lastMatched = 0;
    // Taken and capacity record only their own changes, so merge them by time.
    const moments = [...new Set([...series.taken, ...series.capacity].map(([t]) => t))].sort((a, b) => a - b);
    let [takenAt, capacityAt] = [0, 0];
    for (const t of moments) {
        if (!(t <= asOf)) break;
        while (series.taken[takenAt + 1]?.[0] <= t) takenAt++;
        while (series.capacity[capacityAt + 1]?.[0] <= t) capacityAt++;
        const taken = series.taken[takenAt]?.[0] <= t ? series.taken[takenAt][1] : null;
        const capacity = series.capacity[capacityAt]?.[0] <= t ? series.capacity[capacityAt][1] : null;
        const x = place(t);
        if (x === null) {
            if (points.at(-1)?.taken !== null) points.push({ t, x: lastMatched, taken: null, capacity: null });
        } else {
            lastMatched = Math.max(lastMatched, x);
            const point: Observation = taken === null || !capacity ? { t, x, taken: null, capacity: null } : { t, x, taken, capacity };
            if (x === 0 && t < starts[0] && points.length && points.at(-1).x === 0) points[points.length - 1] = point;
            else points.push(point);
        }
    }
    const end = place(asOf);
    return { points, end: end === null ? lastMatched : Math.max(lastMatched, end) };
}

/** Overview supplies its aggregated chart data. Course supplies its decoded department series. */
export function renderRegistrationGraph(options: Chart | CourseGraphOptions) {
    if (!('term' in options)) {
        const graph = renderSlotChart(options);
        graph.id = 'registration-graph';
        return graph;
    }

    const { term, state, previous, priorName, readerSlot, removalTime, events } = options;
    const before = state.termState === 'before';
    const shown = before && previous ? previous : term;
    const milestones = heatmapColumns(term.summary.milestones);
    const asOf = Math.min(toInstant(shown.summary.asOf), removalTime ?? Infinity);
    const source = (data: CourseTerm) => buildCourseSeries(data.detail, data.payload.timestamps, data.summary, data.course);
    const { types, defaultType, byType, bySection, unavailable } = source(shown);
    const comparison = previous && !before ? source(previous) : undefined;
    const priorMilestones = previous ? heatmapColumns(previous.summary.milestones) : [];
    const labels = milestones.map(slotLabel);
    const label = before ? previous?.summary.semester : term.summary.semester;
    const captionFor = (track: Track, fullBy = '') => {
        const last = track.points.findLast(point => point.taken !== null);
        return last && `${label}, ${percent.format(last.taken / last.capacity)} taken${before
            ? ' at close.' : `, ${formatNumber(Math.max(0, last.capacity - last.taken))} left.`}${fullBy}`;
    };
    const closed = before ? [] : milestones.map((slot, index) => {
        const start = toInstant(slot.time);
        const end = toInstant(milestones[index + 1]?.time) || asOf;
        return start <= asOf && unavailable.some(([from, to]) => from < end && to > start);
    });
    const views = [...types].sort((a, b) => compareSections('', '', a, b)).map(type => {
        const samples = before ? emptyTrack : buildTrack(milestones, byType.get(type), asOf);
        const priorType = before && previous ? byType.get(type) : comparison?.byType.get(type);
        const prior = priorType ? buildTrack(priorMilestones, priorType, toInstant(previous.summary.asOf), milestones) : emptyTrack;
        // Section codes don't carry over between terms, so one section has no earlier line.
        const sections = before ? [] : [...bySection].filter(([, section]) => section.type === type)
            .sort(([a], [b]) => compareSections(a, b))
            .map(([code, section]) => ({ label: code, current: buildTrack(milestones, section, asOf), prior: emptyTrack }))
            .filter(({ current }) => current.points.some(point => point.taken !== null))
            .map(section => ({ ...section, unavailable: closed, caption: captionFor(section.current) }));
        return { label: sectionGroupName(type), current: samples, prior, unavailable: closed, sections };
    });
    const currentSlot = state.termState === 'live'
        ? milestones.indexOf(state.milestones[state.buildMilestoneIndex]) : -1;
    const defaultView = sectionGroupName(defaultType);
    const hasSeries = state.termState === 'live' && views.length > 0
        || views.some(view => view.current.points.length || view.prior.points.length);
    // Sections without seats are neither full nor open, so they don't count here.
    const withSeats = Object.values(term.detail.s).filter(section => section.cc > 0);
    const allSectionsFull = state.termState === 'ended' && views.length > 0
        && withSeats.length > 0 && withSeats.every(section => isFull(section.ce, section.cc));
    const fullByIndex = allSectionsFull ? milestones.findIndex((_, index) => views.every(({ current }) => {
        const point = slotSample(current, index);
        return Boolean(point) && isFull(point.taken, point.capacity);
    })) : -1;
    const fullBy = milestones[fullByIndex];
    const captioned = views.map(view => ({
        ...view, caption: captionFor(before ? view.prior : view.current, fullBy && ` Every section full by ${slotLabel(fullBy)}.`),
    }));
    const graph = renderSlotChart({
        slots: milestones.map(slot => ({
            label: slotLabel(slot), time: slot.time, round: slot.round,
        })),
        views: hasSeries ? captioned : events?.length && !before ? [{ label: '', current: emptyTrack, prior: emptyTrack }] : [],
        defaultView,
        currentTerm: term.summary.semester,
        priorTerm: previous?.summary.semester,
        currentSlot: currentSlot < 0 ? undefined : currentSlot,
        cutoff: removalTime,
        readerSlot: labels.includes(readerSlot) ? labels.indexOf(readerSlot) : undefined,
        ended: state.termState === 'ended',
        events: before ? [] : events,
    });
    graph.id = 'registration-graph';
    if (!hasSeries && before) {
        const jump = document.createElement('a');
        jump.href = '#sections-by-slot';
        jump.className = 'action chart-jump';
        jump.textContent = 'View sections';
        const message = graph.querySelector('.section-caption');
        message.replaceChildren(priorName
            ? `No ${priorName} seat history for this course. `
            : 'No prior seat history for this course. ', jump);
    }
    return graph;
}
