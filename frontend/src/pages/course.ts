import '../components/header';
import '../ui/pages/course.css';
import { renderChips } from '../components/chips';
import { renderHeatmap } from '../components/heatmap';
import { renderKPIs } from '../components/kpi';
import { renderPageWatchToggle, startWatchPage } from '../components/miniapp';
import { renderSeatBar, renderSeatStrip } from '../components/seatStrip';
import { renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { renderSparkline } from '../components/sparkline';
import { renderStepGraph } from '../components/stepGraph';
import { enableTableSort, wrapTable } from '../components/table';
import { renderStatusTag } from '../components/tags';
import { buildSectionActivityTimeline } from '../historicalComparison.mjs';
import { loadDepartmentPayload, loadSemesterManifest } from '../manifestData.mjs';
import { buildCourseSeries } from '../model/courseSeries.mjs';
import { allChangesEntry, graphMarkers, sectionChips } from '../model/eventText.mjs';
import { formatDelta, formatNumber, formatTime } from '../model/format.mjs';
import { buildHeatmapTerm, buildProfessorRows, removedSections } from '../model/heatmap.mjs';
import { limitingTypeLabel, shortSectionType } from '../model/sectionTypes.mjs';
import {
    fullByLabel, getDayWindow, getSlots, getSlotState, getYourSlot, openSlotAt, readYear, saveYear,
    slotGainHeader, slotGroupLabel, toInstant, YEARS,
} from '../model/slots.mjs';
import { getManifestUrl, semesterToSlug } from '../urlSlugs.mjs';

type Summary = Awaited<ReturnType<typeof loadSemesterManifest>>['summary'];
type Course = Summary['courses'][string];
type SlotState = ReturnType<typeof getSlotState>;
type GraphOptions = Parameters<typeof renderStepGraph>[1];
type Section = {
    t: string;
    in: string;
    ce: number;
    cc: number;
    h: { i: number; e: number; c: number; f: number }[];
};
type Detail = { s: Record<string, Section>; ev: { et: string; sc: string; nv?: string; timestampIdx?: number }[] };
type Change = { t: number; course: string; section: string; kind: string; value?: number; related?: string };

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const changeDay = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
});
const markerColours = {
    'var(--ink)': 'ink', 'var(--ink-2)': 'ink-3', 'var(--up)': 'up', 'var(--down)': 'down',
} as const;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
}

function segment(label: string) {
    const group = element('div', '', 'seg');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    return group;
}

function segmentButton(label: string, pressed = false) {
    const button = element('button', label, 'btn');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    return button;
}

function yearButtons(onPick: (year: string) => void) {
    const group = segment('Pick your year');
    for (const option of YEARS) {
        const button = segmentButton(option);
        button.addEventListener('click', () => onPick(option));
        group.append(button);
    }
    return group;
}

function yourSlot(state: SlotState, year: string, onPick: (year: string) => void) {
    const block = element('span', '', 'course-your-slot');
    const showSlot = (year: string) => {
        const restoreFocus = block.contains(document.activeElement);
        const your = getYourSlot(state, year);
        block.replaceChildren(
            element('span', your ? `${slotGroupLabel(your.slot)} ${formatTime(your.slot.time)}` : '—', 'display'),
            element('small', your?.text ?? 'No matching slot', 'mute'),
        );
        if (restoreFocus) {
            block.tabIndex = -1;
            block.focus();
        }
    };
    if (year) showSlot(year);
    else block.append(element('small', 'Pick your year', 'mute'), yearButtons(onPick));
    return { block, showSlot };
}

