import { currentTerm, showDataFailure } from '../components/header';
import { startWatchPage } from '../components/miniapp';
import { departmentActivity, seatsCaption, sectionChanges, slotRecap } from '../components/overviewActivity';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { disclosure, element, pageSection } from '../components/sectionLayout';
import { highlightProfileSlots, renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { fillGraphLegend, renderStepGraph } from '../components/stepGraph';
import { renderWatching } from '../components/watching';
import { loadSemesterManifest } from '../manifestData.mjs';
import { graphSchedule } from '../model/graphScale.mjs';
import { getSlotState, toInstant } from '../model/slots.mjs';
import { getManifestUrl, semesterToSlug } from '../urlSlugs.mjs';
import type { Summary } from '../components/courseList';
import '../ui/pages/overview.css';

function graphData(summary: Summary) {
    const timestamps: string[] = summary.semesterHistory.timestamps;
    const runs: [number, number, number][] = summary.semesterHistory.runs;
    return {
        ...graphSchedule(summary),
        taken: runs.map(([index, enrolled]) => [toInstant(timestamps[index]), enrolled] as const),
        capacity: runs.map(([index, , capacity]) => [toInstant(timestamps[index]), capacity] as const),
    };
}

function renderOverviewGraph(
    el: HTMLElement, summary: Summary, state: ReturnType<typeof getSlotState>, previous?: Summary,
) {
    const { milestones, termEnd, taken, capacity } = graphData(summary);
    fillGraphLegend(el.closest('section').querySelector('.graph-legend'), {
        taken: state.termState !== 'before', prevName: previous?.semester,
    });
    el.replaceChildren();
    renderStepGraph(el, {
        milestones,
        termEnd,
        now: Math.min(toInstant(summary.asOf), state.now),
        termState: state.termState as Parameters<typeof renderStepGraph>[1]['termState'],
        series: { taken, capacity, prev: previous && graphData(previous) },
        ariaName: 'All courses',
        prevName: previous?.semester,
    });
}

async function initOverview() {
    const { watchForTerm, loadProfile, profileApi } = startWatchPage();
    const { semester, isLatest } = document.body.dataset;
    const root = document.getElementById('overview-content');
    const slots = document.getElementById('overview-slots');
    const loading = document.getElementById('overview-loading');

    let loaded: Awaited<ReturnType<typeof loadSemesterManifest>>;
    try {
        loaded = await loadSemesterManifest(getManifestUrl(document));
        if (!loaded.summary.asOf) throw new Error('Missing semester observation');
    } catch {
        slots.hidden = true;
        showDataFailure();
        loading.replaceWith(renderLoadError(semester));
        return;
    }

    const summary = loaded.summary as Summary;
    const term = semesterToSlug(summary.semester);
    const options = { isLatest: isLatest === 'true', now: Date.now(), manifestStale: loaded.stale };
    const state = getSlotState(summary, options);
    const [{ priorities, programs, entryYears }, profile] = await Promise.all([loadRegistrationData(loaded), loadProfile()]);
    const strip = renderSlotStrip(summary, options);
    const watching = renderWatching(loaded, state, watchForTerm(summary), priorities, profile);
    createProfileControl(programs ?? {}, profile, next => {
        highlightProfileSlots(strip, summary, next);
        watching.updateProfile(next);
    }, profileApi, undefined, entryYears);
    highlightProfileSlots(strip, summary, profile);
    slots.replaceWith(strip);

    const graph = element('div', '', 'overview-graph-plot');
    graph.id = 'overview-graph';
    graph.append(element('div', '', 'loading-line'));
    const legend = element('p', '', 'graph-legend meta');
    const recap = slotRecap(summary, state);
    const slotDelta = summary.slotRecap.at(-1)?.seatsLeftDelta;
    const graphSection = pageSection('seats-by-slot', 'Seats taken by slot',
        element('p', seatsCaption({ ...summary.totals, seatsLeftDelta: slotDelta }, state), 'meta section-caption'),
        legend, graph);
    const latest = currentTerm();
    if (isLatest === 'false' && latest && latest.label !== summary.semester) {
        const notice = element('p', `Archived semester. Showing ${summary.semester} at close. `, 'state-message');
        notice.id = 'archived-semester';
        const link = element('a', 'Open current registration', 'action hit');
        link.href = `/semesters/${latest.slug}/`;
        notice.append(link);
        root.append(notice);
    }
    if (state.termState === 'before') root.append(watching.section, graphSection, recap, sectionChanges(summary, state, term));
    else if (state.termState === 'live') {
        root.append(recap, sectionChanges(summary, state, term), graphSection, watching.section, departmentActivity(summary, state, term));
    } else {
        const switcher = element('div', '', 'switcher');
        switcher.append(graphSection, recap);
        root.append(switcher, watching.section, departmentActivity(summary, state, term));
    }
    loading.remove();

    const previousUrl = document.body.dataset.previousManifestUrl;
    let previous: Summary | undefined;
    if (previousUrl) {
        try {
            previous = (await loadSemesterManifest(previousUrl)).summary as Summary;
        } catch {
            graph.replaceChildren(renderLoadError(summary.semester));
            return;
        }
    }
    // B4 replaces this render call with the shared registration graph.
    renderOverviewGraph(graph, summary, state, previous);
    const observationTable = graph.querySelector<HTMLTableElement>('table.graph-visually-hidden');
    if (observationTable) {
        observationTable.className = 'grid-table graph-observations';
        const label = element('span', observationTable.caption.textContent, 'sr-only');
        observationTable.caption.replaceChildren(label);
        for (const row of observationTable.rows) {
            for (const cell of Array.from(row.cells).slice(1)) cell.classList.add('num');
        }
        graph.after(disclosure('Graph data', 'chart-data', observationTable));
    }
    graph.querySelector('.graph-visually-hidden')?.classList.add('sr-only');
}

void initOverview();
