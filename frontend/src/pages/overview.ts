import { currentTerm, showDataFailure } from '../components/header';
import { renderChangeFilter } from '../components/changeFilter';
import { filterChanges } from '../model/changeFilter.mjs';
import { renderDepartments } from '../components/departments';
import { renderKPIs } from '../components/kpi';
import { startWatchPage } from '../components/miniapp';
import { renderSectionChanges } from '../components/sectionChanges';
import { renderSlotRecap } from '../components/slotRecap';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { highlightProfileSlots, renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { fillGraphLegend, renderStepGraph } from '../components/stepGraph';
import { renderWatching } from '../components/watching';
import { loadSemesterManifest } from '../manifestData.mjs';
import { overviewRows } from '../model/eventText.mjs';
import { formatDelta, formatNumber, formatTime } from '../model/format.mjs';
import { graphSchedule } from '../model/graphScale.mjs';
import { shortSectionType } from '../model/sectionTypes.mjs';
import { getDayWindow, getSlotState, slotGainHeader, toInstant } from '../model/slots.mjs';
import { getManifestUrl, semesterToSlug } from '../urlSlugs.mjs';
import '../ui/pages/overview.css';

type Summary = Awaited<ReturnType<typeof loadSemesterManifest>>['summary'];

const activityDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
});

function formatActivityDate(time: string) {
    return activityDate.format(toInstant(time)).replace(',', '');
}

function renderOverviewActivity(summary: Summary, state: ReturnType<typeof getSlotState>) {
    const semester = semesterToSlug(summary.semester);
    const dayWindow = getDayWindow(summary, state.now);
    const first = state.slots[0];
    const beforeCopy = first
        ? `Nothing yet. Priority registration opens ${formatActivityDate(first.time)}, ${formatTime(first.time)}.`
        : 'Nothing yet.';
    const activity = document.getElementById('overview-activity');
    activity.replaceChildren(renderSlotRecap(summary.slotRecap, state, beforeCopy));
    if (state.termState !== 'ended') {
        const before = state.termState === 'before';
        const filter = renderChangeFilter(summary.recentEvents, draw);
        const holder = document.createElement('div');
        function draw() {
            const rows = before ? [] : overviewRows(filterChanges(summary.recentEvents, filter.kinds), {
                timestamps: summary.timestamps.map(time => new Date(toInstant(time)).toISOString()),
                now: state.now, termState: state.termState, sectionTypeNames: summary.sectionTypeNames,
            });
            for (const group of rows) for (const row of group.rows) {
                row.text = row.text.replace(/^Type (\S+) → (\S+)$/, (_, from, to) =>
                    `Type ${shortSectionType(summary, from)} → ${shortSectionType(summary, to)}`);
            }
            holder.replaceChildren(renderSectionChanges(dayWindow.heading, semester, rows, before ? beforeCopy : null));
        }
        if (!before) activity.append(filter.group);
        activity.append(holder);
        draw();
    }
    const departments = document.getElementById('overview-departments');
    departments.hidden = state.termState === 'before';
    if (departments.hidden) return;
    departments.replaceChildren(renderDepartments(
        summary, state, `/semesters/${encodeURIComponent(semester)}/courses/`,
    ));
}

function renderOverviewKPIs(summary: Summary, state: ReturnType<typeof getSlotState>) {
    const { enrolled, capacity, sections, fullSections } = summary.totals;
    const percent = capacity ? Math.round(100 * enrolled / capacity) : 0;
    const slot = state.slots[state.buildOpenSlotIndex ?? -1];
    const gainLabel = state.termState === 'live' ? slotGainHeader(state)?.label : undefined;
    const seatsGain = gainLabel && slot.totalsAt ? formatDelta(enrolled - slot.totalsAt.enrolled) : '';
    const fullGain = gainLabel && slot.fullSectionsAt != null ? fullSections - slot.fullSectionsAt : null;
    const ended = state.termState === 'ended';

    return renderKPIs([
        {
            label: 'Seats left',
            value: capacity - enrolled,
            caption: `${formatNumber(percent)}% taken${ended ? ' at end' : ''}`
                + (seatsGain ? `, ${seatsGain} in ${gainLabel}` : ''),
            tone: seatsGain ? 'up' : 'mute',
        },
        {
            label: 'Sections full',
            value: `${formatNumber(fullSections)} of ${formatNumber(sections)}`,
            caption: ended ? 'at end' : fullGain === null ? undefined : `${formatDelta(fullGain) || '0'} in ${gainLabel}`,
            tone: fullGain ? 'fl' : 'mute',
        },
    ], 'stack');
}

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
    fillGraphLegend(el.previousElementSibling.querySelector('.lab'), {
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

async function initOverview(top: HTMLElement) {
    const { watchForTerm, loadProfile, profileApi } = startWatchPage();
    const { semester, isLatest } = document.body.dataset;
    const slots = document.getElementById('overview-slots');
    const kpis = document.getElementById('overview-kpis');
    const graph = document.getElementById('overview-graph');

    let loaded: Awaited<ReturnType<typeof loadSemesterManifest>>;
    try {
        loaded = await loadSemesterManifest(getManifestUrl(document));
        if (!loaded.summary.asOf) throw new Error('Missing semester observation');
    } catch {
        slots.hidden = true;
        showDataFailure();
        top.classList.add('overview-top--error');
        const heading = document.querySelector('main h1');
        heading.classList.remove('visually-hidden');
        heading.textContent = semester;
        top.append(renderLoadError(semester));
        return;
    }

    const { summary } = loaded;
    const options = { isLatest: isLatest === 'true', now: Date.now(), manifestStale: loaded.stale };
    const state = getSlotState(summary, options);
    const [{ priorities, programs, entryYears }, profile] = await Promise.all([loadRegistrationData(loaded), loadProfile()]);
    createProfileControl(programs ?? {}, profile, next => {
        highlightProfileSlots(strip, summary, next);
        updateWatching(next);
    }, profileApi, undefined, entryYears);
    const strip = renderSlotStrip(summary, options);
    highlightProfileSlots(strip, summary, profile);
    slots.replaceWith(strip);
    const latest = currentTerm();
    if (isLatest === 'false' && latest && latest.label !== summary.semester) {
        const notice = document.createElement('p');
        notice.className = 'state-message';
        notice.textContent = `Archived semester. Showing ${summary.semester} at close. `;
        const link = document.createElement('a');
        link.className = 'action hit';
        link.href = `/semesters/${latest.slug}/`;
        link.textContent = 'Open current registration';
        notice.append(link);
        top.before(notice);
    }
    kpis.replaceChildren(renderOverviewKPIs(summary, state));
    const updateWatching = renderWatching(
        document.getElementById('overview-watching'), loaded, state, watchForTerm(summary), priorities, profile,
    );
    renderOverviewActivity(summary, state);

    const previousUrl = document.body.dataset.previousManifestUrl;
    let previous: Summary | undefined;
    if (previousUrl && state.termState !== 'before') {
        try {
            previous = (await loadSemesterManifest(previousUrl)).summary;
        } catch {
            graph.closest('section').classList.add('overview-graph--error');
            graph.replaceChildren(renderLoadError(summary.semester));
            return;
        }
    }
    const desktop = matchMedia('(width >= 600px)');
    const drawGraph = () => renderOverviewGraph(graph, summary, state, previous);
    if (desktop.matches) drawGraph();
    else desktop.addEventListener('change', drawGraph, { once: true });
}

const top = document.getElementById('overview-top');
if (top) void initOverview(top);
