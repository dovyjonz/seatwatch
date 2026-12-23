import { verdict } from '../model/forecast.mjs';
import { formatDelta, formatNumber } from '../model/format.mjs';
import { buildHeatmapTerm, heatmapColumns, otherTermSummary } from '../model/heatmap.mjs';
import { forecastSlot, sectionForecast } from '../model/registrationForecast.mjs';
import { sectionSlotSeatsLeftDelta } from '../model/seatMovement.mjs';
import { compareSections, limitingTypeLabel, sectionGroupName, sectionTypeName } from '../model/sectionTypes.mjs';
import { openSlotAt, recapMilestones, slotLabel, toInstant } from '../model/slots.mjs';
import { NO_SEATS, seatStatus } from '../model/status.mjs';
import { renderKitTag } from './tags';
import { type Change, type CourseTerm, type SlotState } from './courseData';
import { element, registrarFiles, section, sentences, tabs } from './courseMarkup';
import { type Forecast, type Registration, sentenceCase, verdictTone } from './courseVerdict';
import { renderSlotHeatmap } from './slotHeatmap';

type Heatmap = Parameters<typeof renderSlotHeatmap>[0];
type Row = Heatmap['groups'][number]['rows'][number];
type Mode = 'at' | 'every' | 'history';
type Context = {
    code: string;
    term: CourseTerm;
    state: SlotState;
    prior?: CourseTerm;
    priorName?: string;
    watch(section: string, signal: AbortSignal): HTMLButtonElement;
    openGraph(section: string, group: string): void;
    forecast?: { data: Forecast; course: Forecast['courses'][string] };
};

const unavailableForecast = (slot: string) => slot === 'P1 Y4+' ? 'Registration starts at this slot, so there’s no estimate'
    : slot === 'Drop' || slot === 'Close' ? 'No forecast for this deadline' : 'No forecast for this section';

const percent = new Intl.NumberFormat('en', { style: 'percent' });

export function seatTag(left: number, capacity: number, removed = false, count = false, before = false) {
    const status = before && !removed && left > 0 && left === capacity
        ? { text: 'Open', className: '' } : seatStatus(left, capacity, removed);
    const tone = status.className === 'full' ? 'full' : status.className === 'fast' ? 'risky'
        : removed || status.className === 'none' ? undefined : 'open';
    const text = !count || left <= 0 ? status.text
        : `${status.text === 'Few left' ? 'Only ' : ''}${formatNumber(left)} left`;
    return renderKitTag(text, tone);
}

