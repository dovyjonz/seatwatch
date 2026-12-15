import { filterChanges } from '../model/changeFilter.mjs';
import { verdict } from '../model/forecast.mjs';
import { formatDelta, formatNumber } from '../model/format.mjs';
import { buildHeatmapTerm, heatmapColumns, otherTermSummary, removedSections } from '../model/heatmap.mjs';
import { sectionChips } from '../model/eventText.mjs';
import { forecastSlot, sectionForecast } from '../model/registrationForecast.mjs';
import { sectionSlotSeatsLeftDelta } from '../model/seatMovement.mjs';
import { compareSections, sectionGroupName, sectionTypeName } from '../model/sectionTypes.mjs';
import { getSlotState, openSlotAt, recapMilestones, slotLabel, toInstant } from '../model/slots.mjs';
import { seatStatus } from '../model/status.mjs';
import { renderKitTag } from './tags';
import { type Change, type CourseTerm, type SlotState, courseEventContext } from './courseData';
import { element, section, tabs } from './courseMarkup';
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
    forecast?: { data: Forecast; course: Forecast['courses'][string] };
};

const percent = new Intl.NumberFormat('en', { style: 'percent' });

function sectionChanges(code: string, changes: Change[], context: ReturnType<typeof courseEventContext>['context']) {
    const chips = sectionChips(changes, context);
    if (!chips.length) return;
    const group = element('div', '', 'section-chips meta');
    for (const chip of chips.slice(0, 2)) {
        const note = element('span', chip.text, `section-change ${chip.className}`);
        if ('strike' in chip) {
            const start = chip.text.indexOf(chip.strike);
            if (start >= 0) note.replaceChildren(chip.text.slice(0, start), element('s', chip.strike), chip.text.slice(start + chip.strike.length));
        }
        group.append(note);
    }
    if (chips.length > 2) {
        const text = chips[2].text;
        const link = element('a', text, 'action');
        link.href = `#changes-${encodeURIComponent(code)}`;
        link.setAttribute('aria-label', `${text} for section ${code}`);
        group.append(link);
    }
    return group;
}

export function seatTag(left: number, capacity: number, removed = false, count = false, before = false) {
    const status = before && !removed && left > 0 && left === capacity
        ? { text: 'Open', className: '' } : seatStatus(left, capacity, removed);
    const tone = status.className === 'full' ? 'full' : status.className === 'fast' ? 'risky'
        : removed ? undefined : 'open';
    const text = !count || left <= 0 ? status.text
        : `${status.text === 'Few left' ? 'Only ' : ''}${formatNumber(left)} left`;
    return renderKitTag(text, tone);
}

