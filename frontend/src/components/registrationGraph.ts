import { buildCourseSeries } from '../model/courseSeries.mjs';
import { formatNumber } from '../model/format.mjs';
import { valueAt } from '../model/graphScale.mjs';
import { heatmapColumns } from '../model/heatmap.mjs';
import { compareSections, sectionGroupName } from '../model/sectionTypes.mjs';
import { slotLabel, toInstant } from '../model/slots.mjs';
import { renderSlotChart } from './slotChart';
import type { CourseTerm, SlotState } from './courseData';

type Chart = Parameters<typeof renderSlotChart>[0];
type Milestones = ReturnType<typeof heatmapColumns>;
type Point = Chart['views'][number]['current'][number];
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

/** End-of-slot samples, preserving gaps and the last observation in the active slot. */
export function slotObservations(
    milestones: Milestones, asOf: number,
    series: { taken: [number, number | null][]; capacity: [number, number | null][] },
): Point[] {
    return milestones.map((slot, index) => {
        const start = toInstant(slot.time);
        if (start > asOf) return null;
        const end = Math.min(asOf, toInstant(milestones[index + 1]?.time) || asOf);
        const taken = valueAt(series.taken, end);
        const capacity = valueAt(series.capacity, end);
        return taken === null || !capacity ? null : { taken, capacity };
    });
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
    const milestones = heatmapColumns(shown.summary.milestones);
    const asOf = Math.min(toInstant(shown.summary.asOf), removalTime ?? Infinity);
    const source = (data: CourseTerm) => buildCourseSeries(data.detail, data.payload.timestamps, data.summary, data.course);
    const { types, defaultType, byType, unavailable } = source(shown);
    const comparison = previous && !before ? source(previous) : undefined;
    const priorMilestones = previous ? heatmapColumns(previous.summary.milestones) : [];
    const labels = milestones.map(slotLabel);
    const views = [...types].sort((a, b) => compareSections('', '', a, b)).map(type => {
        const samples = slotObservations(milestones, asOf, byType.get(type));
        const priorType = comparison?.byType.get(type);
        const priorSamples = priorType ? slotObservations(priorMilestones, toInstant(previous.summary.asOf), priorType) : [];
        const prior = before ? previous ? samples : [] : labels.map(label =>
            priorSamples[priorMilestones.findIndex(slot => slotLabel(slot) === label)] ?? null);
        return {
            label: sectionGroupName(type), current: before ? [] : samples, prior,
            unavailable: before ? [] : milestones.map((slot, index) => {
                const start = toInstant(slot.time);
                const end = toInstant(milestones[index + 1]?.time) || asOf;
                return start <= asOf && unavailable.some(([from, to]) => from < end && to > start);
            }),
        };
    });
    const currentSlot = state.termState === 'live' ? state.buildMilestoneIndex : undefined;
    const defaultView = sectionGroupName(defaultType);
    const active = views.find(view => view.label === defaultView) ?? views[0];
    const observation = (before ? active?.prior : active?.current)?.findLast(Boolean);
    const label = before ? previous?.summary.semester : term.summary.semester;
    const allSectionsFull = state.termState === 'ended' && views.length > 0
        && Object.values(term.detail.s).every(section => section.ce >= section.cc);
    const fullByIndex = allSectionsFull ? milestones.findIndex((_, index) => views.every(({ current }) => {
        const point = current[index];
        return point && point.taken >= point.capacity;
    })) : -1;
    const fullBy = milestones[fullByIndex];
    const caption = observation ? `${label}, ${percent.format(observation.taken / observation.capacity)} taken${before
        ? ' at close.' : `, ${formatNumber(Math.max(0, observation.capacity - observation.taken))} left.`}${fullBy ? ` Every section full by ${slotLabel(fullBy)}.` : ''}` : undefined;
    const graph = renderSlotChart({
        slots: milestones.map(slot => ({ label: slotLabel(slot), time: slot.time, round: slot.round })),
        views: observation ? views : events?.length && !before ? [{ label: '', current: [], prior: [] }] : [],
        defaultView,
        currentTerm: term.summary.semester,
        priorTerm: previous?.summary.semester,
        currentSlot: currentSlot ?? undefined,
        cutoff: removalTime,
        readerSlot: labels.includes(readerSlot) ? labels.indexOf(readerSlot) : undefined,
        ended: state.termState === 'ended',
        events: before ? [] : events,
        caption,
    });
    graph.id = 'registration-graph';
    if (!observation && before) {
        const jump = document.createElement('a');
        jump.href = '#sections-by-slot';
        jump.className = 'action';
        jump.textContent = 'View sections';
        const message = graph.querySelector('.section-caption');
        message.replaceChildren(priorName
            ? `No ${priorName} seat history for this course. `
            : 'No prior seat history for this course. ', jump);
    }
    return graph;
}
