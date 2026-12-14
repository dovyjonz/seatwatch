import { publishedTerms, showDataFailure } from '../components/header';
import '../ui/pages/course.css';
import { renderChangeFilter } from '../components/changeFilter';
import { filterChanges } from '../model/changeFilter.mjs';
import { renderChips } from '../components/chips';
import { renderHeatmap, type HeatmapTerm } from '../components/heatmap';
import { renderKPIs } from '../components/kpi';
import { renderPageWatchToggle, startWatchPage } from '../components/miniapp';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { renderRegisterPanel, verdictTag } from '../components/registerPanel';
import { createPriorityLookup, registrationFor } from '../model/priority.mjs';
import { readOverrides, saveOverride, type Profile } from '../model/profile.mjs';
import { renderSeatBar, renderSeatStrip } from '../components/seatStrip';
import { highlightProfileSlots, renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { renderSparkline } from '../components/sparkline';
import { fillGraphLegend, renderStepGraph } from '../components/stepGraph';
import { enhanceTable, keepSort, tableName } from '../components/table';
import { renderStatusTag, renderTag } from '../components/tags';
import { courseTagLabels, profileHandbook } from '../model/handbookTags.mjs';
import { buildSectionActivityTimeline } from '../historicalComparison.mjs';
import { loadDepartmentPayload, loadForecast, loadHandbookTags, loadSemesterManifest } from '../manifestData.mjs';
import { buildCourseSeries } from '../model/courseSeries.mjs';
import { allChangesEntry, eventTime, graphMarkers, sectionChips } from '../model/eventText.mjs';
import { graphSchedule } from '../model/graphScale.mjs';
import { formatDelta, formatNumber } from '../model/format.mjs';
import { buildHeatmapTerm, buildProfessorRows, heatmapColumns, removedSections } from '../model/heatmap.mjs';
import { courseForecast, forecastSlot, sectionForecast } from '../model/registrationForecast.mjs';
import { compareSections, limitingTypeLabel, shortSectionType } from '../model/sectionTypes.mjs';
import {
    fullByLabel, getSlots, getSlotState, openSlotAt,
    slotGainHeader, slotGroupLabel, slotLabel, toInstant,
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

function renderCourseKPIs(
    summary: Summary, course: Course, detail: Detail, state: SlotState, changes: Change[],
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
                caption: `${count(['removed'])} removed, ${count(['profAssigned', 'profReplaced'])} new professor`,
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

function renderSectionForecast(cell: HTMLTableCellElement, prediction: ReturnType<typeof sectionForecast>) {
    cell.replaceChildren();
    if (!prediction) return;
    if (prediction.outcome) cell.append(verdictTag(prediction.outcome));
    if (prediction.outcome !== 'permission only') {
        cell.append(element('span', prediction.fullBy ? `Usually fills by ${prediction.fullBy}` : 'Usually has seats', 'caption mute'));
    }
}

function renderSections(
    root: HTMLElement, code: string, summary: Summary, state: SlotState, detail: Detail,
    timestamps: string[], changeTimestamps: string[], changes: Change[], visible: Change[], events: ReturnType<typeof courseEvents>,
    predict?: (code: string, section: Section) => ReturnType<typeof sectionForecast>,
) {
    const heading = root.querySelector('h2');
    const ended = state.termState === 'ended';
    if (ended) heading.replaceChildren('Sections at end', element('span', ' of term', 'course-heading-end'));
    else heading.textContent = 'Sections now';
    const times = timestamps.map(toInstant);
    const starts = state.slots.map(slot => toInstant(slot.time));
    const asOf = toInstant(summary.asOf);
    const open = state.buildOpenSlotIndex ?? -1;
    const snapshotAt = (time: number) => times.findLastIndex(observed => observed <= time);
    const ends = [...starts.slice(1), summary.termEnd ? toInstant(summary.termEnd) : asOf];
    const slotEndIndices = ends.slice(0, open + 1).map(snapshotAt);
    const milestoneStarts = state.milestones.map(milestone => toInstant(milestone.time));
    const sampleIndices = milestoneStarts.filter(start => start <= asOf).map((_, index) => (
        snapshotAt(Math.min(milestoneStarts[index + 1] ?? toInstant(summary.termEnd ?? summary.asOf), asOf))
    ));
    const slotStartIndex = snapshotAt(starts[open]);
    const gainHeader = slotGainHeader(state);
    const { eventIndex, eventContext } = events;
    const bySection = new Map<string, Change[]>();
    for (const change of visible) {
        const group = bySection.get(change.section) ?? [];
        group.push({ ...change, t: eventIndex.get(change.t) });
        bySection.set(change.section, group);
    }
    const table = element('table', '', 't--reflow course-table');
    // Preserve table semantics when the narrow layout changes the display types.
    table.setAttribute('role', 'table');
    const caption = table.createCaption();
    caption.className = 'visually-hidden';
    caption.textContent = heading.textContent;
    const header = table.createTHead().insertRow();
    const addHeader = (label: string, className = '', type = 'text', sortLabel = label) => {
        const cell = element('th', label, className);
        cell.scope = 'col';
        cell.dataset.sortLabel = sortLabel;
        cell.dataset.type = type;
        header.append(cell);
        return cell;
    };
    const sectionHeader = addHeader('Sec', '', 'number', 'Section');
    sectionHeader.setAttribute('aria-sort', 'ascending');
    addHeader('Professor');
    addHeader('Taken', 'r', 'number');
    addHeader('Taken by slot', 'table-wide', 'number');
    addHeader('Left', 'r', 'number', 'Seats left').dataset.sortDirection = 'descending';
    if (gainHeader) addHeader(gainHeader.label, 'r table-wide', 'number');
    addHeader('Status', 'r');
    if (predict) {
        const column = element('th', 'At your slot', 'r course-forecast-column');
        column.scope = 'col';
        header.append(column);
    }

    const live = table.createTBody();
    const removed = table.createTBody();
    for (const body of [live, removed]) body.setAttribute('role', 'rowgroup');
    const ordered = Object.entries(detail.s).sort(([codeA, a], [codeB, b]) => (
        compareSections(codeA, codeB, a.t, b.t)
    ));
    const removals = removedSections(detail, timestamps, changes, changeTimestamps);

    function addSectionCode(row: HTMLTableRowElement, code: string, order: number, gone = false) {
        const cell = element('th', gone ? '' : code, 'course-section-code');
        cell.scope = 'row';
        cell.setAttribute('role', 'rowheader');
        cell.dataset.value = String(order);
        if (gone) cell.append(element('s', code));
        row.append(cell);
    }
    function addChips(cell: HTMLElement, code: string, changes: Change[]) {
        const chips = sectionChips(changes, eventContext);
        appendChips(cell, code, chips);
    }

    for (const [order, [code, section]] of ordered.entries()) {
        const row = live.insertRow();
        addSectionCode(row, code, order);
        const professor = row.insertCell();
        professor.className = 'course-professor table-professor';
        professor.dataset.value = section.in;
        professor.append(tableName(section.in));
        addChips(professor, code, bySection.get(code) ?? []);
        const taken = row.insertCell();
        taken.className = 'r course-taken';
        taken.dataset.value = section.cc ? String(section.ce / section.cc) : '';
        taken.append(renderSeatBar(section.ce, section.cc),
            element('span', `${formatNumber(section.ce)}/${formatNumber(section.cc)}`, 'small mute'));

        const activity = buildSectionActivityTimeline(code, section, detail.ev, timestamps, detail);
        const pointAt = (index: number) => (
            activity.isActiveAt(index) ? section.h.findLast(point => point.i <= index) : undefined
        );
        const spark = row.insertCell();
        spark.className = 'course-spark';
        const values = sampleIndices.map(index => 100 * (pointAt(index)?.f ?? 0));
        spark.dataset.value = String(values.at(-1) ?? '');
        renderSparkline(spark, { values });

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
                cell.dataset.value = full < 0 ? '' : String(full);
                cell.classList.add(label.className);
                cell.textContent = label.text;
            } else {
                const start = pointAt(slotStartIndex);
                if (start || detail.ev.some(event => event.sc === code && event.et === 'section_added'
                    && times[event.timestampIdx] > starts[open])) {
                    const gain = section.ce - (start?.e ?? 0);
                    cell.dataset.value = String(gain);
                    cell.classList.add(gain < 0 ? 'fl' : 'up');
                    cell.textContent = formatDelta(gain);
                }
            }
        }
        const status = row.insertCell();
        status.className = 'r course-row-status';
        status.append(renderStatusTag(left, section.cc));
        if (predict) {
            const cell = row.insertCell();
            cell.className = 'r course-forecast-cell';
            cell.dataset.section = code;
            renderSectionForecast(cell, predict(code, section));
        }
    }

    const orderedRemovals = [...removals].sort(([a], [b]) => compareSections(a, b));
    for (const [order, [sectionCode, removal]] of orderedRemovals.entries()) {
        const row = removed.insertRow();
        row.className = 'course-removed';
        addSectionCode(row, sectionCode, order, true);
        const professor = row.insertCell();
        professor.className = 'course-professor table-professor';
        const name = detail.ev.findLast(event => event.sc === sectionCode && event.et === 'instructor_changed')?.nv;
        professor.append(tableName(name ?? ''));
        professor.dataset.value = name ?? '';
        const note = row.insertCell();
        note.className = 'course-removal-note';
        note.dataset.value = '';
        const t = eventContext.timestamps.indexOf(new Date(removal.time).toISOString());
        const change = { course: code, kind: 'removed', section: sectionCode, t, value: removal.loss };
        const chips = sectionChips(
            [change, ...(bySection.get(sectionCode) ?? []).filter(event => event.kind !== 'removed')],
            eventContext,
        );
        if (chips[0]?.text.startsWith('Removed')) chips.shift();
        const lossText = removal.loss === null ? '' : formatDelta(removal.loss);
        const time = eventTime(change, eventContext);
        const removalLabel = element('span', `Removed ${time}`, 'small fl');
        if (lossText) removalLabel.append(element('span', `, ${lossText}`, 'course-phone-label'));
        note.append(removalLabel);
        appendChips(note, sectionCode, chips);
        row.insertCell().className = 'course-spark';
        const loss = row.insertCell();
        loss.className = 'r big fl course-left';
        loss.textContent = lossText;
        loss.dataset.value = String(removal.loss ?? '');
        if (gainHeader) row.insertCell().className = 'course-gain';
        const status = row.insertCell();
        status.className = 'r course-row-status';
        status.append(renderStatusTag(0, 0, true));
        if (predict) row.insertCell().className = 'course-forecast-cell';
    }

    for (const row of [...live.rows, ...removed.rows]) {
        row.setAttribute('role', 'row');
        for (const cell of row.querySelectorAll('td')) cell.setAttribute('role', 'cell');
    }
    const drawn = root.querySelector<HTMLTableElement>('.course-table');
    if (drawn) keepSort(drawn, table);
    root.querySelector('.skeleton, .table-wrap').replaceWith(enhanceTable(table));
}

function renderAllChanges(sections: HTMLElement, context: ReturnType<typeof courseEvents>['eventContext']) {
    const details = element('details', '', 'course-changes');
    details.id = 'changes';
    const heading = element('summary', 'All changes');
    const targets = new Map<string, HTMLLIElement>();

    function update(changes: Change[]) {
        targets.clear();
        const nodes: HTMLElement[] = [];
        const ordered = changes.toSorted((a, b) => b.t - a.t);
        const groups = new Map<number, { label: string; entries: Change[] }>();
        for (const change of ordered) {
            const time = toInstant(context.timestamps[change.t]);
            const slotIndex = openSlotAt(context.slots, time) ?? -1;
            const slot = context.slots[slotIndex];
            const label = slot ? `${slot.round} ${slot.group}` : 'Before P1';
            const group = groups.get(slotIndex) ?? { label, entries: [] };
            group.entries.push(change);
            groups.set(slotIndex, group);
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
                const was = entry.strike ? entry.text.indexOf(`, was ${entry.strike}`) : -1;
                if (was < 0) description.textContent = entry.text;
                else {
                    const end = was + ', was '.length;
                    description.append(entry.text.slice(0, end), element('s', entry.strike),
                        entry.text.slice(end + entry.strike.length));
                }
                const time = element('time', entry.time, 'mute');
                time.dateTime = context.timestamps[change.t];
                row.append(element('span', entry.section, 'code'), description, time);
                list.append(row);
            }
            if (list.childElementCount) nodes.push(element('p', label, 'lab'), list);
        }
        if (!nodes.length) nodes.push(element('p', 'No section changes to show.', 'mute'));
        details.replaceChildren(heading, ...nodes);
    }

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
    return { details, update, revealFragment };
}