function renderCourseKPIs(
    summary: Summary, course: Course, detail: Detail, state: SlotState, changes: Change[], yourSlotValue: HTMLElement,
) {
    const ended = state.termState === 'ended';
    const sections = Object.entries(detail.s).map(([code, section]) => ({
        code, type: section.t, enrolled: section.ce, capacity: section.cc,
    }));
    const open = sections.filter(section => section.enrolled < section.capacity).length;
    const gone = sections.length === 0;
    const cap = formatNumber(course.capacity);
    const type = limitingTypeLabel(summary, course);
    const limiting = type ? ` · ${type}` : '';
    const items: Parameters<typeof renderKPIs>[0][number][] = [
        {
            label: 'Sections',
            value: renderSeatStrip(sections, summary, 'kpi'),
            caption: `${formatNumber(open)} of ${formatNumber(sections.length)} open${ended ? ' at end' : ''}`,
        },
        {
            label: 'Seats left', value: gone ? 0 : course.left,
            caption: gone ? 'all sections removed' : `of ${cap}${ended ? ' at end' : ''}${limiting}`,
        },
    ];
    if (ended) {
        const full = fullByLabel(state.slots, course.fullBy);
        const count = (kinds: string[]) => formatNumber(changes.filter(change => kinds.includes(change.kind)).length);
        items.push(
            { label: 'Full by', value: element('span', full.text, `display ${full.className}`), caption: 'every section' },
            {
                label: 'Changes', value: changes.length,
                caption: `${count(['removed'])} removed, ${count(['reopened', 'reopenedByCap'])} reopened, ${count(['profAssigned', 'profReplaced'])} new professor`,
            },
        );
    } else {
        const slot = state.slots[state.buildOpenSlotIndex ?? -1];
        const gain = slot && state.termState === 'live' && course.atSlotStart !== null
            ? course.enrolled - course.atSlotStart : 0;
        const percent = course.capacity ? Math.round(100 * (course.capacity - course.left) / course.capacity) : 0;
        items.push(
            {
                label: 'Taken', value: `${formatNumber(percent)}%`,
                caption: gain ? `${formatDelta(gain)} in ${slotGroupLabel(slot)} slot` : undefined,
                tone: gain < 0 ? 'fl' : 'up',
            },
            { label: 'Your slot', value: yourSlotValue },
        );
    }
    return renderKPIs(items, '2');
}

function courseEvents(code: string, summary: Summary, state: SlotState, detail: Detail, changeTimestamps: string[]) {
    // Classified events may use additional timestamps beyond the history table.
    // Give eventText a chronological index shared by events and history points.
    const chronological = changeTimestamps.map((time, index) => ({ time: toInstant(time), index }))
        .sort((a, b) => a.time - b.time);
    const eventIndex = new Map(chronological.map(({ index }, position) => [index, position]));
    const eventContext = {
        termState: state.termState, now: state.now,
        timestamps: chronological.map(({ time }) => new Date(time).toISOString()),
        slots: state.slots.map(slot => ({ ...slot, time: new Date(toInstant(slot.time)).toISOString() })),
        sectionTypeNames: summary.sectionTypeNames,
        sectionHistory: {
            [code]: Object.fromEntries(Object.entries(detail.s).map(([section, { h }]) => [
                section, h.map(point => ({ timestampIdx: eventIndex.get(point.i), enrollment: point.e })),
            ])),
        },
    };
    return { eventIndex, eventContext };
}

function appendChips(cell: HTMLElement, code: string, chips: ReturnType<typeof sectionChips>) {
    if (!chips.length) return;
    const group = renderChips(chips, { moreHref: `#changes-${encodeURIComponent(code)}` });
    const link = group.querySelector('a');
    if (link) link.setAttribute('aria-label', `${link.textContent} for section ${code}`);
    cell.append(group);
}

