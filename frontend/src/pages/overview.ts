import { currentTerm, showDataFailure, versionAddress } from '../components/header';
import { startWatchPage } from '../components/miniapp';
import { departmentActivity, seatsCaption, seatsLeft, sectionChanges, slotRecap } from '../components/overviewActivity';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { element, pageSection } from '../components/sectionLayout';
import { highlightProfileSlots, reloadWhenSlotsChange, renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { buildTrack, emptyTrack, renderRegistrationGraph } from '../components/registrationGraph';
import type { renderSlotChart } from '../components/slotChart';
import { renderWatching } from '../components/watching';
import { loadSemesterManifest } from '../model/manifestData.mjs';
import { heatmapColumns } from '../model/heatmap.mjs';
import { profileYear } from '../model/priority.mjs';
import { getSlotState, openSlotAt, readerOpening, slotLabel, toInstant } from '../model/slots.mjs';
import { getManifestUrl, semesterToSlug } from '../model/urlSlugs.mjs';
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
    versionAddress();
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
    reloadWhenSlotsChange(summary, options.isLatest);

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
    const current = before ? emptyTrack : buildTrack(milestones, graphData(summary), asOf);
    const prior = previous ? buildTrack(heatmapColumns(previous.milestones), graphData(previous),
        toInstant(previous.asOf), milestones) : emptyTrack;
    const currentSlot = state.termState === 'live' ? openSlotAt(milestones, asOf) ?? undefined : undefined;
    const caption = seatsCaption({ ...summary.totals, left: seatsLeft(summary), seatsLeftDelta: summary.slotRecap.at(-1)?.seatsLeftDelta }, state);

    function drawGraph() {
        const opening = profile && readerOpening(state.slots, profileYear(profile.year), 'P1', state.now);
        const readerSlot = profile ? milestones.indexOf(opening) : undefined;
        const chart: Parameters<typeof renderSlotChart>[0] = {
            slots: milestones.map(slot => ({ label: slotLabel(slot), time: slot.time, round: slot.round })),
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