async function loadPreviousCourse(code: string, semester: string) {
    const [season, year] = semester.split(' ');
    const previous = publishedTerms().map(({ label }) => label)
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
    timestamps: string[], changes: Change[], visible: Change[], context: ReturnType<typeof courseEvents>['eventContext'],
    previous: Awaited<ReturnType<typeof loadPreviousCourse>>['term'],
) {
    const schedule = graphSchedule(summary);
    if (!state.slots.length) {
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
    const markersFor = (changes: Change[]) => before ? [] : graphMarkers(changes, context).flatMap(({ t, label, colour, count }) => {
        const marker = { t, label, colour: markerColours[colour] };
        // The graph counts individual markers when nearby observations merge.
        const size = count > 1 && label === `${formatNumber(count)} changes` ? count : 1;
        return Array.from({ length: size }, () => marker);
    });
    let markers = markersFor(visible);
    let selectedType = current.defaultType;
    const removal = current.types.length ? undefined : changes.findLast(change => change.kind === 'removed');
    const now = Math.min(toInstant(summary.asOf), state.now,
        removal ? toInstant(context.timestamps[removal.t]) : Infinity);

    const title = element('h2', 'Seats taken by slot');
    title.id = 'course-graph-title';
    const heading = element('div', '', 'h2');
    const legend = element('span', '', 'lab graph-legend');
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

    function draw() {
        const { taken, capacity } = current.byType.get(selectedType) ?? { taken: [], capacity: [] };
        const previousType = prior?.byType.get(selectedType);
        const comparison = prior?.milestones.length && previousType?.taken.length
            && previousType.capacity.some(([, value]) => value > 0)
            && capacity.some(([time, value]) => time <= now && value !== null)
            ? { milestones: prior.milestones, termEnd: prior.termEnd, ...previousType }
            : undefined;
        const prevName = comparison ? prior.name : undefined;
        fillGraphLegend(legend, { taken: !before, prevName });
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
            selectedType = current.types[index];
            draw();
        });
    }
    draw();
    return (visible: Change[]) => {
        markers = markersFor(visible);
        draw();
    };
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
    heading.append(title);
    const table = element('table');
    const caption = table.createCaption();
    caption.className = 'caption';
    caption.append(element('span', 'Professors', 'visually-hidden'));
    if (rows.some(({ fullBy }) => 'title' in fullBy)) {
        caption.append(element('span', ', ', 'visually-hidden'), `— didn't teach it in ${prior.summary.semester}`);
    }
    const header = table.createTHead().insertRow();
    for (const [index, label] of ['Name', 'Sections', 'Left', `Full by in ${prior.summary.semester}`].entries()) {
        const cell = element('th', label, index >= 2 ? 'r' : '');
        cell.scope = 'col';
        cell.dataset.type = index ? 'number' : 'text';
        header.append(cell);
    }
    const body = table.createTBody();
    const coursesUrl = `/semesters/${semesterToSlug(summary.semester)}/courses/`;
    for (const { name, sections, left, fullBy, fullByIndex } of rows) {
        const row = body.insertRow();
        const professor = element('th', '', 'course-professor-heading');
        professor.scope = 'row';
        const link = element('a', name);
        link.href = `${coursesUrl}?q=${encodeURIComponent(name)}`;
        professor.append(tableName(name, link));
        row.append(professor);
        const sectionCell = row.insertCell();
        sectionCell.dataset.value = String(sections.length);
        sectionCell.append(renderSeatStrip(sections, summary));
        const fullByCell = element('td', fullBy.text, `r cn ${fullBy.className}`);
        if ('title' in fullBy) fullByCell.title = fullBy.title;
        row.append(element('td', formatNumber(left), 'r big'), fullByCell);
        row.cells[2].dataset.value = String(left);
        row.cells[3].dataset.value = String(fullByIndex ?? '');
    }
    block.append(heading, table);
    enhanceTable(table);
    return block;
}

