import { currentTerm, showDataFailure } from '../components/header';
import { startWatchPage } from '../components/miniapp';
import { departmentActivity, seatsCaption, sectionChanges, slotRecap } from '../components/overviewActivity';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { element, pageSection } from '../components/sectionLayout';
import { highlightProfileSlots, renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { alignSlotObservations, renderRegistrationGraph, slotObservations } from '../components/registrationGraph';
import type { renderSlotChart } from '../components/slotChart';
import { renderWatching } from '../components/watching';
import { loadSemesterManifest } from '../manifestData.mjs';
import { heatmapColumns } from '../model/heatmap.mjs';
import { profileYear } from '../model/priority.mjs';
import { getSlotState, openSlotAt, slotLabel, toInstant, yearInGroup } from '../model/slots.mjs';
import { getManifestUrl, semesterToSlug } from '../urlSlugs.mjs';
import type { Summary } from '../components/courseList';
import '../ui/pages/overview.css';

function graphData(summary: Summary) {
    const timestamps: string[] = summary.semesterHistory.timestamps;
    const runs: [number, number, number][] = summary.semesterHistory.runs;
    return {
        taken: runs.map(([index, enrolled]): [number, number] => [toInstant(timestamps[index]), enrolled]),
        capacity: runs.map(([index, , capacity]): [number, number] => [toInstant(timestamps[index]), capacity]),
    };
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
    const [{ priorities, programs, entryYears }, initialProfile] = await Promise.all([loadRegistrationData(loaded), loadProfile()]);
    let profile = initialProfile;
    const strip = renderSlotStrip(summary, options);
    const watching = renderWatching(loaded, state, watchForTerm(summary), priorities, profile);
    createProfileControl(programs ?? {}, profile, next => {
        profile = next;
        highlightProfileSlots(strip, summary, next);
        watching.updateProfile(next);
        if (graphReady) drawGraph();
    }, profileApi, undefined, entryYears);
    highlightProfileSlots(strip, summary, profile);
    slots.replaceWith(strip);

    let graph = pageSection('registration-graph', 'Seats taken by slot',
        element('div', '', 'overview-graph-plot loading-line'));
    let graphReady = false;
    const recap = slotRecap(summary, state);
    const latest = currentTerm();
    if (isLatest === 'false' && latest && latest.label !== summary.semester) {
        const notice = element('p', `Archived semester. Showing ${summary.semester} at close. `, 'state-message');
        notice.id = 'archived-semester';
        const link = element('a', 'Open current registration', 'action hit');
        link.href = `/semesters/${latest.slug}/`;
        notice.append(link);
        root.append(notice);
    }
    if (state.termState === 'before') root.append(watching.section, graph, recap, sectionChanges(summary, state, term));
    else if (state.termState === 'live') {
        root.append(recap, sectionChanges(summary, state, term), graph, watching.section, departmentActivity(summary, state, term));
    } else {
        const switcher = element('div', '', 'switcher');
        switcher.append(graph, recap);
        root.append(switcher, watching.section, departmentActivity(summary, state, term));
    }
    loading.remove();

    const previousUrl = document.body.dataset.previousManifestUrl;
    let previous: Summary | undefined;
    if (previousUrl) {
        try {
            previous = (await loadSemesterManifest(previousUrl)).summary as Summary;
        } catch {
            graph.querySelector('.loading-line').replaceWith(renderLoadError(summary.semester));
            return;
        }
    }
    const milestones = heatmapColumns(summary.milestones);
    const before = state.termState === 'before';
    const asOf = Math.min(toInstant(summary.asOf), state.now);
    const current = before ? [] : slotObservations(milestones, asOf, graphData(summary));
    const prior = previous ? alignSlotObservations(milestones, heatmapColumns(previous.milestones),
        toInstant(previous.asOf), graphData(previous)) : [];
    const currentSlot = state.termState === 'live' ? openSlotAt(milestones, asOf) ?? undefined : undefined;
    const caption = seatsCaption({ ...summary.totals, seatsLeftDelta: summary.slotRecap.at(-1)?.seatsLeftDelta }, state);

    function drawGraph() {
        const readerSlot = profile ? state.termState === 'live' ? currentSlot
            : milestones.findIndex(slot => slot.kind === 'slot' && yearInGroup(profileYear(profile.year), slot.group)) : undefined;
        const chart: Parameters<typeof renderSlotChart>[0] = {
            slots: milestones.map(slot => ({ label: slot.group === 'ALL' ? slot.round : slotLabel(slot), time: slot.time, round: slot.round })),
            views: [{ label: 'All courses', current, prior }],
            currentTerm: summary.semester,
            priorTerm: previous?.semester,
            currentSlot,
            readerSlot,
            ended: state.termState === 'ended',
            annotatePrior: before,
            caption,
        };
        const useSeats = graph.querySelector('[role=tab][aria-selected=true]')?.textContent === 'Seats';
        const dataOpen = graph.querySelector<HTMLDetailsElement>('.chart-data')?.open;
        const next = renderRegistrationGraph(chart);
        if (useSeats) next.querySelectorAll<HTMLButtonElement>('[role=tab]')[1]?.click();
        if (dataOpen) next.querySelector<HTMLDetailsElement>('.chart-data').open = true;
        graph.replaceWith(next);
        graph = next;
    }

    graphReady = true;
    drawGraph();
}

void initOverview();