function renderSections(
    root: HTMLElement, code: string, summary: Summary, state: SlotState, detail: Detail,
    timestamps: string[], changeTimestamps: string[], changes: Change[], events: ReturnType<typeof courseEvents>,
) {
    const heading = root.querySelector('h2');
    const ended = state.termState === 'ended';
    if (ended) heading.replaceChildren('Sections at end', element('span', ' of term', 'course-heading-end'));
    else heading.textContent = 'Sections now';
    const day = getDayWindow(summary, state.now);
    const { start: dayStart, end: dayEnd } = day;
    const times = timestamps.map(toInstant);
    const starts = state.slots.map(slot => toInstant(slot.time));
    const asOf = toInstant(summary.asOf);
    const open = state.buildOpenSlotIndex ?? -1;
    const snapshotAt = (time: number) => times.findLastIndex(observed => observed <= time);
    const ends = [...starts.slice(1), summary.termEnd ? toInstant(summary.termEnd) : asOf];
    const slotEndIndices = ends.slice(0, open + 1).map(snapshotAt);
    const sampleIndices = ended ? slotEndIndices : Array.from({ length: 24 }, (_, index) => (
        snapshotAt(dayStart + (dayEnd - dayStart) * index / 23)
    ));
    const slotStartIndex = snapshotAt(starts[open]);
    const gainHeader = slotGainHeader(state);
    const { eventIndex, eventContext } = events;
    const bySection = new Map<string, Change[]>();
    for (const change of changes) {
        const group = bySection.get(change.section) ?? [];
        group.push({ ...change, t: eventIndex.get(change.t) });
        bySection.set(change.section, group);
    }
    const table = element('table', '', 'course-table');
    // Preserve table semantics when the narrow layout changes the display types.
    table.setAttribute('role', 'table');
    const caption = table.createCaption();
    caption.className = 'visually-hidden';
    caption.textContent = heading.textContent;
    const header = table.createTHead().insertRow();
    const addHeader = (label: string, className = '', sort?: [string, 'text' | 'number']) => {
        const cell = element('th', label, className);
        cell.scope = 'col';
        if (sort) {
            [cell.dataset.sortLabel, cell.dataset.type] = sort;
        }
        header.append(cell);
        return cell;
    };
    const sectionHeader = addHeader('Sec', '', ['Section', 'text']);
    const professorHeader = addHeader('Professor', '', ['Professor', 'text']);
    addHeader('Taken');
    addHeader(ended ? 'Taken by slot' : `${day.label}–${formatTime(day.end)}`);
    const leftHeader = addHeader('Left', 'r', ['Seats left', 'number']);
    leftHeader.setAttribute('aria-sort', 'descending');
    if (gainHeader) addHeader(gainHeader.label, 'r');
    addHeader('Status', 'r');

    const live = table.createTBody();
    const removed = table.createTBody();
    for (const body of [live, removed]) body.setAttribute('role', 'rowgroup');
    const ordered = Object.entries(detail.s).sort(([codeA, a], [codeB, b]) => (
        (b.cc - b.ce) - (a.cc - a.ce) || collator.compare(codeA, codeB)
    ));
    const removals = removedSections(detail, timestamps, changes, changeTimestamps);

    function addSectionCode(row: HTMLTableRowElement, code: string, gone = false) {
        const cell = element('th', gone ? '' : code, 'course-section-code');
        cell.scope = 'row';
        cell.setAttribute('role', 'rowheader');
        cell.dataset.value = code;
        if (gone) cell.append(element('s', code));
        row.append(cell);
    }
    function addChips(cell: HTMLElement, code: string, changes: Change[]) {
        const chips = sectionChips(changes, eventContext);
        appendChips(cell, code, chips);
    }

    for (const [code, section] of ordered) {
        const row = live.insertRow();
        addSectionCode(row, code);
        const professor = row.insertCell();
        professor.className = 'course-professor';
        professor.dataset.value = section.in;
        professor.append(element('span', section.in || '—', 'course-professor-name'));
        addChips(professor, code, bySection.get(code) ?? []);
        const taken = row.insertCell();
        taken.className = 'course-taken';
        taken.append(renderSeatBar(section.ce, section.cc),
            element('span', `${formatNumber(section.ce)}/${formatNumber(section.cc)}`, 'small mute'));

        const activity = buildSectionActivityTimeline(code, section, detail.ev, timestamps, detail);
        const pointAt = (index: number) => (
            activity.isActiveAt(index) ? section.h.findLast(point => point.i <= index) : undefined
        );
        const spark = row.insertCell();
        spark.className = 'course-spark';
        renderSparkline(spark, {
            values: sampleIndices.map(index => 100 * (pointAt(index)?.f ?? 0)),
            termState: ended ? 'ended' : 'live',
            dayWindow: { start: dayStart, end: dayEnd },
            slotStarts: starts,
        });

        const left = section.cc - section.ce;
        const leftCell = row.insertCell();
        leftCell.className = 'r big course-left';
        leftCell.append(element('span', 'Seats left ', 'visually-hidden course-phone-label'), formatNumber(left));
        leftCell.dataset.value = String(left);
        if (gainHeader) {
            const cell = row.insertCell();
            cell.className = 'r small course-gain';
            if (ended) {
                const full = slotEndIndices.findIndex(index => {
                    const point = pointAt(index);
                    return point && point.e >= point.c;
                });
                const label = fullByLabel(state.slots, full);
                cell.classList.add(label.className);
                cell.textContent = label.text;
            } else {
                const start = pointAt(slotStartIndex);
                if (start || detail.ev.some(event => event.sc === code && event.et === 'section_added'
                    && times[event.timestampIdx] > starts[open])) {
                    const gain = section.ce - (start?.e ?? 0);
                    cell.classList.add(gain < 0 ? 'fl' : 'up');
                    cell.textContent = formatDelta(gain);
                }
            }
        }
        const status = row.insertCell();
        status.className = 'r course-row-status';
        status.append(renderStatusTag(left, section.cc));
    }

    for (const [sectionCode, removal] of [...removals].sort(([a], [b]) => collator.compare(a, b))) {
        const row = removed.insertRow();
        row.className = 'course-removed';
        addSectionCode(row, sectionCode, true);
        const professor = row.insertCell();
        professor.className = 'course-professor';
        const name = detail.ev.findLast(event => event.sc === sectionCode && event.et === 'instructor_changed')?.nv;
        professor.append(element('span', name || '—', 'course-professor-name'));
        const note = row.insertCell();
        note.className = 'course-removal-note';
        note.colSpan = 2;
        const t = eventContext.timestamps.indexOf(new Date(removal.time).toISOString());
        const change = { course: code, kind: 'removed', section: sectionCode, t, value: removal.loss };
        const chips = sectionChips(
            [change, ...(bySection.get(sectionCode) ?? []).filter(event => event.kind !== 'removed')],
            eventContext,
        );
        if (chips[0]?.text.startsWith('Removed')) chips.shift();
        const lossText = removal.loss === null ? '' : formatDelta(removal.loss);
        const { time } = allChangesEntry(change, eventContext);
        const removalLabel = element('span', `Removed ${time}`, 'small fl');
        if (lossText) removalLabel.append(element('span', `, ${lossText}`, 'course-phone-label'));
        note.append(removalLabel);
        appendChips(note, sectionCode, chips);
        const loss = row.insertCell();
        loss.className = 'r big fl course-left';
        loss.textContent = lossText;
        if (gainHeader) row.insertCell().className = 'course-gain';
        const status = row.insertCell();
        status.className = 'r course-row-status';
        status.append(renderStatusTag(0, 0, true));
    }

    for (const row of [...live.rows, ...removed.rows]) {
        row.setAttribute('role', 'row');
        for (const cell of row.querySelectorAll('td')) cell.setAttribute('role', 'cell');
    }
    root.querySelector('.skeleton').replaceWith(wrapTable(table));
    enableTableSort(table);
    const sort = segment('Sort sections');
    sort.classList.add('course-sort');
    const controls = [leftHeader, sectionHeader, professorHeader].map(column => {
        const button = segmentButton(column.dataset.sortLabel, column.hasAttribute('aria-sort'));
        button.addEventListener('click', () => column.querySelector('button').click());
        sort.append(button);
        return { column, button };
    });
    const syncSort = () => {
        for (const { column, button } of controls) {
            button.setAttribute('aria-pressed', String(column.hasAttribute('aria-sort')));
        }
    };
    table.addEventListener('command', syncSort);
    table.addEventListener('click', syncSort);
    root.querySelector('.h2').append(sort);

    // The phone layout keeps the initial seats-left order when resized from a sorted desktop.
    const initialRows = [...live.rows];
    // Same threshold as the `course-sections` container query in course.css.
    let phone = root.getBoundingClientRect().width < 552;
    new ResizeObserver(([entry]) => {
        const matches = entry.contentBoxSize[0].inlineSize < 552;
        if (matches === phone) return;
        phone = matches;
        if (!matches) return;
        for (const row of initialRows) {
            if (typeof live.moveBefore === 'function') live.moveBefore(row, null);
            else live.append(row);
        }
        for (const { column } of controls) column.removeAttribute('aria-sort');
        leftHeader.setAttribute('aria-sort', 'descending');
        syncSort();
    }).observe(root);
}

