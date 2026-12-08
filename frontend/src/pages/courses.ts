import '../components/header';
import '../ui/pages/courses.css';
import { renderKPIs } from '../components/kpi';
import { renderPageWatchToggle, startWatchPage } from '../components/miniapp';
import { renderSeatBar, renderSeatStrip } from '../components/seatStrip';
import { renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { renderSparkline } from '../components/sparkline';
import { wrapTable } from '../components/table';
import { renderStatusTag } from '../components/tags';
import { loadCourseIndex, loadSemesterManifest } from '../manifestData.mjs';
import {
    COURSE_LEVELS, COURSE_PAGE_SIZE, courseGain, filterCourses, pageCourses,
    parseCoursesState, serializeCoursesState, switchCoursesTerm,
} from '../model/coursesFilter.mjs';
import { compareSemesters, formatDelta, formatNumber, formatTime } from '../model/format.mjs';
import { limitingTypeLabel } from '../model/sectionTypes.mjs';
import { fullByLabel, getSlotState, slotGainHeader, slotGroupLabel, toInstant, yearInGroup } from '../model/slots.mjs';
import { courseToSlug, getManifestUrl } from '../urlSlugs.mjs';

type SlotState = ReturnType<typeof getSlotState>;
type Course = {
    code: string;
    department: string;
    title: string;
    instructors: string[];
    left: number;
    enrolled: number;
    capacity: number;
    limitingType: string | null;
    atSlotStart: number | null;
    fullBy: number;
    level: number;
    sections: [string, string, number, number][];
    spark: number[];
    capDeltas: number[];
};
type SeatTotals = { enrolled: number; capacity: number; sections: number; fullSections: number };
type Summary = Omit<Parameters<typeof renderSlotStrip>[0], 'slotRecap'> & {
    courses: Record<string, Omit<Course, 'level' | 'sections' | 'spark' | 'capDeltas'>>;
    departments: Record<string, SeatTotals>;
    totals: SeatTotals & { courses: number; coursesWithSeats: number };
    slotRecap: { slotIndex: number; takenFirst5m: number | null; filled: number }[];
    sectionTypeNames: Record<string, string>;
    dayWindow: { start: string | null; end: string | null };
};

const number = formatNumber;
const stamp = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function text<K extends keyof HTMLElementTagNameMap>(tag: K, value: string, className = '') {
    const element = document.createElement(tag);
    element.textContent = value;
    if (className) element.className = className;
    return element;
}

function button(label: string, className = 'btn') {
    const element = text('button', label, className);
    element.type = 'button';
    return element;
}

function renderCourseKPIs(summary: Summary, { slots, termState, buildOpenSlotIndex }: SlotState) {
    const totals = summary.totals;
    const ended = termState === 'ended';
    const slot = termState === 'live' ? slots[buildOpenSlotIndex ?? -1] : undefined;
    const group = slot ? slotGroupLabel(slot) : '';
    const fullDelta = slot?.fullSectionsAt == null ? '' : formatDelta(totals.fullSections - slot.fullSectionsAt);
    const items: Parameters<typeof renderKPIs>[0][number][] = [
        {
            label: 'Courses', value: totals.courses,
            caption: `${number(totals.coursesWithSeats)} with seats${ended ? ' at end' : ''}`,
        },
        {
            label: 'Sections full', value: `${number(totals.fullSections)}/${number(totals.sections)}`,
            caption: ended ? 'at end' : fullDelta && `${fullDelta} in ${group} slot`, tone: 'fl',
        },
        {
            label: 'Seats left', value: totals.capacity - totals.enrolled,
            caption: `of ${number(totals.capacity)}`,
        },
    ];
    if (slot) {
        const recap = summary.slotRecap.find(item => item.slotIndex === buildOpenSlotIndex);
        const taken = slot.totalsAt ? formatDelta(totals.enrolled - slot.totalsAt.enrolled) : '';
        items.push({
            label: `Taken in ${group} slot`, value: taken || '—', tone: 'up',
            caption: `${recap?.takenFirst5m == null ? '—' : number(recap.takenFirst5m)} in the first 5 min`,
        });
    } else if (ended) {
        const y1 = slots.findIndex(slot => slot.round === 'P1' && yearInGroup('Y1', slot.group));
        if (y1 >= 0) {
            items.push({
                label: 'Full before Y1 P1',
                value: Object.values(summary.courses).filter(course => course.fullBy >= 0 && course.fullBy <= y1).length,
                caption: 'courses closed to Y1 in P1', tone: 'fl',
            });
        }
    }
    return renderKPIs(items, '2');
}

function startCourses() {
    const watchForTerm = startWatchPage(true);
    const routeTerm = document.querySelector<HTMLElement>('.site-header').dataset.semester;
    const termPicker = document.getElementById('courses-terms');
    const terms = [...termPicker.querySelectorAll<HTMLButtonElement>('button')]
        .sort((a, b) => compareSemesters(a.textContent, b.textContent));
    termPicker.append(...terms);
    const latest = terms.at(-1);
    const comparison = latest?.dataset.term === routeTerm ? terms.at(-2)?.dataset.term : routeTerm;
    const state = parseCoursesState(location.search);
    if (!terms.some(term => term.dataset.term === state.term) || state.term === routeTerm) state.term = '';

    const slotStrip = document.querySelector<HTMLElement>('#courses-slots');
    const asOf = document.querySelector<HTMLElement>('#courses-as-of');
    const kpis = document.querySelector<HTMLElement>('#courses-kpis');
    const loading = document.querySelector<HTMLElement>('#courses-loading');
    const content = document.querySelector<HTMLElement>('#courses-body');
    const departmentNav = document.querySelector<HTMLElement>('#courses-departments');
    const form = document.querySelector<HTMLFormElement>('#courses-filters');
    const departmentSelect = document.querySelector<HTMLSelectElement>('#courses-department');
    const query = document.querySelector<HTMLInputElement>('#courses-query');
    const seats = document.querySelector<HTMLInputElement>('#courses-seats');
    const count = document.querySelector<HTMLHeadingElement>('#courses-count');
    const table = document.querySelector<HTMLTableElement>('#courses-table');
    const wrapper = wrapTable(table);
    const tbody = table.tBodies[0];
    const sparkHeading = document.querySelector<HTMLElement>('#courses-spark-label');
    const empty = document.querySelector<HTMLElement>('#courses-empty');
    const more = document.querySelector<HTMLButtonElement>('#courses-more');
    const status = document.querySelector<HTMLElement>('#status');
    status.setAttribute('role', 'status');

    let courses: Course[] = [];
    let summary: Summary;
    let slotState: SlotState;
    let watch: ReturnType<typeof watchForTerm>;
    let gainHeader: ReturnType<typeof slotGainHeader>;
    let sparkOptions: Omit<Parameters<typeof renderSparkline>[1], 'values'>;
    let selectedTerm = routeTerm;
    let shown = COURSE_PAGE_SIZE;
    let request: AbortController;
    let announcement: ReturnType<typeof setTimeout>;
    const visibleRows = new Map<string, { row: HTMLTableRowElement; abort: AbortController }>();

    function writeUrl() {
        const url = new URL(location.href);
        url.search = serializeCoursesState(state, url.search).toString();
        if (url.href !== location.href) history.replaceState(history.state, '', url);
    }

    function sortBy(header: HTMLTableCellElement) {
        state.sort = header.dataset.sort;
        const label = state.sort === 'gain' ? gainHeader.label : header.textContent.trim();
        renderResults(label);
    }

    const sortHeaders = [...table.querySelectorAll<HTMLTableCellElement>('th[data-sort]')];
    const sortButtons = sortHeaders.map(header => {
        const control = button(header.textContent, 'thb');
        control.setAttribute('commandfor', table.id);
        control.setAttribute('command', '--sort');
        control.setAttribute('aria-description', 'Sortable');
        const label = text('span', control.textContent);
        const arrow = text('span', '', 'sort-arrow');
        arrow.setAttribute('aria-hidden', 'true');
        control.replaceChildren(label, arrow);
        header.replaceChildren(control);
        if (!('commandForElement' in HTMLButtonElement.prototype)) {
            control.addEventListener('click', () => sortBy(header));
        }
        return control;
    });
    table.addEventListener('command', event => {
        const { command, source } = event as CommandEvent;
        if (command === '--sort' && source instanceof HTMLButtonElement && sortButtons.includes(source)) {
            sortBy(source.closest('th'));
        }
    });

    const levelButtons = COURSE_LEVELS.map(level => {
        const control = button(level === 0 ? 'Any' : level === 500 ? '500+' : String(level));
        control.addEventListener('click', () => updateFilters({ level }));
        document.querySelector('#courses-level').append(control);
        return control;
    });

    function addDepartment(d: string, totals: SeatTotals) {
        const label = d || 'All';
        const pick = button(label, 'courses-department');
        const percent = totals.capacity ? Math.round(100 * totals.enrolled / totals.capacity) : 0;
        pick.dataset.department = d;
        pick.replaceChildren(
            text('span', label, 'courses-code'),
            text('span', `${number(percent)}%`, 'small'),
            renderSeatBar(totals.enrolled, totals.capacity, 'nav'),
        );
        pick.addEventListener('click', () => updateFilters({ d }));
        departmentNav.append(pick);
        departmentSelect.add(new Option(label, d));
    }

    function courseRow(course: Course) {
        const abort = new AbortController();
        const row = document.createElement('tr');
        row.className = 'courses-row';
        row.setAttribute('role', 'row');
        row.dataset.course = course.code;

        const identity = text('th', '', 'courses-identity');
        identity.scope = 'row';
        identity.setAttribute('role', 'rowheader');
        const link = text('a', course.code, 'courses-code');
        link.href = `/courses/${selectedTerm}/${encodeURIComponent(courseToSlug(course.code))}/`;
        const title = text('span', course.title, 'courses-course-title mute');
        title.title = course.title;
        identity.append(link, title);

        function cell(className: string, ...children: (Node | string)[]) {
            const td = text('td', '', className);
            td.setAttribute('role', 'cell');
            td.append(...children);
            return td;
        }

        const sections = course.sections.map(([code, type, enrolled, capacity]) => ({ code, type, enrolled, capacity }));
        const spark = cell('courses-wide');
        renderSparkline(spark, { ...sparkOptions, values: course.spark });
        if (course.spark.length) {
            const graphic = spark.firstElementChild;
            graphic.removeAttribute('aria-hidden');
            graphic.setAttribute('role', 'img');
            graphic.setAttribute('aria-label', `Percent taken: ${course.spark.join('%, ')}%`);
        }

        const left = cell('r courses-left', text('span', number(course.left), 'big'));
        const limit = limitingTypeLabel(summary, course);
        if (limit) left.append(text('span', limit, 'lim'));
        if (course.capDeltas.length) {
            const net = course.capDeltas.reduce((total, delta) => total + delta, 0);
            left.append(text('span', `cap ${course.capDeltas.map(formatDelta).join(' ')}`,
                `lim courses-cap-delta ${net < 0 ? 'fl' : net > 0 ? 'up' : 'mute'}`));
        }

        const gain = cell('r courses-gain');
        if (slotState.termState === 'ended') {
            const { text: label, className } = fullByLabel(slotState.slots, course.fullBy);
            gain.append(text('span', label, className));
        } else {
            const delta = courseGain(course);
            if (delta !== null) gain.append(text('span', formatDelta(delta), delta < 0 ? 'fl' : 'up'));
        }
        gain.hidden = !gainHeader;

        const professors = cell('courses-wide courses-professors', course.instructors.join(', '));
        professors.title = professors.textContent;
        row.append(
            identity,
            cell('courses-sections', renderSeatStrip(sections, summary)),
            spark,
            professors,
            left,
            gain,
            cell('r courses-status', renderStatusTag(course.left, course.capacity)),
            cell('r courses-watch', renderPageWatchToggle(watch, course.code, abort.signal)),
        );
        const entry = { row, abort };
        visibleRows.set(course.code, entry);
        return entry;
    }

    function departmentRow(department: string) {
        const { enrolled, capacity, fullSections, sections } = summary.departments[department];
        const percent = capacity ? Math.round(100 * enrolled / capacity) : 0;
        const row = document.createElement('tr');
        row.className = 'courses-group';
        row.setAttribute('role', 'row');
        const cell = text('th', '');
        cell.scope = 'row';
        cell.setAttribute('role', 'rowheader');
        cell.colSpan = gainHeader ? 8 : 7;
        cell.append(
            text('span', department, 'courses-code'),
            text('span', `${number(percent)}% taken, ${number(fullSections)}/${number(sections)} sections full`, 'small mute'),
        );
        row.append(cell);
        return row;
    }

    function renderResults(sortLabel?: string) {
        clearTimeout(announcement);
        writeUrl();
        departmentSelect.value = state.d;
        for (const pick of departmentNav.querySelectorAll<HTMLButtonElement>('button')) {
            pick.setAttribute('aria-pressed', String(pick.dataset.department === state.d));
        }
        levelButtons.forEach((pick, index) => pick.setAttribute('aria-pressed', String(COURSE_LEVELS[index] === state.level)));
        const direction = state.sort === 'code' || (state.sort === 'gain' && slotState.termState === 'ended')
            ? 'ascending' : 'descending';
        for (const header of sortHeaders) {
            if (header.dataset.sort === state.sort) header.setAttribute('aria-sort', direction);
            else header.removeAttribute('aria-sort');
        }

        const filtered = filterCourses(courses, state, slotState.termState);
        const page = pageCourses(filtered, state, shown);
        const dept = state.d || 'All';
        count.textContent = `${number(filtered.length)} ${filtered.length === 1 ? 'course' : 'courses'}${state.d ? ` in ${dept}` : ''}`;
        const emptyMessage = `No courses match "${state.q}" in ${dept}.`;
        empty.querySelector('p').textContent = emptyMessage;
        empty.hidden = Boolean(filtered.length);
        wrapper.hidden = !filtered.length;
        more.hidden = !page.more;
        more.textContent = page.more ? `Show ${number(page.more)} more` : '';

        const codes = new Set(filtered.slice(0, shown).map(course => course.code));
        for (const [code, { row, abort }] of visibleRows) {
            if (codes.has(code)) continue;
            abort.abort();
            row.remove();
            visibleRows.delete(code);
        }
        for (const group of tbody.querySelectorAll('.courses-group')) group.remove();

        let next = tbody.firstElementChild;
        for (const group of page.groups) {
            const rows = group.rows.map(course => (visibleRows.get(course.code) ?? courseRow(course)).row);
            if (group.department) rows.unshift(departmentRow(group.department));
            for (const row of rows) {
                if (row === next) next = next.nextElementSibling;
                else if (row.parentNode === tbody && typeof tbody.moveBefore === 'function') tbody.moveBefore(row, next);
                else tbody.insertBefore(row, next);
            }
        }
        if (sortLabel) {
            status.textContent = `Sorted by ${sortLabel}, ${direction}, ${number(filtered.length)} rows`;
        } else {
            announcement = setTimeout(() => {
                status.textContent = filtered.length ? count.textContent : emptyMessage;
            }, 180);
        }
    }

    function updateFilters(filters: Partial<typeof state>) {
        Object.assign(state, filters);
        shown = COURSE_PAGE_SIZE;
        renderResults();
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        updateFilters({ q: query.value });
    });
    query.addEventListener('input', () => updateFilters({ q: query.value }));
    seats.addEventListener('change', () => updateFilters({ seats: seats.checked }));
    departmentSelect.addEventListener('change', () => updateFilters({ d: departmentSelect.value }));
    empty.querySelector('button').addEventListener('click', () => {
        query.value = '';
        seats.checked = false;
        query.focus();
        updateFilters({ q: '', d: '', level: 0, seats: false });
    });
    more.addEventListener('click', () => {
        const next = tbody.querySelectorAll<HTMLTableRowElement>('.courses-row').length;
        shown += COURSE_PAGE_SIZE;
        renderResults();
        tbody.querySelectorAll('.courses-row')[next]?.querySelector('a')?.focus();
    });

    async function load() {
        request?.abort();
        clearTimeout(announcement);
        request = new AbortController();
        const { signal } = request;
        selectedTerm = state.term || routeTerm;
        const isLatest = latest?.dataset.term === selectedTerm;
        for (const term of terms) {
            const slug = term.dataset.term;
            const active = slug === selectedTerm;
            term.hidden = !(active || slug === latest?.dataset.term || slug === comparison);
            term.setAttribute('aria-pressed', String(active));
        }
        writeUrl();
        const termName = terms.find(term => term.dataset.term === selectedTerm)?.textContent
            ?? document.body.dataset.semester;
        asOf.textContent = termName;
        for (const block of [slotStrip, kpis]) {
            block.replaceChildren();
            block.classList.add('skeleton');
            block.setAttribute('aria-hidden', 'true');
        }
        content.hidden = true;
        loading.hidden = false;
        loading.classList.add('skeleton');
        loading.replaceChildren(text('span', 'Loading courses', 'visually-hidden'));
        const pointerUrl = state.term ? `/data/${selectedTerm}/manifest.json` : getManifestUrl(document);

        try {
            const loaded = await loadSemesterManifest(pointerUrl, { signal });
            const index = await loadCourseIndex(loaded.manifest, loaded.manifestUrl, { signal });
            if (signal.aborted) return;

            for (const { abort } of visibleRows.values()) abort.abort();
            visibleRows.clear();
            tbody.replaceChildren();
            summary = loaded.summary as Summary;
            courses = Object.values(summary.courses).map(course => ({ ...course, ...index.courses[course.code] }));
            watch = watchForTerm(summary);
            slotState = getSlotState(summary, { isLatest });
            gainHeader = slotGainHeader(slotState);
            if (!gainHeader && state.sort === 'gain') state.sort = 'code';
            if (state.d && !Object.hasOwn(summary.departments, state.d)) state.d = '';

            const [gainColumn] = sortHeaders.slice(-1);
            gainColumn.hidden = !gainHeader;
            gainColumn.querySelector('button span').textContent = gainHeader?.sortLabel ?? '';
            gainColumn.setAttribute('aria-label', gainHeader?.label ?? '');
            // Slot scope and the action's start time are both visible in the live view.
            gainColumn.querySelector('.courses-slot-label')?.remove();
            if (gainHeader && gainHeader.label !== gainHeader.sortLabel) {
                gainColumn.querySelector('button').prepend(text('span', gainHeader.label, 'courses-slot-label'));
            }

            const { start, end } = summary.dayWindow;
            const bySlot = !isLatest || (summary.termEnd && toInstant(summary.asOf) >= toInstant(summary.termEnd));
            sparkOptions = {
                termState: bySlot ? 'ended' : 'live',
                dayWindow: start && end ? { start: toInstant(start), end: toInstant(end) } : undefined,
                slotStarts: slotState.slots.map(slot => toInstant(slot.time)),
            };
            sparkHeading.textContent = bySlot ? 'Taken by slot' : start && end
                ? `${formatTime(start)}–${formatTime(end)}` : 'Taken';

            const atEnd = slotState.termState === 'ended';
            asOf.textContent = `${summary.semester}${atEnd ? ', end of registration'
                : summary.asOf ? `, ${stamp.format(toInstant(summary.asOf)).replaceAll(',', '')}` : ''}`;
            document.title = `All courses: ${summary.semester} SeatWatch`;
            slotStrip.replaceChildren(renderSlotStrip(summary, {
                isLatest, now: slotState.now, manifestStale: loaded.stale,
            }));
            kpis.replaceChildren(renderCourseKPIs(summary, slotState));
            for (const block of [slotStrip, kpis]) {
                block.classList.remove('skeleton');
                block.removeAttribute('aria-hidden');
            }

            departmentNav.replaceChildren();
            departmentSelect.replaceChildren();
            addDepartment('', summary.totals);
            for (const code of Object.keys(summary.departments).sort()) addDepartment(code, summary.departments[code]);
            query.value = state.q;
            seats.checked = state.seats;
            shown = COURSE_PAGE_SIZE;
            renderResults();
            loading.hidden = true;
            content.hidden = false;
        } catch {
            if (signal.aborted) return;
            loading.classList.remove('skeleton');
            loading.replaceChildren(renderLoadError(termName));
        }
    }

    for (const term of terms) {
        term.addEventListener('click', () => {
            const slug = term.dataset.term === routeTerm ? '' : term.dataset.term;
            if (slug === state.term) return;
            Object.assign(state, switchCoursesTerm(state, slug));
            void load();
        });
    }
    void load();
}

startCourses();