function heatmapData(
    code: string, summary: Summary, state: SlotState, detail: Detail, timestamps: string[], changes: Change[],
    events: ReturnType<typeof courseEvents>, prior: Awaited<ReturnType<typeof loadPreviousCourse>>, kinds: string[],
): HeatmapTerm[] {
    const model = (
        detail: Detail, timestamps: string[], summary: Summary, changes: Change[], events: ReturnType<typeof courseEvents>,
    ) => {
        const indexed = changes.map(change => ({ ...change, t: events.eventIndex.get(change.t) }));
        return buildHeatmapTerm({
            detail, timestamps, asOf: summary.asOf, context: events.eventContext,
            milestones: summary.milestones, changes: indexed, marked: filterChanges(indexed, kinds),
        });
    };
    const current = {
        name: summary.semester, slots: heatmapColumns(summary.milestones),
        data: model(detail, timestamps, summary, changes, events),
    };
    if (!prior) return [current];
    const term = prior.term;
    if (!term) return [{ name: prior.name, slots: [], data: null }, current];
    const earlier = getSlotState(term.summary, { isLatest: false, now: state.now });
    const context = courseEvents(code, term.summary, earlier, term.detail, term.payload.changeTimestamps);
    const previous = model(term.detail, term.payload.timestamps, term.summary,
        term.payload.changes.filter(change => change.course === code), context);
    return [{ name: prior.name, slots: heatmapColumns(term.summary.milestones), data: previous }, current];
}

