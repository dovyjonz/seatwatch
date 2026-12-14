import { showDataFailure } from '../components/header';
import '../ui/pages/courses.css';
import { textButton } from '../components/controls';
import { renderKPIs } from '../components/kpi';
import { renderPageWatchToggle, startWatchPage } from '../components/miniapp';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { forecastExplanation, slotCell, type Registration } from '../components/registerPanel';
import { createPriorityLookup, registrationFor } from '../model/priority.mjs';
import { profileHandbook, type ProgramTags } from '../model/handbookTags.mjs';
import { readOverrides } from '../model/profile.mjs';
import { renderSeatBar, renderSeatStrip } from '../components/seatStrip';
import { highlightProfileSlots, renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { renderSparkline } from '../components/sparkline';
import { enhanceTable, tableName } from '../components/table';
import { renderStatusTag } from '../components/tags';
import { loadCourseIndex, loadForecast, loadHandbookTags, loadSemesterManifest } from '../manifestData.mjs';
import {
    COURSE_LEVELS, COURSE_PAGE_SIZE, courseGain, courseSortDirection, filterCourses, pageCourses,
    parseCoursesState, serializeCoursesState, switchCoursesTerm,
} from '../model/coursesFilter.mjs';
import { compareSemesters, formatDelta, formatNumber } from '../model/format.mjs';
import { courseForecast, forecastSlot } from '../model/registrationForecast.mjs';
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
    registration?: Registration;
    verdict?: string;
};
type SeatTotals = { enrolled: number; capacity: number; sections: number; fullSections: number };
type Summary = Parameters<typeof renderSlotStrip>[0] & {
    courses: Record<string, Omit<Course, 'level' | 'sections' | 'spark' | 'capDeltas' | 'registration' | 'verdict'>>;
    departments: Record<string, SeatTotals>;
    totals: SeatTotals & { courses: number; coursesWithSeats: number };
    sectionTypeNames: Record<string, string>;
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
        const taken = slot.totalsAt ? formatDelta(totals.enrolled - slot.totalsAt.enrolled) : '';
        items.push({
            label: `Taken in ${group} slot`, value: taken || '—', tone: 'up',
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
    const { watchForTerm, loadProfile, profileApi } = startWatchPage(true);
    const routeTerm = document.querySelector<HTMLElement>('.top').dataset.semester;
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
    const query = document.querySelector<HTMLInputElement>('#global-search');
    const searchChip = textButton('', 'tbtn hit action filter-chip');
    searchChip.hidden = true;
    searchChip.addEventListener('click', () => {
        query.value = '';
        updateFilters({ q: '' });
        query.focus();
    });
    form.after(searchChip);
    const seats = document.querySelector<HTMLInputElement>('#courses-seats');
    const slotFilter = document.querySelector<HTMLSelectElement>('#courses-slot-filter');
    const slotField = slotFilter.closest<HTMLElement>('.field');
    const tagFilter = document.querySelector<HTMLSelectElement>('#courses-tag-filter');
    const tagField = tagFilter.closest<HTMLElement>('.field');
    const likely = document.querySelector<HTMLInputElement>('#courses-likely');
    const likelyField = likely.closest<HTMLElement>('.check');
    const count = document.querySelector<HTMLHeadingElement>('#courses-count');
    const table = document.querySelector<HTMLTableElement>('#courses-table');
    table.classList.add('t--reflow');
    const tbody = table.tBodies[0];
    const empty = document.querySelector<HTMLElement>('#courses-empty');
    const more = document.querySelector<HTMLButtonElement>('#courses-more');
    const status = document.querySelector<HTMLElement>('#status');
    status.setAttribute('role', 'status');

    let courses: Course[] = [];
    let summary: Summary;
    let slotState: SlotState;
    let watch: ReturnType<typeof watchForTerm>;
    let unsubscribeWatch: () => void;
    let hasPriorities = false;
    let handbook: ProgramTags | null = null;
    let gainHeader: ReturnType<typeof slotGainHeader>;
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

    const sortHeaders = [...table.tHead.rows[0].cells];
    const sortColumns = ['code', 'sections', 'trend', 'professors', 'left', 'slot', 'gain', 'status', 'watch'];
    for (const [index, header] of sortHeaders.entries()) {
        header.dataset.sort = sortColumns[index];
        header.dataset.type = 'text';
    }
    const slotColumn = table.querySelector<HTMLTableCellElement>('th[data-sort="slot"]');
    const gainColumn = table.querySelector<HTMLTableCellElement>('th[data-sort="gain"]');
    const watchColumn = table.querySelector<HTMLTableCellElement>('th[data-sort="watch"]');
    watchColumn.textContent = 'Watch';
    const wrapper = enhanceTable(table, (header, direction) => {
        const column = header.dataset.sort;
        const normal = courseSortDirection(column, slotState.termState);
        state.sort = direction === normal ? column : `-${column}`;
        renderResults(column === 'gain' ? gainHeader.label : header.querySelector('.sort-label').textContent.trim());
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
            text('span', label, 'table-code'),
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

        const identity = text('th', '', 'table-identity');
        identity.scope = 'row';
        identity.setAttribute('role', 'rowheader');
        const link = text('a', course.code, 'table-code');
        link.href = `/courses/${selectedTerm}/${encodeURIComponent(courseToSlug(course.code))}/`;
        const title = text('span', course.title, 'courses-course-title table-ellipsis mute');
        title.title = course.title;
        identity.append(link, title);

        function cell(className: string, ...children: (Node | string)[]) {
            const td = text('td', '', className);
            td.setAttribute('role', 'cell');
            td.append(...children);
            return td;
        }

        const sections = course.sections.map(([code, type, enrolled, capacity]) => ({ code, type, enrolled, capacity }));
        const spark = cell('table-wide');
        renderSparkline(spark, { values: course.spark });
        if (course.spark.length) {
            const graphic = spark.firstElementChild;
            graphic.removeAttribute('aria-hidden');
            graphic.setAttribute('role', 'img');
            graphic.setAttribute('aria-label', `Percent taken: ${course.spark.join('%, ')}%`);
        }

        const left = cell('r courses-left table-row-second', text('span', number(course.left), 'big'));
        const limit = limitingTypeLabel(summary, course);
        if (limit) left.append(text('span', limit, 'lim'));
        if (course.capDeltas.length) {
            const net = course.capDeltas.reduce((total, delta) => total + delta, 0);
            left.append(text('span', `cap ${course.capDeltas.map(formatDelta).join(' ')}`,
                `lim courses-cap-delta ${net < 0 ? 'fl' : net > 0 ? 'up' : 'mute'}`));
        }

        const gain = cell('r table-row-second-secondary');
        if (slotState.termState === 'ended') {
            const { text: label, className } = fullByLabel(slotState.slots, course.fullBy);
            gain.append(text('span', label, className));
        } else {
            const delta = courseGain(course);
            if (delta !== null) gain.append(text('span', formatDelta(delta), delta < 0 ? 'fl' : 'up'));
        }
        gain.hidden = !gainHeader;

        const professors = cell('table-wide courses-professors', tableName(course.instructors.join(', ')));
        row.append(
            identity,
            cell('courses-sections', renderSeatStrip(sections, summary)),
            spark,
            professors,
            left,
            ...(hasPriorities ? [slotCell(course.registration, left, course.verdict)] : []),
            gain,
            cell('r table-row-third', renderStatusTag(course.left, course.capacity)),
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
        cell.colSpan = 7 + Number(Boolean(gainHeader)) + Number(hasPriorities);
        cell.append(
            text('span', department, 'table-code'),
            text('span', `${number(percent)}% taken, ${number(fullSections)}/${number(sections)} sections full`, 'small mute'),
        );
        row.append(cell);
        return row;
    }

    function renderResults(sortLabel?: string) {
        clearTimeout(announcement);
        writeUrl();
        searchChip.hidden = !state.q;
        searchChip.textContent = `Search: ${state.q} ×`;
        searchChip.setAttribute('aria-label', `Clear search: ${state.q}`);
        departmentSelect.value = state.d;
        slotFilter.value = state.slot;
        tagFilter.value = state.tag;
        likely.checked = state.likely;
        for (const pick of departmentNav.querySelectorAll<HTMLButtonElement>('button')) {
            pick.setAttribute('aria-pressed', String(pick.dataset.department === state.d));
        }
        levelButtons.forEach((pick, index) => pick.setAttribute('aria-pressed', String(COURSE_LEVELS[index] === state.level)));
        const activeSort = state.sort.replace(/^-/, '');
        const direction = courseSortDirection(state.sort, slotState.termState);
        for (const header of sortHeaders) {
            const column = header.dataset.sort;
            header.dataset.sortDirection = courseSortDirection(column, slotState.termState);
            if (column === activeSort) header.setAttribute('aria-sort', direction);
            else header.removeAttribute('aria-sort');
        }

        const filtered = filterCourses(courses, state, slotState.termState, watch.has, handbook);
        const page = pageCourses(filtered, state, shown);
        const dept = state.d || 'All';
        count.textContent = `${number(filtered.length)} ${filtered.length === 1 ? 'course' : 'courses'}${state.d ? ` in ${dept}` : ''}`;
        const emptyMessage = state.tag && !state.q ? `No courses count as ${state.tag} in ${dept} with these filters.`
            : state.likely && !state.q ? 'No courses are likely open at your slot.'
            : `No courses match "${state.q}" in ${dept}.`;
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
        if (slotState) renderResults();
        else writeUrl();
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        updateFilters({ q: query.value });
    });
    query.form.addEventListener('submit', event => {
        event.preventDefault();
        updateFilters({ q: query.value });
    });
    query.addEventListener('input', () => updateFilters({ q: query.value }));
    seats.addEventListener('change', () => updateFilters({ seats: seats.checked }));
    slotFilter.addEventListener('change', () => updateFilters({ slot: slotFilter.value }));
    likely.addEventListener('change', () => updateFilters({ likely: likely.checked }));
    departmentSelect.addEventListener('change', () => updateFilters({ d: departmentSelect.value }));
    empty.querySelector('button').addEventListener('click', () => {
        query.value = '';
        seats.checked = false;
        query.focus();
        updateFilters({ q: '', d: '', level: 0, seats: false, slot: '', likely: false, tag: '' });
    });
    more.addEventListener('click', () => {
        const next = tbody.querySelectorAll<HTMLTableRowElement>('.courses-row').length;
        shown += COURSE_PAGE_SIZE;
        renderResults();
        tbody.querySelectorAll('.courses-row')[next]?.querySelector('a')?.focus();
    });

    async function load() {
        request?.abort();
        unsubscribeWatch?.();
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
            block.classList.add(block === slotStrip ? 'slot-skeleton' : 'skeleton');
            block.setAttribute('aria-hidden', 'true');
        }
        content.hidden = true;
        loading.hidden = false;
        showDataFailure(false);
        loading.replaceChildren(text('p', 'Loading courses…', 'meta'), text('div', '', 'loading-line'));
        const pointerUrl = state.term ? `/data/${selectedTerm}/manifest.json` : getManifestUrl(document);

        try {
            const loaded = await loadSemesterManifest(pointerUrl, { signal });
            const nextSlotState = getSlotState(loaded.summary, { isLatest });
            const [index, { priorities, programs, entryYears }, forecast, initialProfile, tags] = await Promise.all([
                loadCourseIndex(loaded.manifest, loaded.manifestUrl, loaded.summary, { signal }),
                loadRegistrationData(loaded, signal),
                nextSlotState.termState === 'ended' ? null
                    : loadForecast(loaded.manifest, loaded.manifestUrl, { signal }).catch(() => null),
                loadProfile(),
                loadHandbookTags(loaded.manifest, loaded.manifestUrl, { signal }).catch(() => null),
            ]);
            if (signal.aborted) return;

            for (const { abort } of visibleRows.values()) abort.abort();
            visibleRows.clear();
            tbody.replaceChildren();
            summary = loaded.summary as Summary;
            courses = Object.values(summary.courses).map(course => ({ ...course, ...index.courses[course.code] }));
            watch = watchForTerm(summary);
            slotState = nextSlotState;
            gainHeader = slotGainHeader(slotState);
            hasPriorities = Boolean(priorities);
            slotColumn.hidden = slotField.hidden = !hasPriorities;
            likelyField.hidden = !hasPriorities || !forecast;
            if (likelyField.hidden) state.likely = false;
            content.querySelector('.forecast-source')?.remove();
            if (!likelyField.hidden) form.closest('search').after(forecastExplanation(forecast));
            if (!hasPriorities) {
                state.slot = '';
                if (state.sort.replace(/^-/, '') === 'slot') state.sort = 'code';
            }
            if (!gainHeader && state.sort.replace(/^-/, '') === 'gain') state.sort = 'code';
            if (state.d && !Object.hasOwn(summary.departments, state.d)) state.d = '';

            gainColumn.hidden = !gainHeader;
            gainColumn.querySelector('.sort-label').textContent = gainHeader?.sortLabel ?? '';
            gainColumn.setAttribute('aria-label', gainHeader?.label ?? '');
            // Slot scope and the action's start time are both visible in the live view.
            gainColumn.querySelector('.table-slot-label')?.remove();
            if (gainHeader && gainHeader.label !== gainHeader.sortLabel) {
                gainColumn.querySelector('button').prepend(text('span', gainHeader.label, 'table-slot-label'));
            }

            const atEnd = slotState.termState === 'ended';
            asOf.textContent = `${summary.semester}${atEnd ? ', end of registration'
                : summary.asOf ? `, ${stamp.format(toInstant(summary.asOf)).replaceAll(',', '')}` : ''}`;
            document.title = `All courses: ${summary.semester} SeatWatch`;
            const lookup = priorities ? createPriorityLookup(priorities.courses, priorities.aliases) : null;
            const overrides = readOverrides(selectedTerm);
            let profile = initialProfile;
            const handbookPrograms = Object.fromEntries(Object.entries(tags?.programs ?? {}).map(
                ([year, programs]) => [year, Object.keys(programs)],
            ));
            const tagScopes = new Map<string, { year: string; program: string; tags: ProgramTags }>(
                Object.entries(tags?.programs ?? {}).flatMap(([year, programs]) =>
                    Object.entries(programs).map(([program, tags]) => [`${year}|${program}`, { year, program, tags }]),
                ),
            );
            let scope = profile ? tagScopes.get(state.tagProgram) : undefined;
            const syncHandbook = () => {
                handbook = scope?.tags ?? profileHandbook(tags, profile);
                state.tagProgram = scope ? `${scope.year}|${scope.program}` : '';
                if (!handbook?.tags.includes(state.tag)) state.tag = '';
                const defaultLabel = !profile ? 'Set your year and major'
                    : scope ? `Any · ${scope.program} ${scope.year}`
                        : handbook?.tags.length ? 'Any' : 'No tags for your profile';
                tagFilter.replaceChildren(
                    new Option(defaultLabel, ''),
                    ...(handbook?.tags ?? []).map(label => new Option(label, label)),
                    new Option(profile ? 'Other program…' : 'Set profile…', '__choose__'),
                );
            };
            function applyRegistration() {
                if (!lookup) return;
                const now = Date.now();
                for (const course of courses) {
                    const override = Object.hasOwn(overrides, course.code) ? overrides[course.code] : null;
                    course.registration = registrationFor(lookup, course.code, profile, slotState.slots, override);
                    const prediction = forecast?.courses[course.code];
                    course.verdict = prediction ? courseForecast(
                        forecast, prediction, forecastSlot(course.registration, now), summary, course,
                    )?.best.outcome : null;
                    const row = visibleRows.get(course.code)?.row;
                    if (row) {
                        row.querySelector('.registration-cell').replaceWith(
                            slotCell(course.registration, row.querySelector('.courses-left'), course.verdict),
                        );
                    }
                }
            }
            const profileControl = createProfileControl(programs ?? {}, profile, next => {
                const previousTag = state.tag;
                profile = next;
                if (!profile) scope = undefined;
                syncHandbook();
                highlightProfileSlots(strip, summary, profile);
                applyRegistration();
                if (state.tag !== previousTag) shown = COURSE_PAGE_SIZE;
                renderResults();
            }, profileApi, signal, entryYears);
            tagField.hidden = !profileControl || !tagScopes.size;
            syncHandbook();
            tagFilter.addEventListener('change', () => {
                if (tagFilter.value !== '__choose__') {
                    updateFilters({ tag: tagFilter.value });
                    return;
                }
                tagFilter.value = state.tag;
                profileControl.open(tagFilter, profile ? {
                    programs: handbookPrograms,
                    selected: scope ?? null,
                    onSelect(choice) {
                        scope = choice ? tagScopes.get(`${choice.year}|${choice.program}`) : undefined;
                        state.tag = '';
                        syncHandbook();
                        updateFilters({});
                    },
                } : null);
            }, { signal });
            const strip = renderSlotStrip(summary, {
                isLatest, now: slotState.now, manifestStale: loaded.stale,
            });
            highlightProfileSlots(strip, summary, profile);
            applyRegistration();
            slotStrip.replaceChildren(strip);
            kpis.replaceChildren(renderCourseKPIs(summary, slotState));
            for (const block of [slotStrip, kpis]) {
                block.classList.remove('skeleton', 'slot-skeleton');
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
            unsubscribeWatch = watch.subscribe(() => {
                if (state.sort.replace(/^-/, '') === 'watch') renderResults();
            });
            loading.hidden = true;
            content.hidden = false;
        } catch {
            if (signal.aborted) return;
            slotStrip.replaceChildren();
            slotStrip.classList.remove('slot-skeleton');
            showDataFailure();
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
