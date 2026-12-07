import '../components/header';
import '../ui/pages/course.css';
import { renderChips } from '../components/chips';
import { renderKPIs } from '../components/kpi';
import { renderSeatBar, renderSeatStrip } from '../components/seatStrip';
import { renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { renderSparkline } from '../components/sparkline';
import { enableTableSort, wrapTable } from '../components/table';
import { renderStatusTag } from '../components/tags';
import { renderWatchToggle } from '../components/watchToggle';
import { buildSectionActivityTimeline } from '../historicalComparison.mjs';
import { loadDepartmentPayload, loadSemesterManifest } from '../manifestData.mjs';
import { allChangesEntry, sectionChips } from '../model/eventText.mjs';
import { formatDelta, formatNumber, formatTime } from '../model/format.mjs';
import { limitingTypeLabel } from '../model/sectionTypes.mjs';
import {
    fullByLabel, getDayWindow, getSlotState, getYourSlot, readYear, saveYear,
    slotGainHeader, slotGroupLabel, toInstant, YEARS,
} from '../model/slots.mjs';
import { createWatchStore } from '../model/watchStore.mjs';
import { getManifestUrl } from '../urlSlugs.mjs';

type Summary = Awaited<ReturnType<typeof loadSemesterManifest>>['summary'];
type Course = Summary['courses'][string];
type SlotState = ReturnType<typeof getSlotState>;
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

function yourSlot(state: SlotState) {
    const block = element('span', '', 'course-your-slot');
    const showSlot = (year: string) => {
        const your = getYourSlot(state, year);
        block.replaceChildren(
            element('span', your ? `${slotGroupLabel(your.slot)} ${formatTime(your.slot.time)}` : '—', 'display'),
            element('small', your?.text ?? 'No matching slot', 'mute'),
        );
    };
    const year = readYear(undefined);
    if (year) {
        showSlot(year);
    } else {
        const group = segment('Pick your year');
        for (const option of YEARS) {
            const button = segmentButton(option);
            button.addEventListener('click', () => {
                saveYear(option, undefined);
                showSlot(option);
                block.tabIndex = -1;
                block.focus();
            });
            group.append(button);
        }
        block.append(element('small', 'Pick your year', 'mute'), group);
    }
    return block;
}

function renderCourseKPIs(summary: Summary, course: Course, detail: Detail, state: SlotState, changes: Change[]) {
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
            { label: 'Your slot', value: yourSlot(state) },
        );
    }
    return renderKPIs(items, '2');
}