export function renderCourseSections({ code, term, state, prior, priorName, watch, forecast }: Context) {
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
    let kinds: string[] = [];
    let sort: Heatmap['sort'];
    const expandedGroups = new Set<string>();
    let selectedLabel: string;
    let renderSignal: AbortController;
    let root = section('sections-by-slot', 'Sections by slot');

    function historyModel(data: CourseTerm) {
        const clock = data === term ? state : getSlotState(data.summary, { isLatest: false, now: state.now });
        const { context, eventIndex } = courseEventContext(code, data, clock);
        const changes = data.payload.changes.filter((change: Change) => change.course === code);
        const indexed = changes.map((change: Change) => ({ ...change, t: eventIndex.get(change.t) }));
        const visible = filterChanges(indexed, kinds);
        const { summary, detail, payload } = data;
        const slots = heatmapColumns(summary.milestones);
        const snapshot = buildHeatmapTerm({
            detail, timestamps: payload.timestamps, asOf: summary.asOf,
            milestones: summary.milestones, context, changes: indexed, marked: visible,
        });
        return { slots, snapshot, changes, visible, context };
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
        const { slots, snapshot, changes, visible, context } = historyModel(data);
        const priorSnapshot = (old ? term : prior) ? historyModel(old ? term : prior) : null;
        const readerLabel = registration?.slot && slotLabel(registration.slot);
        const reader = readerLabel ? slots.findIndex(slot => slotLabel(slot) === readerLabel) : -1;
        const clock = forecastSlot(old ? null : registration, state.now);
        const forecastMode = Boolean(!old && forecast && registration && registration.status === 'round'
            && state.termState === 'before');
        const matrix = mode !== 'at';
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
            const expected = prediction?.outcome && prediction.outcome !== 'permission only';
            const status = left === 0 ? seatTag(left, sec.cc) : access ? renderKitTag(access)
                : expected ? renderKitTag(sentenceCase(prediction.outcome), verdictTone(prediction.outcome))
                    : seatTag(left, sec.cc, false, true);
            if (live && expected) {
                status.title = prediction.fullBy ? `Usually fills by ${prediction.fullBy}` : 'Usually has seats';
            }
            const row: Row = {
                section: sectionCode, professor: sec.in, enrolled: sec.ce, capacity: sec.cc, status,
                statusValue: expected ? ['likely full', 'risky', 'likely open'].indexOf(prediction.outcome) : left,
                timing: live ? formatDelta(gain[sectionCode] ?? 0) || '—'
                    : access === 'Permission only' ? '—' : prediction ? prediction.fullBy ?? 'Not expected'
                        : fullAt ? fullSlot === null ? 'Before P1' : slotLabel(slots[fullSlot]) : 'Never full',
                timingValue: live ? gain[sectionCode] ?? null : access === 'Permission only' ? null : prediction?.fullBy
                    ? forecast.data.slots.indexOf(prediction.fullBy) : fullSlot,
                changes: sectionChanges(sectionCode, visible.filter(change => change.section === sectionCode), context),
                observations: matrix ? slots.map((slot, index) => {
                    const observation = modelRows.get(sectionCode)?.cells[index];
                    const events = observation?.events;
                    const marks = observation?.marks;
                    const label = slotLabel(slot);
                    const beforeReader = !old && reader >= 0 && index < reader && !clock.opened;
                    if (beforeReader) return { label: '—', fill: null, unavailableReason: 'Before your slot' };
                    const estimated = forecast?.course.sections[sectionCode];
                    const forecastIndex = forecast?.data.slots.indexOf(label) ?? -1;
                    if (!old && registration?.status === 'round' && left > 0 && estimated && forecastIndex >= 0
                        && toInstant(slot.time) > toInstant(summary.asOf)) {
                        const probability = estimated.live?.p[label] ?? estimated.p[forecastIndex];
                        if (probability != null) return { label: percent.format(probability), fill: probability, marks, events };
                    }
                    if (observation?.left == null) return {
                        label: '—', fill: null, events, marks,
                        unavailableReason: toInstant(slot.time) <= toInstant(summary.asOf) ? 'Not offered yet' : snapshot.answers[index].description,
                    };
                    return { label: formatNumber(observation.left), fill: observation.capacity
                        ? 1 - observation.left / observation.capacity : 0, marks, events };
                }) : [],
            };
            const type = sectionTypeName(summary, sec.t);
            const group = sectionGroupName(type);
            const list = groups.get(group) ?? [];
            list.push(row);
            groups.set(group, list);
        }
        const removed = removedSections(detail, payload.timestamps, changes, payload.changeTimestamps);
        if (removed.size) {
            groups.set('Removed sections', [...removed].map(([code, removal]) => {
                const status = seatTag(0, 0, true);
                status.title = Number.isFinite(removal.time) ? `Removed ${new Date(removal.time).toLocaleDateString('en-GB', {
                    timeZone: 'Asia/Almaty', day: 'numeric', month: 'short',
                })}` : 'Removed';
                if (removal.loss != null) status.title += ` (${formatDelta(removal.loss)} seats)`;
                status.setAttribute('aria-label', `Gone. ${status.title}`);
                return {
                    section: code, professor: '—', enrolled: null, capacity: 0, status, statusValue: null,
                    timing: '—', timingValue: null, observations: [], removed: true,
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
            if (!old && reader >= 0 && index < reader && !clock.opened) {
                return { label, answer: `${label}: Before your slot`, count: '—' };
            }
            const estimateIndex = forecast?.data.slots.indexOf(label) ?? -1;
            if (!old && forecast && registration?.status === 'round' && estimateIndex >= 0 &&
                toInstant(slot.time) > toInstant(summary.asOf)) {
                const result = { status: 'round', round: Number(slot.round.slice(1)), slot: label };
                const predictions = Object.entries(detail.s).flatMap(([name, sec]) => {
                    if (sec.ce >= sec.cc) return [];
                    return [verdict(result, forecast.course, name, state.now, { thresholds: forecast.data.thresholds })].filter(Boolean);
                });
                if (predictions.length) {
                    const open = predictions.filter(outcome => outcome === 'likely open').length;
                    return { label, count: `${open}/${predictions.length}`, answer: `${label}: ${open} of ${predictions.length} likely open` };
                }
            }
            const answer = snapshot.answers[index];
            return { label, count: answer.count || '—', answer: `${label}: ${answer.count
                ? `${answer.value} ${answer.description}` : sentenceCase(answer.description)}` };
        }) : [];
        const web = document.documentElement.dataset.frame !== 'mini';
        const { element: table } = renderSlotHeatmap({
            label: mode === 'history' ? priorName : mode === 'every' ? 'Every slot' : 'Sections by slot',
            groups: typeGroups, columns, slotColumnCount: web && wideSections.matches ? slotColumnCount : columns.length,
            readerColumn: reader < 0 ? undefined : reader, activeColumn: initial,
            showProfessor: web && !phoneSections.matches,
            timingHeading: live && currentLabel ? `In ${currentLabel}` : 'Full by',
            sort, onSort(next) { sort = next; }, expandedGroups, onSelect(index) { selectedLabel = slotLabel(slots[index]); },
            removals: snapshot.removals,
            watch: name => Object.hasOwn(term.detail.s, name) && !removed.has(name) ? watch(name, renderSignal.signal) : undefined,
            comparison: priorName && (index => otherTermSummary({
                name: old ? term.summary.semester : priorName, slots: priorSnapshot?.slots ?? [], data: priorSnapshot?.snapshot ?? null,
            }, slotLabel(slots[index]))),
        });

        const liveRows = Object.values(detail.s);
        const open = liveRows.filter(sec => sec.ce < sec.cc).length;
        const breadth = `${formatNumber(open)} of ${formatNumber(liveRows.length)}`;
        const totals = `${breadth} open`;
        const gainTotal = Object.values(gain).reduce((sum: number, count) => sum + Number(count ?? 0), 0);
        const capacity = liveRows.reduce((sum, sec) => sum + sec.cc, 0);
        const taken = liveRows.reduce((sum, sec) => sum + sec.ce, 0);
        const left = liveRows.reduce((sum, sec) => sum + Math.max(0, sec.cc - sec.ce), 0);
        const capacityDelta = forecastMode && prior
            ? capacity - Object.values(prior.detail.s).reduce((sum, sec) => sum + sec.cc, 0) : 0;
        const contextLine = `${summary.semester}${old || ended ? ' at close' : forecastMode ? ' forecast'
            : live && currentLabel ? `, in ${currentLabel}` : ''}. ${liveRows.length
            ? `${formatNumber(left)} of ${formatNumber(capacity)} seats left${capacity && (state.termState !== 'before' || taken)
                ? ` (${percent.format(taken / capacity)} taken)` : ''}, ${breadth} ${liveRows.length === 1 ? 'section' : 'sections'} open.` : 'All sections removed.'}`;
        const capacityLine = capacityDelta ? ` ${formatNumber(Math.abs(capacityDelta))} ${capacityDelta > 0 ? 'more' : 'fewer'} ${Math.abs(capacityDelta) === 1 ? 'seat' : 'seats'} than ${priorName}.` : '';
        const currentLine = gainTotal && currentLabel ? ` ${formatDelta(gainTotal)} seats left in ${currentLabel}.` : '';
        const caption = element('div', '', 'meta section-caption');
        const totalsLine = element('p', contextLine + currentLine + capacityLine);
        if (live && course.limitingType && liveRows.length) {
            const status = seatTag(course.left, course.capacity, false, true);
            status.textContent = `${course.limitingType}: ${status.textContent}`;
            totalsLine.append(' ', status, '.');
        }
        caption.append(totalsLine, element('p',
            `${old || ended ? 'At close' : slotName ?? (access ? 'At your slot' : 'Timetable')}: ${access ||
                (!old && reader >= 0 && !clock.opened ? 'Slot not open yet' : totals)}`));
        const legend = element('p', '', `meta legend${matrix ? ' cluster' : ''}`);
        const timing = live && currentLabel ? `In ${currentLabel} shows how seats left changed since that slot opened.` : '';
        if (matrix) {
            const shading = element('span');
            const swatch = element('i', '', 'heat-swatch');
            swatch.setAttribute('aria-hidden', 'true');
            shading.append(swatch, forecastMode ? ' Darker = more likely full' : ' Stronger shading = fewer seats left');
            legend.append(shading);
            if (timing) legend.append(element('span', timing));
            if (reader >= 0) legend.append(element('span', `Yellow: your slot, ${slotLabel(slots[reader])}`));
            if (snapshot.rows.some(row => row.cells.some(cell => cell.events.length))) {
                for (const [mark, label] of [['professor', 'New professor'], ['added', 'Seats added'], ['cut', 'Seats cut']]) {
                    legend.append(element('span', label, `heat-${mark}-mark`));
                }
            }
            if (forecastMode || (live && !old)) legend.append(element('span', 'A dash means no count or estimate is available for that slot.'));
        } else legend.textContent = `Bars show seats taken out of capacity${forecastMode ? ' at publication' : ''}. ${timing}`.trim();
        panel.replaceChildren(caption, table, legend);
    }

    function update(nextRegistration: Registration | null, nextKinds: string[]) {
        if (registration?.label !== nextRegistration?.label) {
            selectedLabel = undefined;
        }
        registration = nextRegistration;
        kinds = nextKinds;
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
