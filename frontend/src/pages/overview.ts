import '../components/header';
import { renderChangeFilter } from '../components/changeFilter';
import { filterChanges } from '../model/changeFilter.mjs';
import { renderDepartments } from '../components/departments';
import { renderKPIs } from '../components/kpi';
import { startWatchPage } from '../components/miniapp';
import { renderSectionChanges } from '../components/sectionChanges';
import { renderSlotRecap } from '../components/slotRecap';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { readProfile } from '../model/profile.mjs';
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

async function loadPreviousSummary(url: string) {
    try {
        return (await loadSemesterManifest(url)).summary;
    } catch {
        // The current term remains usable if its comparison is unavailable.
        return undefined;
    }
}

async function renderOverviewGraph(el: HTMLElement, summary: Summary, state: ReturnType<typeof getSlotState>) {
    const { milestones, termEnd, taken, capacity } = graphData(summary);
    const previousUrl = document.body.dataset.previousManifestUrl;
    const previous = previousUrl && state.termState !== 'before' ? await loadPreviousSummary(previousUrl) : undefined;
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
    const watchForTerm = startWatchPage();
    const { semester, isLatest } = document.body.dataset;
    const slots = document.getElementById('overview-slots');
    const kpis = document.getElementById('overview-kpis');
    const graph = document.getElementById('overview-graph');

    let loaded: Awaited<ReturnType<typeof loadSemesterManifest>>;
    try {
        loaded = await loadSemesterManifest(getManifestUrl(document));
        if (!loaded.summary.asOf) throw new Error('Missing semester observation');
    } catch {
        slots.classList.add('overview-slots--error');
        top.classList.add('overview-top--error');
        top.append(renderLoadError(semester));
        return;
    }

    const { summary } = loaded;
    const options = { isLatest: isLatest === 'true', now: Date.now(), manifestStale: loaded.stale };
    const state = getSlotState(summary, options);
    const { priorities, programs } = await loadRegistrationData(loaded);
    const profile = readProfile();
    const profileControl = programs ? createProfileControl(programs, profile, next => {
        highlightProfileSlots(strip, summary, next);
        updateWatching(next);
    }) : null;
    const strip = renderSlotStrip(summary, { ...options, profileControl });
    highlightProfileSlots(strip, summary, profile);
    slots.replaceChildren(strip);
    kpis.replaceChildren(renderOverviewKPIs(summary, state));
    const updateWatching = renderWatching(
        document.getElementById('overview-watching'), loaded, state, watchForTerm(summary), priorities, profile,
    );
    renderOverviewActivity(summary, state);

    const desktop = matchMedia('(width >= 600px)');
    if (desktop.matches) await renderOverviewGraph(graph, summary, state);
    else desktop.addEventListener('change', () => void renderOverviewGraph(graph, summary, state), { once: true });
}

const top = document.getElementById('overview-top');
if (top) void initOverview(top);