function renderAllChanges(sections: HTMLElement, changes: Change[], context: ReturnType<typeof courseEvents>['eventContext']) {
    const details = element('details', '', 'course-changes');
    details.id = 'changes';
    details.append(element('summary', 'All changes'));

    const targets = new Map<string, HTMLLIElement>();
    const ordered = changes.toSorted((a, b) => b.t - a.t);
    const groups = new Map<string | number, { label: string; entries: Change[] }>();
    const ended = context.termState === 'ended';
    for (const change of ordered) {
        const time = toInstant(context.timestamps[change.t]);
        const slotIndex = ended ? openSlotAt(context.slots, time) ?? -1 : undefined;
        const slot = context.slots[slotIndex];
        const label = ended ? (slot ? `${slot.round} ${slot.group}` : 'Before P1')
            : changeDay.format(time).replace(',', '');
        const key = slotIndex ?? label;
        const group = groups.get(key) ?? { label, entries: [] };
        group.entries.push(change);
        groups.set(key, group);
    }
    for (const { label, entries } of groups.values()) {
        const list = element('ol', '', 'course-changes-list');
        list.setAttribute('role', 'list');
        list.setAttribute('aria-label', label);
        for (const change of entries) {
            const entry = allChangesEntry(change, context);
            if (!entry) continue;
            const row = element('li');
            for (const section of [entry.section, change.related]) {
                if (!section) continue;
                const fragment = `#changes-${encodeURIComponent(section)}`;
                if (targets.has(fragment)) continue;
                // Paired changes can be reached from either section's row.
                const anchor = row.id ? row.appendChild(element('span')) : row;
                anchor.id = `changes-${section}`;
                row.tabIndex = -1;
                targets.set(fragment, row);
            }
            const description = element('span');
            const was = entry.strike ? entry.text.indexOf(` · was ${entry.strike}`) : -1;
            if (was < 0) description.textContent = entry.text.replaceAll(' · ', ', ');
            else {
                const end = was + ' · was '.length;
                description.append(entry.text.slice(0, end).replaceAll(' · ', ', '), element('s', entry.strike),
                    entry.text.slice(end + entry.strike.length).replaceAll(' · ', ', '));
            }
            const time = element('time', entry.time, 'mute');
            time.dateTime = context.timestamps[change.t];
            row.append(element('span', entry.section, 'code'), description, time);
            list.append(row);
        }
        if (list.childElementCount) details.append(element('p', label, 'lab'), list);
    }
    if (details.childElementCount === 1) details.append(element('p', 'No section changes.', 'mute'));
    sections.after(details);

    function reveal(fragment: string) {
        const row = targets.get(fragment);
        if (!row) return;
        details.open = true;
        row.focus({ preventScroll: true });
        return row;
    }
    function revealFragment() {
        reveal(location.hash)?.scrollIntoView();
        if (location.hash === '#changes') details.open = true;
    }
    sections.addEventListener('click', event => {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#changes-"]');
        if (link) reveal(link.hash);
    });
    window.addEventListener('popstate', revealFragment);
    revealFragment();
    return details;
}