async function renderCourse() {
    const { watchForTerm, loadProfile, profileApi } = startWatchPage(true);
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
    const countsAs = document.getElementById('course-handbook-tags');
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
        const state = getSlotState(summary, clock);
        const [{ priorities, programs, entryYears }, initialProfile, tags] = await Promise.all([
            loadRegistrationData({ summary, manifest, manifestUrl: resolved, stale }), loadProfile(),
            archivedCourse ? null : loadHandbookTags(manifest, resolved).catch(() => null),
        ]);
        const lookup = priorities ? createPriorityLookup(priorities.courses, priorities.aliases) : null;
        const overrides = readOverrides(term.value);
        let profile = initialProfile;
        let override = Object.hasOwn(overrides, code) ? overrides[code] : null;
        let heatmap: ReturnType<typeof renderHeatmap>;
        let drawRegistration: (focus?: "override" | "reset") => void;
        function drawHandbookTags() {
            const labels = courseTagLabels(profileHandbook(tags, profile), code);
            countsAs.hidden = !labels.length;
            countsAs.replaceChildren(
                element('span', 'Counts as:', 'lab'),
                ...labels.map(label => renderTag(label)),
            );
        }
        const control = createProfileControl(programs ?? {}, profile, (next: Profile | null) => {
            profile = next;
            drawHandbookTags();
            highlightProfileSlots(strip, summary, profile, lookup ? registrationSlot() : undefined);
            drawRegistration?.();
            heatmap?.selectSlot(registrationSlot());
        }, profileApi, undefined, entryYears);
        const strip = renderSlotStrip(summary, { ...clock, manifestStale: stale });
        const panel = document.getElementById('course-register');
        const registration = () => lookup ? registrationFor(lookup, code, profile, state.slots, override) : null;
        const registrationSlot = () => {
            const slot = registration()?.slot;
            return slot ? slotLabel(slot) : null;
        };
        strip.id = slotStrip.id;
        slotStrip.replaceWith(strip);
        highlightProfileSlots(strip, summary, profile, lookup ? registrationSlot() : undefined);

        const course = summary.courses[code];
        if (archivedCourse || !course) {
            unavailable.querySelector('span').textContent = `${code} isn't offered in ${summary.semester}.`;
            unavailable.querySelector('a').href = coursesUrl;
            unavailable.hidden = false;
            for (const node of [kpis, sections, graph]) node.hidden = true;
            return;
        }
        drawHandbookTags();

        const [payload, previous, forecast] = await Promise.all([
            loadDepartmentPayload(course.department, manifest, resolved, new Map()),
            loadPreviousCourse(code, summary.semester),
            state.termState === 'ended' ? null : loadForecast(manifest, resolved).catch(() => null),
        ]);
        const detail: Detail = payload.courses[code];
        if (!detail) throw new Error('Course is missing from its department');
        const changes: Change[] = payload.changes.filter(change => change.course === code);
        const forecastCourse = forecast?.courses[code];
        const liveCourse = forecastCourse && {
            limitingType: course.limitingType,
            sections: Object.entries(detail.s).map(([name, section]) => [name, section.t, section.ce, section.cc]),
        };
        let forecastTime = Date.now();
        let readerSlot = forecastSlot(registration(), forecastTime);
        const predict = forecastCourse ? (name: string, section: Section) => (
            sectionForecast(forecast, forecastCourse, readerSlot, { code: name, enrolled: section.ce, capacity: section.cc })
        ) : undefined;
        if (lookup && state.termState !== 'ended') {
            drawRegistration = focus => {
                const result = registration();
                forecastTime = Date.now();
                readerSlot = forecastSlot(result, forecastTime);
                const prediction = forecastCourse
                    ? courseForecast(forecast, forecastCourse, readerSlot, summary, liveCourse)
                    : null;
                const showSource = Boolean(prediction || predict
                    && Object.entries(detail.s).some(([name, section]) => predict(name, section)?.outcome));
                renderRegisterPanel(
                    panel, result, priorities.fetchedAt, forecastTime,
                    {
                        ...course, gone: Object.keys(detail.s).length === 0,
                        activeSlotTime: state.slots[state.browserOpenSlotIndex ?? -1]?.time,
                    }, control.trigger, next => {
                        override = next;
                        saveOverride(term.value, code, next);
                        highlightProfileSlots(strip, summary, profile, registrationSlot());
                        heatmap?.selectSlot(registrationSlot());
                        drawRegistration(next ? 'reset' : 'override');
                    }, focus, forecastCourse ? { data: forecast, course: forecastCourse, prediction, showSource } : undefined,
                );
                if (predict) {
                    for (const cell of sections.querySelectorAll<HTMLTableCellElement>('.course-forecast-cell[data-section]')) {
                        const name = cell.dataset.section;
                        renderSectionForecast(cell, predict(name, detail.s[name]));
                    }
                }
            };
            drawRegistration();
        }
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
        const band = renderCourseKPIs(summary, course, detail, state, changes);
        const chronological = changes.map(change => ({ ...change, t: events.eventIndex.get(change.t) }))
            .sort((a, b) => a.t - b.t);
        band.id = kpis.id;
        kpis.replaceWith(band);
        const professors = previous?.term && renderProfessors(summary, detail, previous.term);
        if (professors) {
            const row = element('div', '', 'course-section-pair');
            sections.before(row);
            row.append(sections, professors);
        }
        const history = renderAllChanges(sections, events.eventContext);
        const filter = renderChangeFilter(changes, update);
        const terms = () => heatmapData(
            code, summary, state, detail, payload.timestamps, changes, events, previous, filter.kinds,
        );
        const drawSections = () => renderSections(sections, code, summary, state, detail, payload.timestamps,
            payload.changeTimestamps, changes, filterChanges(changes, filter.kinds), events, predict);
        let updateGraph: ReturnType<typeof renderCourseGraph>;
        function update() {
            const visible = filterChanges(chronological, filter.kinds);
            drawSections();
            history.update(visible);
            heatmap?.update(terms());
            updateGraph?.(visible);
        }
        drawSections();
        history.update(filterChanges(chronological, filter.kinds));
        (sections.closest('.course-section-pair') ?? sections).after(filter.group, history.details);
        heatmap = renderHeatmap(state, terms(), registrationSlot());
        if (heatmap) history.details.after(heatmap.block);
        history.revealFragment();

        const desktop = matchMedia('(width >= 600px)');
        const showGraph = () => {
            updateGraph = renderCourseGraph(graph, code, summary, course, state, detail, payload.timestamps,
                chronological, filterChanges(chronological, filter.kinds), events.eventContext, previous?.term);
        };
        if (desktop.matches) showGraph();
        else desktop.addEventListener('change', showGraph, { once: true });
    } catch {
        document.getElementById('slot-shell').hidden = true;
        showDataFailure();
        for (const node of [kpis, sections, graph]) node.hidden = true;
        error.append(renderLoadError(term.textContent.trim()));
        error.hidden = false;
    }
}

void renderCourse();