function renderSections(
    root: HTMLElement, code: string, summary: Summary, state: SlotState, detail: Detail,
    timestamps: string[], changeTimestamps: string[], changes: Change[],
) {
    const heading = root.querySelector('h2');
    const ended = state.termState === 'ended';
    if (ended) heading.replaceChildren('Sections at end', element('span', ' of term', 'course-heading-end'));
    else heading.textContent = 'Sections now';
    const day = getDayWindow(summary, state.now);
    const dayStart = toInstant(day.start);
    const dayEnd = toInstant(day.end);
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

    // Classified events may use additional timestamps beyond the history table.
    // Give eventText a chronological index shared by events and history points.
    const chronological = changeTimestamps.map((time, index) => ({ time: toInstant(time), index }))
        .sort((a, b) => a.time - b.time);
    const eventIndex = new Map(chronological.map(({ index }, position) => [index, position]));
    const eventContext = {
        termState: state.termState, now: state.now,
        timestamps: chronological.map(({ time }) => new Date(time).toISOString()),
        slots: state.slots.map((slot, index) => ({ ...slot, time: new Date(starts[index]).toISOString() })),
        sectionTypeNames: summary.sectionTypeNames,
        sectionHistory: {
            [code]: Object.fromEntries(Object.entries(detail.s).map(([section, { h }]) => [
                section, h.map(point => ({ timestampIdx: eventIndex.get(point.i), enrollment: point.e })),
            ])),
        },
    };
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
    const removals = new Map<string, Change>();
    for (const change of changes.toSorted((a, b) => toInstant(changeTimestamps[a.t]) - toInstant(changeTimestamps[b.t]))) {
        if (change.kind === 'removed') removals.set(change.section, change);
        else if (change.related) removals.set(change.related, change);
    }
    for (const event of detail.ev) {
        if (event.et === 'section_removed' && !removals.has(event.sc) && event.timestampIdx !== undefined) {
            removals.set(event.sc, { course: code, section: event.sc, kind: 'removed', t: event.timestampIdx });
        }
    }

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
        if (chips.length) cell.append(renderChips(chips, { moreHref: `#changes-${encodeURIComponent(code)}` }));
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

    for (const [code, removal] of [...removals].sort(([a], [b]) => collator.compare(a, b))) {
        if (Object.hasOwn(detail.s, code)) continue;
        const row = removed.insertRow();
        row.className = 'course-removed';
        addSectionCode(row, code, true);
        const professor = row.insertCell();
        professor.className = 'course-professor';
        const name = detail.ev.findLast(event => event.sc === code && event.et === 'instructor_changed')?.nv;
        professor.append(element('span', name || '—', 'course-professor-name'));
        const note = row.insertCell();
        note.className = 'course-removal-note';
        note.colSpan = 2;
        const change = { ...removal, kind: 'removed', section: code, t: eventIndex.get(removal.t) };
        const chips = sectionChips(
            [change, ...(bySection.get(code) ?? []).filter(event => event.kind !== 'removed')],
            eventContext,
        );
        if (chips[0]?.text.startsWith('Removed')) chips.shift();
        const lossText = removal.kind === 'removed' && removal.value ? formatDelta(-Math.abs(removal.value)) : '';
        const { time } = allChangesEntry(change, eventContext);
        const removalLabel = element('span', `Removed ${time}`, 'small fl');
        if (lossText) removalLabel.append(element('span', `, ${lossText}`, 'course-phone-label'));
        note.append(removalLabel);
        if (chips.length) note.append(renderChips(chips, { moreHref: `#changes-${encodeURIComponent(code)}` }));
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

async function renderCourse() {
    const body = document.body;
    const code = body.dataset.initialCourse;
    const terms = document.querySelector<HTMLFormElement>('.course-terms');
    const options = [...terms.querySelectorAll('button')];
    const requested = new URL(location.href).searchParams.get('term');
    const term = options.find(button => button.value === requested) ?? options[0];
    const isLatest = term === options[0] && terms.dataset.latest === 'true';
    const manifestUrl = term === options[0] ? getManifestUrl(document) : `/data/${term.value}/manifest.json`;
    const slotStrip = document.getElementById('course-slot-strip');
    const kpis = document.getElementById('course-kpis');
    const sections = document.getElementById('course-sections');
    const graph = document.getElementById('course-graph');
    const unavailable = document.getElementById('course-unavailable');
    const error = document.getElementById('course-error');
    const coursesUrl = `/semesters/${term.value}/courses/`;
    const breadcrumb = document.querySelectorAll<HTMLAnchorElement>('.course-breadcrumb a');
    breadcrumb[0].href = coursesUrl;
    const archivedCourse = term === options[0] && !unavailable.hidden;
    unavailable.hidden = !archivedCourse;
    for (const node of [kpis, sections, graph]) node.hidden = archivedCourse;
    for (const button of options) button.setAttribute('aria-pressed', String(button === term));

    try {
        const { summary, manifest, manifestUrl: resolved } = await loadSemesterManifest(manifestUrl);
        const clock = { isLatest, now: Date.now() };
        const strip = renderSlotStrip(summary, clock);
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

        const payload = await loadDepartmentPayload(course.department, manifest, resolved, new Map());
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
        document.getElementById('course-watch').append(renderWatchToggle(createWatchStore(summary, undefined), code));
        const band = renderCourseKPIs(summary, course, detail, state, changes);
        renderSections(sections, code, summary, state, detail, payload.timestamps, payload.changeTimestamps, changes);
        band.id = kpis.id;
        kpis.replaceWith(band);
    } catch {
        slotStrip.hidden = true;
        for (const node of [kpis, sections, graph]) node.hidden = true;
        error.append(renderLoadError(term.textContent.trim()));
        error.hidden = false;
    }
}

void renderCourse();