function graphSchedule(summary: Summary) {
    return {
        slots: getSlots(summary).map(({ time, round, group }) => ({ t: toInstant(time), round, group })),
        deadlines: summary.milestones.filter(({ kind }) => kind === 'deadline')
            .map(({ time, label }) => ({ t: toInstant(time), label })),
        termEnd: summary.termEnd ? toInstant(summary.termEnd) : undefined,
    };
}

async function loadPreviousCourse(code: string, semester: string) {
    const [season, year] = semester.split(' ');
    const previous = [...document.querySelectorAll('.site-term a')].map(link => link.textContent.trim())
        .findLast(label => label.startsWith(`${season} `) && Number(label.split(' ')[1]) < Number(year));
    if (!previous) return;
    try {
        const { summary, manifest, manifestUrl } = await loadSemesterManifest(`/data/${semesterToSlug(previous)}/manifest.json`);
        const course = summary.courses[code];
        if (!course) return { name: summary.semester };
        const payload = await loadDepartmentPayload(course.department, manifest, manifestUrl, new Map());
        const detail: Detail = payload.courses[code];
        return detail ? { name: summary.semester, term: { summary, course, detail, payload } } : { name: summary.semester };
    } catch {
        // A comparison failure leaves the selected term available.
        return undefined;
    }
}