export function renderCourseSections({ code, term, state, prior, priorName, watch, openGraph, forecast }: Context) {
    const ended = state.termState === 'ended';
    const live = state.termState === 'live';
    const slotColumnCount = Math.max(heatmapColumns(term.summary.milestones).length,
        prior ? heatmapColumns(prior.summary.milestones).length : 0);
    const recap = recapMilestones(term.summary.milestones);
    const currentIndex = openSlotAt(recap, toInstant(term.summary.asOf));
    const current = recap[currentIndex ?? -1];
    const currentLabel = live && current ? slotLabel(current) : null;
    const panel = element('div');
    panel.id = 'section-slot-panel';
    panel.tabIndex = 0;

    const phoneSections = matchMedia('(width < 600px)');
    const wideSections = matchMedia('(width >= 1200px)');
    phoneSections.addEventListener('change', draw);
    wideSections.addEventListener('change', draw);
    let mode: Mode = 'at';
    let registration: Registration | null;
    let sort: Heatmap['sort'];
    const expandedGroups = new Set<string>();
    let selectedLabel: string;
    let renderSignal: AbortController;
    let root = section('sections-by-slot', 'Sections by slot');

    function historyModel(data: CourseTerm) {
        const { summary, detail, payload } = data;
        const changes = payload.changes.filter((change: Change) => change.course === code);
        return buildHeatmapTerm({
            detail, timestamps: payload.timestamps, asOf: summary.asOf,
            milestones: summary.milestones, changes, changeTimestamps: payload.changeTimestamps,
        });
    }

    function draw() {
        renderSignal?.abort();
        renderSignal = new AbortController();
        const data = mode === 'history' ? prior : term;
        if (!data) {
            const message = element('p', `No ${priorName} section history for this course. `, 'section-caption');
            const current = element('button', 'View current sections', 'tbtn hit action');
            current.type = 'button';
            current.addEventListener('click', () => root.querySelector<HTMLButtonElement>('#section-slot-panel-at')?.click());
            message.append(current);
            panel.replaceChildren(message);
            return;
        }
        const old = data !== term;
        const { summary, course, detail, payload } = data;
        const snapshot = historyModel(data);
        const { slots } = snapshot;
        const priorSnapshot = (old ? term : prior) ? historyModel(old ? term : prior) : null;
        const readerLabel = registration?.slot && slotLabel(registration.slot);
        const reader = readerLabel ? slots.findIndex(slot => slotLabel(slot) === readerLabel) : -1;
        const clock = forecastSlot(old ? null : registration, state.now);
        const estimates = old ? undefined : forecast;
        const forecastMode = Boolean(estimates && state.termState === 'before');
        const matrix = mode !== 'at';
        const future = (slot: (typeof slots)[number]) => toInstant(slot.time) > toInstant(summary.asOf);
        const modelRows = new Map(snapshot.rows.map(row => [row.code, row]));
        const groups = new Map<string, Row[]>();
        const gain = live && !old ? sectionSlotSeatsLeftDelta({
            detail, timestamps: payload.timestamps, milestones: summary.milestones, asOf: summary.asOf,
            slotIndex: currentIndex,
        }) : {};
        const access = !old && registration?.status === 'permission' ? 'Permission only'
            : !old && registration?.status === 'notListed' ? 'Not open to you' : '';
        for (const [sectionCode, sec] of Object.entries(detail.s).sort(([a, x], [b, y]) => compareSections(a, b, x.t, y.t))) {
            const prediction = !old && forecast
                ? sectionForecast(forecast.data, forecast.course, clock, { code: sectionCode, enrolled: sec.ce, capacity: sec.cc })
                : null;
            const left = Math.max(0, sec.cc - sec.ce);
            const fullAt = sec.h.find(point => point.c > 0 && point.e >= point.c);
            const fullSlot = fullAt ? openSlotAt(slots, toInstant(payload.timestamps[fullAt.i])) : null;
            const expected = prediction?.outcome && prediction.outcome !== 'permission only' && prediction.outcome !== 'not open to you';
            const status = left === 0 ? seatTag(left, sec.cc) : access ? renderKitTag(access)
                : expected ? renderKitTag(sentenceCase(prediction.outcome), verdictTone(prediction.outcome))
                    : seatTag(left, sec.cc, false, true);
            const row: Row = {
                section: sectionCode, professor: sec.in, enrolled: sec.ce, capacity: sec.cc, status,
                statusValue: expected ? ['likely full', 'risky', 'likely open'].indexOf(prediction.outcome) : left,
                timing: live ? formatDelta(gain[sectionCode] ?? 0) || '—'
                    : forecastMode ? prediction ? prediction.fullBy ?? 'Might not fill' : '—'
                        : fullAt ? fullSlot === null ? 'Before P1' : slotLabel(slots[fullSlot]) : 'Never full',
                timingValue: live ? gain[sectionCode] ?? null
                    : forecastMode ? prediction ? prediction.fullBy ? forecast.data.slots.indexOf(prediction.fullBy) : forecast.data.slots.length : null : fullSlot,
                observations: matrix ? slots.map((slot, index) => {
                    const observation = modelRows.get(sectionCode)?.cells[index];
                    const label = slotLabel(slot);
                    const estimated = forecast?.course.sections[sectionCode];
                    const forecastIndex = forecast?.data.slots.indexOf(label) ?? -1;
                    if (estimates && future(slot)) {
                        if (sec.cc === 0) return { label: '—', fill: null, unavailableReason: NO_SEATS };
                        const probability = left > 0 && forecastIndex >= 0
                            ? estimated?.live?.p[label] ?? estimated?.p[forecastIndex] : null;
                        if (probability != null) return { label: percent.format(probability), fill: probability };
                        return { label: '—', fill: null, unavailableReason: forecastIndex >= 0 && left === 0
                            ? 'Already full at the last count' : unavailableForecast(label) };
                    }
                    if (observation?.left == null) return {
                        label: '—', fill: null,
                        unavailableReason: toInstant(slot.time) <= toInstant(summary.asOf) ? 'No seat count recorded' : snapshot.answers[index].description,
                    };
                    return { label: formatNumber(observation.left), fill: observation.capacity
                        ? 1 - observation.left / observation.capacity : 0 };
                }) : [],
            };
            const type = sectionTypeName(summary, sec.t);
            const group = sectionGroupName(type);
            const list = groups.get(group) ?? [];
            list.push(row);
            groups.set(group, list);
        }
        const { removed } = snapshot;
        if (removed.size) {
            groups.set('Removed sections', [...removed].map(([code, removal]) => {
                const status = seatTag(0, 0, true);
                const removalText = Number.isFinite(removal.time) ? `Removed ${new Date(removal.time).toLocaleDateString('en-GB', {
                    timeZone: 'Asia/Almaty', day: 'numeric', month: 'short',
                })}` : 'Removed';
                const removalNote = `${removalText}${removal.loss == null ? '' : ` (${formatDelta(removal.loss)} seats)`}`;
                const note = element('span', removalNote, 'meta section-instructor');
                const removalStatus = element('span');
                removalStatus.append(status, note);
                return {
                    section: code, professor: '—', enrolled: null, capacity: 0, status: removalStatus, statusValue: null,
                    timing: '—', timingValue: null, observations: [], removed: true, removalNote,
                };
            }));
        }
        const slotName = reader >= 0 ? slotLabel(slots[reader]) : currentLabel;
        const selectedIndex = slots.findIndex(slot => slotLabel(slot) === selectedLabel);
        const initial = selectedIndex >= 0 ? selectedIndex : (reader >= 0 ? reader : ended ? Math.max(0, slots.length - 1) : currentLabel
            ? Math.max(0, slots.findIndex(slot => slotLabel(slot) === currentLabel))
            : Math.max(0, openSlotAt(slots, state.now) ?? 0));
        const typeGroups = [...groups].map(([label, rows]) => ({ label, rows }));
        const columns = matrix ? slots.map((slot, index) => {
            const label = slotLabel(slot);
            const estimateIndex = forecast?.data.slots.indexOf(label) ?? -1;
            if (estimates && future(slot)) {
                if (estimateIndex < 0) return { label, count: '—', answer: `${label}: ${unavailableForecast(label)}` };
                const result = { status: 'round', round: Number(slot.round.slice(1)), slot: label };
                const predictions = Object.entries(detail.s).flatMap(([name, sec]) => {
                    if (sec.ce >= sec.cc) return [];
                    return [verdict(result, estimates.course, name, state.now, { thresholds: estimates.data.thresholds })].filter(Boolean);
                });
                if (predictions.length) {
                    const open = predictions.filter(outcome => outcome === 'likely open').length;
                    return { label, count: `${open}/${predictions.length}`, answer: `${label}: ${open} of ${predictions.length} likely open` };
                }
                return { label, count: '—', answer: `${label}: No estimates for this slot` };
            }
            const answer = snapshot.answers[index];
            return { label, count: answer.count || '—', answer: `${label}: ${answer.count
                ? `${answer.value} ${answer.description}` : sentenceCase(answer.description)}` };
        }) : [];
        const web = document.documentElement.dataset.frame !== 'mini';
        const { element: table, revealActiveColumn } = renderSlotHeatmap({
            label: mode === 'history' ? priorName : mode === 'every' ? 'Every slot' : 'Sections by slot',
            groups: typeGroups, columns, slotColumnCount: web && wideSections.matches ? slotColumnCount : columns.length,
            readerColumn: reader < 0 ? undefined : reader, activeColumn: initial,
            compact: !web || phoneSections.matches,
            footerLabel: forecastMode ? 'Likely open' : estimates && live ? 'Sections' : 'With seats',
            timingHeading: live && currentLabel ? `In ${currentLabel}` : 'Full by',
            sort, onSort(next) { sort = next; }, expandedGroups, onSelect(index) { selectedLabel = slotLabel(slots[index]); },
            removals: snapshot.removals,
            // Before registration the graph shows last year, whose sections were different ones.
            openGraph: old || state.termState === 'before' ? undefined : openGraph,
            watch: name => Object.hasOwn(term.detail.s, name) && !removed.has(name) ? watch(name, renderSignal.signal) : undefined,
            comparison: priorName && (index => otherTermSummary({
                name: old ? term.summary.semester : priorName, slots: priorSnapshot?.slots ?? [], data: priorSnapshot,
            }, slotLabel(slots[index]))),
        });

        const liveRows = Object.values(detail.s);
        const noSeats = liveRows.length > 0 && liveRows.every(sec => sec.cc === 0);
        const open = liveRows.filter(sec => sec.ce < sec.cc).length;
        const breadth = `${formatNumber(open)} of ${formatNumber(liveRows.length)}`;
        const gainTotal = Object.values(gain).reduce((sum: number, count) => sum + Number(count ?? 0), 0);
        const seatedRows = liveRows.filter(sec => sec.cc > 0);
        const capacity = seatedRows.reduce((sum, sec) => sum + sec.cc, 0);
        const taken = seatedRows.reduce((sum, sec) => sum + sec.ce, 0);
        const left = seatedRows.reduce((sum, sec) => sum + Math.max(0, sec.cc - sec.ce), 0);
        const capacityDelta = forecastMode && prior
            ? capacity - Object.values(prior.detail.s).reduce((sum, sec) => sum + sec.cc, 0) : 0;
        const contextLine = `${summary.semester}${old || ended ? ' at close' : forecastMode ? ' forecast'
            : live && currentLabel ? `, in ${currentLabel}` : ''}. ${noSeats
            ? `${NO_SEATS} in ${formatNumber(liveRows.length)} ${liveRows.length === 1 ? 'section' : 'sections'}.`
            : liveRows.length ? `${formatNumber(left)} of ${formatNumber(capacity)} seats left${capacity && (state.termState !== 'before' || taken)
                ? ` (${percent.format(taken / capacity)} taken)` : ''}, ${breadth} ${liveRows.length === 1 ? 'section' : 'sections'} open.` : 'All sections removed.'}`;
        const capacityLine = capacityDelta ? ` ${formatNumber(Math.abs(capacityDelta))} ${capacityDelta > 0 ? 'more' : 'fewer'} ${Math.abs(capacityDelta) === 1 ? 'seat' : 'seats'} than ${priorName}.` : '';
        const currentLine = gainTotal && currentLabel ? ` ${formatDelta(gainTotal)} seats left in ${currentLabel}.` : '';
        const caption = element('p', sentences(contextLine, currentLine.trim(), capacityLine.trim()), 'meta section-caption');
        const limit = limitingTypeLabel(summary, liveRows.map(sec => ['', sec.t, sec.ce, sec.cc]));
        if (live && limit && liveRows.length) {
            const status = seatTag(course.left, course.capacity, false, true);
            status.textContent = `${limit}: ${status.textContent}`;
            caption.append(' ', status, '.');
        }
        if (access) caption.append(` ${access}.`);
        else if (!forecastMode && !old && reader >= 0 && !clock.opened) caption.append(` Your slot, ${slotName}, hasn’t opened yet.`);
        const legend = element('p', '', 'meta legend');
        const timing = live && currentLabel ? `In ${currentLabel} shows how seats left changed since that slot opened.` : '';
        if (matrix) {
            const shading = element('span');
            const swatch = element('i', '', 'heat-swatch');
            swatch.setAttribute('aria-hidden', 'true');
            shading.append(swatch, ' Stronger shading means ', forecastMode ? 'more likely to be full.'
                : estimates && live ? 'fewer seats left or more likely to be full.' : 'fewer seats left.');
            legend.append(shading, ' ', sentences(reader >= 0 && 'Yellow marks your slot',
                estimates && live && 'The bottom row counts sections with seats in past slots and sections likely open in later slots',
                'To see details, select a slot'));
        } else legend.textContent = sentences('Each bar shows the share of seats taken', timing,
            live && estimates && 'To see when sections might fill, select Every slot',
            forecastMode && 'A dash under Full by means no estimate');
        panel.replaceChildren(caption, table, legend, ...[registrarFiles(summary.registrarFiles)].filter(Boolean));
        if (matrix) requestAnimationFrame(revealActiveColumn);
    }

    function update(nextRegistration: Registration | null) {
        if (registration?.label !== nextRegistration?.label) {
            selectedLabel = undefined;
        }
        registration = nextRegistration;
        const name = registration?.status ? 'At your slot' : ended ? 'At close' : live ? 'Current' : 'Timetable';
        const choices: [Mode, string][] = [['at', name], ['every', 'Every slot']];
        if (priorName) choices.push(['history', priorName]);
        const focus = document.activeElement?.id;
        const controls = tabs('Sections by slot', panel, choices, mode, next => { mode = next; draw(); });
        const previousTabs = root.querySelector('[role=tablist]');
        if (previousTabs) previousTabs.replaceWith(controls);
        else {
            root = section('sections-by-slot', 'Sections by slot', controls);
            root.append(panel);
        }
        draw();
        if (focus?.startsWith('section-slot-panel-')) root.querySelector<HTMLElement>(`[id="${focus}"]`)?.focus();
        return root;
    }
    return { update };
}