function renderCourseGraph(
    root: HTMLElement, code: string, summary: Summary, course: Course, state: SlotState, detail: Detail,
    timestamps: string[], changes: Change[], context: ReturnType<typeof courseEvents>['eventContext'],
    previous: Awaited<ReturnType<typeof loadPreviousCourse>>['term'],
) {
    const schedule = graphSchedule(summary);
    if (!schedule.slots.length) {
        root.hidden = true;
        return;
    }
    const before = state.termState === 'before';
    const current = buildCourseSeries(detail, timestamps, summary, course);
    const prior = before || !current.types.length || !previous ? undefined : {
        name: previous.summary.semester,
        ...graphSchedule(previous.summary),
        ...buildCourseSeries(previous.detail, previous.payload.timestamps, previous.summary, previous.course),
    };
    const markers = before ? [] : graphMarkers(changes, context).flatMap(({ t, label, colour, count }) => {
        const marker = { t, label, colour: markerColours[colour] };
        // The graph counts individual markers when nearby observations merge.
        const size = count > 1 && label === `${formatNumber(count)} changes` ? count : 1;
        return Array.from({ length: size }, () => marker);
    });
    const removal = current.types.length ? undefined : changes.findLast(change => change.kind === 'removed');
    const now = Math.min(toInstant(summary.asOf), state.now,
        removal ? toInstant(context.timestamps[removal.t]) : Infinity);

    const title = element('h2', 'Seats taken by slot');
    title.id = 'course-graph-title';
    const heading = element('div', '', 'h2');
    const legend = element('span', '', 'lab course-graph-legend');
    const plot = element('div');
    heading.append(title, legend);
    root.removeAttribute('aria-hidden');
    root.setAttribute('role', 'region');
    root.setAttribute('aria-labelledby', title.id);
    root.classList.toggle('course-graph-ended-removal', Boolean(removal) && state.termState === 'ended');

    const types = segment('Section type');
    types.classList.add('course-graph-types');
    const buttons = current.types.map(type => segmentButton(shortSectionType(summary, type), type === current.defaultType));
    types.append(...buttons);
    root.replaceChildren(heading, ...(buttons.length > 1 ? [types] : []), plot);

    function draw(type: string) {
        const { taken, capacity } = current.byType.get(type) ?? { taken: [], capacity: [] };
        const previousType = prior?.byType.get(type);
        const comparison = prior?.slots.length && previousType?.taken.length
            && previousType.capacity.some(([, value]) => value > 0)
            && capacity.some(([time, value]) => time <= now && value !== null)
            ? { slots: prior.slots, termEnd: prior.termEnd, deadlines: prior.deadlines, ...previousType }
            : undefined;
        const prevName = comparison ? prior.name : undefined;
        legend.replaceChildren();
        if (!before) legend.append(element('span', 'Taken', 'course-legend-taken'));
        legend.append(element('span', 'Capacity', 'course-legend-capacity'));
        if (prevName) legend.append(element('span', prevName, 'course-legend-previous'));
        renderStepGraph(plot, {
            ...schedule,
            now,
            termState: state.termState as GraphOptions['termState'],
            series: { taken: before ? [] : taken, capacity, prev: comparison },
            bands: before ? undefined : { unavailable: current.unavailable },
            events: markers,
            ariaName: code,
            prevName,
            limitingLeft: course.left,
            caption: legend,
        });
    }

    for (const [index, button] of buttons.entries()) {
        button.addEventListener('click', () => {
            if (button.getAttribute('aria-pressed') === 'true') return;
            for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
            draw(current.types[index]);
        });
    }
    draw(current.defaultType);
}

function renderProfessors(
    summary: Summary, detail: Detail, prior: NonNullable<Awaited<ReturnType<typeof loadPreviousCourse>>['term']>,
) {
    const rows = buildProfessorRows(detail, prior.detail, prior.payload.timestamps, prior.summary, getSlots(prior.summary));
    if (!rows.length) return;
    const block = element('section', '', 'course-professors');
    block.id = 'course-professors';
    block.setAttribute('aria-labelledby', 'course-professors-title');
    const heading = element('div', '', 'h2');
    const title = element('h2', 'Professors');
    title.id = 'course-professors-title';
    const comparison = `${prior.summary.semester}: full by`;
    heading.append(title, element('span', comparison, 'lab'));
    const table = element('table');
    const caption = table.createCaption();
    caption.className = 'visually-hidden';
    caption.textContent = `Professors · ${comparison}`;
    const header = table.createTHead().insertRow();
    for (const [index, label] of ['Name', 'Sections', 'Left', 'Full by'].entries()) {
        const cell = element('th', label, index >= 2 ? 'r' : '');
        cell.scope = 'col';
        header.append(cell);
    }
    const body = table.createTBody();
    const coursesUrl = `/semesters/${semesterToSlug(summary.semester)}/courses/`;
    for (const { name, sections, left, fullBy } of rows) {
        const row = body.insertRow();
        const professor = element('th', '', 'course-professor-heading');
        professor.scope = 'row';
        const link = element('a', name);
        link.href = `${coursesUrl}?q=${encodeURIComponent(name)}`;
        professor.append(link);
        row.append(professor);
        row.insertCell().append(renderSeatStrip(sections, summary));
        row.append(element('td', formatNumber(left), 'r big'), element('td', fullBy.text, `r cn ${fullBy.className}`));
    }
    block.append(heading, table);
    wrapTable(table);
    return block;
}

function heatmapData(
    code: string, summary: Summary, state: SlotState, detail: Detail, timestamps: string[], changes: Change[],
    events: ReturnType<typeof courseEvents>, prior: Awaited<ReturnType<typeof loadPreviousCourse>>,
) {
    const model = (detail: Detail, timestamps: string[], summary: Summary, changes: Change[], events: ReturnType<typeof courseEvents>) =>
        buildHeatmapTerm({
            detail, timestamps, asOf: summary.asOf, context: events.eventContext, columns: state.slots,
            changes: changes.map(change => ({ ...change, t: events.eventIndex.get(change.t) })),
        });
    const current = {
        name: summary.semester + (state.termState === 'ended' ? '' : ', so far'),
        data: model(detail, timestamps, summary, changes, events),
    };
    if (!prior) return [current];
    const term = prior.term;
    if (!term) return [{ name: prior.name, data: null }, current];
    const earlier = getSlotState(term.summary, { isLatest: false, now: state.now });
    const context = courseEvents(code, term.summary, earlier, term.detail, term.payload.changeTimestamps);
    const previous = model(term.detail, term.payload.timestamps, term.summary,
        term.payload.changes.filter(change => change.course === code), context);
    return [{ name: prior.name, data: previous }, current];
}

async function renderCourse() {
    const watchForTerm = startWatchPage(true);
    const body = document.body;
    const code = body.dataset.initialCourse;
    const terms = document.querySelector<HTMLFormElement>('.course-terms');
    const options = [...terms.querySelectorAll('button')];
    const routeTerm = options[0];
    if (options.length > 1) terms.append(routeTerm);
    const requested = new URL(location.href).searchParams.get('term');
    const term = options.find(button => button.value === requested) ?? routeTerm;
    const isLatest = term === routeTerm && terms.dataset.latest === 'true';
    const manifestUrl = term === routeTerm ? getManifestUrl(document) : `/data/${term.value}/manifest.json`;
    const slotStrip = document.getElementById('course-slot-strip');
    const kpis = document.getElementById('course-kpis');
    const sections = document.getElementById('course-sections');
    const graph = document.getElementById('course-graph');
    const unavailable = document.getElementById('course-unavailable');
    const error = document.getElementById('course-error');
    const coursesUrl = `/semesters/${term.value}/courses/`;
    const breadcrumb = document.querySelectorAll<HTMLAnchorElement>('.course-breadcrumb a');
    breadcrumb[0].href = coursesUrl;
    const archivedCourse = term === routeTerm && !unavailable.hidden;
    unavailable.hidden = !archivedCourse;
    for (const node of [kpis, sections, graph]) node.hidden = archivedCourse;
    for (const button of options) button.setAttribute('aria-pressed', String(button === term));

    try {
        const { summary, manifest, manifestUrl: resolved, stale } = await loadSemesterManifest(manifestUrl);
        const clock = { isLatest, now: Date.now() };
        const strip = renderSlotStrip(summary, { ...clock, manifestStale: stale });
        strip.id = slotStrip.id;
        slotStrip.replaceWith(strip);

        const course = summary.courses[code];
        if (archivedCourse || !course) {
            unavailable.querySelector('span').textContent = `${code} isn't offered in ${summary.semester}.`;
            unavailable.querySelector('a').href = coursesUrl;
            unavailable.hidden = false;
            for (const node of [kpis, sections, graph]) node.hidden = true;
            return;
        }

        const [payload, previous] = await Promise.all([
            loadDepartmentPayload(course.department, manifest, resolved, new Map()),
            loadPreviousCourse(code, summary.semester),
        ]);
        const detail: Detail = payload.courses[code];
        if (!detail) throw new Error('Course is missing from its department');
        const changes: Change[] = payload.changes.filter(change => change.course === code);
        const state = getSlotState(summary, clock);
        document.getElementById('course-title').textContent = course.title;
        document.getElementById('course-tag').replaceChildren(
            renderStatusTag(course.left, course.capacity, Object.keys(detail.s).length === 0),
        );
        if (breadcrumb[1]) {
            breadcrumb[1].textContent = course.department;
            breadcrumb[1].href = `${coursesUrl}?d=${encodeURIComponent(course.department)}`;
        }
        document.getElementById('course-watch').append(renderPageWatchToggle(watchForTerm(summary), code));
        const events = courseEvents(code, summary, state, detail, payload.changeTimestamps);
        const year = readYear(undefined);
        function pickYear(selected: string) {
            saveYear(selected, undefined);
            your.showSlot(selected);
            heatmap?.selectForYear(selected);
        }
        const your = yourSlot(state, year, pickYear);
        const band = renderCourseKPIs(summary, course, detail, state, changes, your.block);
        const yearPicker = element('div', '', 'heat-year');
        yearPicker.append(element('small', 'Pick your year', 'mute'), yearButtons(pickYear));
        const heatmap = renderHeatmap(state, heatmapData(code, summary, state, detail,
            payload.timestamps, changes, events, previous), year, yearPicker);
        const chronological = changes.map(change => ({ ...change, t: events.eventIndex.get(change.t) }))
            .sort((a, b) => a.t - b.t);
        renderSections(sections, code, summary, state, detail, payload.timestamps, payload.changeTimestamps, changes, events);
        band.id = kpis.id;
        kpis.replaceWith(band);
        const history = renderAllChanges(sections, chronological, events.eventContext);
        const professors = previous?.term && renderProfessors(summary, detail, previous.term);
        if (professors) {
            const row = element('div', '', 'course-section-pair');
            sections.before(row);
            row.append(sections, professors);
        }
        if (heatmap) history.after(heatmap.block);
        const desktop = matchMedia('(width >= 600px)');
        const showGraph = () => renderCourseGraph(graph, code, summary, course, state, detail,
            payload.timestamps, chronological, events.eventContext, previous?.term);
        if (desktop.matches) showGraph();
        else desktop.addEventListener('change', () => void showGraph(), { once: true });
    } catch {
        slotStrip.hidden = true;
        for (const node of [kpis, sections, graph]) node.hidden = true;
        error.append(renderLoadError(term.textContent.trim()));
        error.hidden = false;
    }
}

void renderCourse();
