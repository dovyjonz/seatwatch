import { registrarFiles, sentences } from '../components/courseMarkup';
import { choiceKeys, courseFilters, readMultipleFilters, type Filters } from '../components/courseFilters';
import {
    compareDepartments, courseListData, listForecastSource, listLegend, listRegistration, renderCourseList,
    type Column, type ListCourse, type Summary,
} from '../components/courseList';
import { textButton } from '../components/controls';
import { currentTerm, publishedTerms, showDataFailure } from '../components/header';
import { startWatchPage } from '../components/miniapp';
import { seatsCaption } from '../components/overviewActivity';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { element, pageSection } from '../components/sectionLayout';
import { highlightProfileSlots, reloadWhenSlotsChange, renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { loadCourseIndex, loadForecast, loadHandbookTags, loadSemesterManifest } from '../model/manifestData.mjs';
import {
    COURSE_PAGE_SIZE, courseChoices, courseHasNoSeats, courseSortDirection, filterCourses, pageCourses, setCourseChoices, parseCoursesState, serializeCoursesState,
} from '../model/coursesFilter.mjs';
import { formatNumber } from '../model/format.mjs';
import { isFull } from '../model/status.mjs';
import { filterHandbookCourses, handbookOptions, handbookScope, selectedHandbookTags } from '../model/handbookTags.mjs';
import { comparePriorCourse, loadPriorTerm, priorYearTerm } from '../model/priorTerm.mjs';
import { getSlotState } from '../model/slots.mjs';
import { watchState } from '../model/watchStore.mjs';
import { getManifestUrl } from '../model/urlSlugs.mjs';
import '../ui/pages/courses.css';

const number = formatNumber;
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
function courseCounts(courses: Record<string, { department: string }>) {
    const counts: Record<string, number> = { '': Object.keys(courses).length };
    for (const { department } of Object.values(courses)) counts[department] = (counts[department] ?? 0) + 1;
    return counts;
}

const NO_SEATS_CAPTION = 'The registrar lists these courses without seats. In past terms, some opened later and others were removed.';
const extras = { watched: false, newProfessor: false, capacity: '', verdict: '' };

function startCourses() {
    const { watchForTerm, loadProfile, profileApi } = startWatchPage(true);
    const routeTerm = document.querySelector<HTMLElement>('.top').dataset.semester;
    const terms = publishedTerms();
    const isLatest = terms.at(-1)?.slug === routeTerm;
    const params = new URLSearchParams(location.search);
    const filters: Filters = {
        ...parseCoursesState(params), multiple: readMultipleFilters(params), watched: params.get('watched') === '1',
        newProfessor: params.get('newProfessor') === '1',
        capacity: ['more', 'fewer'].includes(params.get('capacity')) ? params.get('capacity') : '',
        verdict: ['risky', 'likely full', 'permission only', 'not open to you'].includes(params.get('verdict'))
            ? params.get('verdict') : '',
    };

    const slots = document.getElementById('courses-slots');
    const loading = document.getElementById('courses-loading');
    const content = document.getElementById('courses-body');
    const departments = document.getElementById('courses-departments');
    const filterRoot = document.getElementById('courses-filters');
    const results = document.getElementById('course-results');
    const status = document.getElementById('status');
    const query = document.querySelector<HTMLInputElement>('#global-search');

    let request: AbortController;
    let draw: (sortLabel?: string) => void;
    let shown = COURSE_PAGE_SIZE;
    let rowListeners: AbortController;
    let lastHandbookScope: string | null | undefined;
    const rows = new Map<string, HTMLTableRowElement>();

    function resetRows() {
        rowListeners?.abort();
        rowListeners = new AbortController();
        rows.clear();
    }

    function writeUrl() {
        const url = new URL(location.href);
        const search = serializeCoursesState(filters, url.search);
        for (const [key, value] of Object.entries(extras)) {
            search.delete(key);
            if (filters[key] !== value) search.set(key, typeof value === 'boolean' ? '1' : filters[key]);
        }
        for (const key of choiceKeys) for (const value of filters.multiple[key] ?? []) search.append(key, value);
        url.search = search.toString();
        if (url.href !== location.href) history.replaceState(history.state, '', url);
    }

    function update(change: Partial<Filters>) {
        const focusSearch = change.q === '' && filters.q !== '' && document.activeElement !== query;
        Object.assign(filters, change);
        if (query.value !== filters.q) query.value = filters.q;
        shown = COURSE_PAGE_SIZE;
        resetRows();
        if (draw) draw();
        else writeUrl();
        if (focusSearch) query.focus();
    }

    function clear() {
        update({
            q: '', d: '', level: 0, seats: false, noSeats: false, slot: '', likely: false, tag: '', tagProgram: '', multiple: {}, ...extras,
        });
        query.focus();
    }

    query.value = filters.q;
    query.addEventListener('input', () => update({ q: query.value }));
    query.form.addEventListener('submit', event => {
        event.preventDefault();
        update({ q: query.value });
    });

    async function load() {
        request?.abort();
        resetRows();
        request = new AbortController();
        const { signal } = request;
        draw = null;
        writeUrl();
        const termName = document.body.dataset.semester;
        loading.hidden = false;
        loading.replaceChildren(element('p', 'Loading courses.', 'section-caption'), element('div', '', 'loading-line'));
        slots.replaceChildren();
        slots.classList.add('slot-skeleton');
        slots.setAttribute('aria-hidden', 'true');
        content.hidden = true;
        showDataFailure(false);

        try {
            const loaded = await loadSemesterManifest(getManifestUrl(document), { signal });
            const summary = loaded.summary as Summary;
            if (!summary.asOf) throw new Error('Missing semester observation');
            const state = getSlotState(summary, { isLatest });
            let profile = await loadProfile();
            const [index, registration, forecast, tags, prior] = await Promise.all([
                loadCourseIndex(loaded.manifest, loaded.manifestUrl, summary, { signal }),
                loadRegistrationData(loaded, signal),
                state.termState === 'ended' ? null : loadForecast(loaded.manifest, loaded.manifestUrl, { signal }).catch(() => null),
                loadHandbookTags(loaded.manifest, loaded.manifestUrl, { signal }).catch(() => null),
                loadPriorTerm(summary.semester, {
                    previousManifestUrl: document.body.dataset.previousManifestUrl,
                    publishedSemesters: terms.map(({ label }) => label),
                    signal,
                }).catch(() => null),
            ]);
            if (signal.aborted) return;
            const { priorities, programs, entryYears } = registration;
            const registrationVisible = Boolean(priorities && state.termState !== 'ended');
            const courses = courseListData(summary, index);
            const watch = watchForTerm(summary);
            const isWatched = (code: string) => watchState(watch, code).state !== 'none';
            const comparisons = new Map(courses.map(course => [course.code, comparePriorCourse(course.code, { summary, index }, prior)]));
            if (!Object.hasOwn(summary.departments, filters.d)) filters.d = '';
            if (!prior) {
                filters.newProfessor = false;
                Object.assign(filters, setCourseChoices(filters, 'capacity', []));
            }
            if (!registrationVisible) Object.assign(filters, setCourseChoices(filters, 'slot', []));
            if (!registrationVisible || !forecast) Object.assign(filters, setCourseChoices(filters, 'verdict', []));
            const live = state.termState === 'live' && state.buildOpenSlotIndex !== null;
            const unsupported = [
                'status', 'professors', ...registrationVisible ? [] : ['slot'],
                ...state.termState === 'before' ? ['trend'] : [],
                ...live || state.termState === 'ended' ? [] : ['gain'],
            ];
            if (unsupported.includes(filters.sort.replace(/^-/, ''))) filters.sort = 'code';

            const strip = renderSlotStrip(summary, { isLatest, now: state.now, manifestStale: loaded.stale });
            slots.replaceChildren(strip);
            reloadWhenSlotsChange(summary, isLatest);
            slots.classList.remove('slot-skeleton');
            slots.removeAttribute('aria-hidden');
            document.title = `Courses: ${summary.semester} SeatWatch`;

            const ui = courseFilters(departments, filterRoot, {
                filters, departments: summary.departments, total: summary.totals,
                courseCounts: courseCounts(summary.courses), currentTerm: summary.semester,
                priorTerm: priorYearTerm(summary.semester), priorAvailable: Boolean(prior), registration: registrationVisible,
                forecast: Boolean(registrationVisible && forecast), showMeters: state.termState !== 'before' && summary.totals.enrolled > 0,
                onClear: clear, onChange: update, browseHandbook,
            });
            const handbookPrograms = Object.fromEntries(Object.entries(tags?.programs ?? {}).map(
                ([year, programs]) => [year, Object.keys(programs)],
            ));
            const canBrowse = Boolean(Object.keys(handbookPrograms).length);
            const profileTerm = currentTerm()?.label ?? summary.semester;
            let scope: ReturnType<typeof handbookScope>;
            const profileControl = createProfileControl(programs ?? {}, profile, next => {
                profile = next;
                applyProfile();
                update({});
            }, profileApi, signal, entryYears);
            const register = listRegistration(summary, state, routeTerm, priorities, forecast);

            function applyProfile() {
                highlightProfileSlots(strip, summary, profile);
                for (const course of courses) register(course, profile);
                if (!profile) {
                    Object.assign(filters, setCourseChoices(filters, 'slot', []));
                    Object.assign(filters, setCourseChoices(filters, 'verdict', []));
                    if (filters.sort.replace(/^-/, '') === 'slot') filters.sort = 'code';
                }
                ui.setProfile(Boolean(profile));
                if (profile && ui.profileHint.contains(document.activeElement)) ui.tag.focus({ preventScroll: true });
                ui.profileHint.hidden = Boolean(profile || !registrationVisible || !profileControl);
                if (!ui.profileHint.hidden) {
                    const setProfile = textButton('Set profile');
                    setProfile.addEventListener('click', () => profileControl.open(setProfile));
                    ui.profileHint.replaceChildren('Set your year and major to see your slot. ', setProfile);
                }
            }

            function browseHandbook() {
                profileControl?.open(ui.tag, {
                    programs: handbookPrograms,
                    selected: scope?.browsing && scope.tags ? scope : null,
                    onSelect(choice) {
                        const tagProgram = choice ? `${choice.year}|${choice.program}` : '';
                        const nextScope = handbookScope(tags, profile, profileTerm, tagProgram);
                        const selection = scope?.key === nextScope?.key ? {} : setCourseChoices(filters, 'tag', []);
                        update({ ...selection, tagProgram });
                    },
                });
            }
            applyProfile();

            function onSort(column: Column, label: string) {
                const key = filters.sort.replace(/^-/, '');
                filters.sort = key === column && !filters.sort.startsWith('-') ? `-${column}` : column;
                draw(label);
                results.querySelector<HTMLElement>(`[data-course-sort="${column}"]`)?.focus({ preventScroll: true });
            }

            draw = (sortLabel?: string) => {
                scope = handbookScope(tags, profile, profileTerm, filters.tagProgram);
                const handbook = scope?.tags ?? null;
                if (!scope?.browsing) filters.tagProgram = '';
                const selected = selectedHandbookTags(scope, lastHandbookScope, courseChoices(filters, 'tag'));
                lastHandbookScope = scope?.key ?? null;
                Object.assign(filters, setCourseChoices(filters, 'tag', selected));
                const capacity = courseChoices(filters, 'capacity');
                const candidates = filterCourses(courses, filters, state.termState, isWatched)
                    .filter((course: ListCourse) => {
                        const comparison = comparisons.get(course.code);
                        return (!filters.watched || isWatched(course.code))
                            && (!filters.newProfessor || comparison.newProfessor)
                            && (!capacity.length || capacity.includes(comparison.seatDirection));
                    }) as ListCourse[];
                const options = handbookOptions(handbook, candidates);
                const scopeLabel = scope ? `${scope.browsing ? 'Other program · ' : ''}${scope.program} · ${scope.year} entry` : '';
                const scopeNote = scope?.tags ? scopeLabel + (options.length ? '' : ' · No matching requirements')
                    : scope ? `${scopeLabel} · Handbook unavailable`
                    : canBrowse ? 'Set your major or choose Other program…' : 'Handbook unavailable for this term';
                ui.setHandbook(handbook?.tags ?? [], options, scopeNote, canBrowse);
                writeUrl();
                ui.sync();
                const filtered = filterHandbookCourses(candidates, handbook, selected);
                const sort = filters.sort.replace(/^-/, '');
                const direction = courseSortDirection(filters.sort, state.termState);
                if (sort === 'code') filtered.sort((a, b) => (direction === 'ascending' ? 1 : -1)
                    * (compareDepartments(a.department, b.department) || collator.compare(a.code, b.code)));
                const page = pageCourses(filtered, filters, shown);
                const matchedGroups = new Map<string, { count: number; full: number }>();
                for (const course of filtered) {
                    const totals = matchedGroups.get(course.department) ?? { count: 0, full: 0 };
                    totals.count++;
                    if (course.left === 0 && !courseHasNoSeats(course)) totals.full++;
                    matchedGroups.set(course.department, totals);
                }
                const groups = page.groups.map(group => ({ ...group, ...matchedGroups.get(group.department) }));
                const headline = `${number(filtered.length)} ${filtered.length === 1 ? 'course' : 'courses'}`
                    + (filters.d ? ` in ${filters.d}` : '');
                const q = filters.q.trim();
                const searchCaption = q ? `${number(filtered.length)} ${filtered.length === 1 ? 'course matches' : 'courses match'} “${q}”` : '';
                const section = pageSection('results', headline);
                const emptyMessage = q ? `No courses match “${q}”.` : 'No courses match these filters.';
                if (filtered.length) {
                    const totals = { capacity: 0, enrolled: 0, left: 0, sections: 0, fullSections: 0, seatsLeftDelta: 0 };
                    let withSeats = 0;
                    for (const course of filtered) {
                        if (course.left > 0) withSeats++;
                        totals.seatsLeftDelta += course.seatsLeftDelta ?? 0;
                        // Course seats count each student once; its sections can count them once per type.
                        totals.capacity += course.capacity;
                        totals.enrolled += course.enrolled;
                        totals.left += course.left;
                        for (const [, , enrolled, capacity] of course.sections) {
                            totals.sections++;
                            if (isFull(enrolled, capacity)) totals.fullSections++;
                        }
                    }
                    const caption = element('p', sentences(searchCaption,
                        `${number(withSeats)} with seats${state.termState === 'ended' ? ' at close' : ''}`,
                        seatsCaption(totals, state)), 'meta section-caption');
                    if (searchCaption) caption.dataset.searchCopy = '';
                    section.append(caption);
                    if (filters.noSeats) {
                        section.append(element('p', NO_SEATS_CAPTION, 'meta section-caption'));
                    }
                    const options = {
                        groups, summary, state, term: routeTerm, watch, forecast, priorities: registrationVisible && Boolean(profile), sort, direction,
                        onSort, query: q, signal: rowListeners.signal, rows,
                    };
                    const table = renderCourseList(options);
                    table.id = 'courses-table';
                    section.append(table);
                    if (page.more) {
                        const button = textButton(`Show ${number(page.more)} more`);
                        const footer = element('p', '', 'course-more');
                        footer.append(button);
                        section.append(footer);
                        button.addEventListener('click', () => {
                            const firstNew = shown;
                            shown += COURSE_PAGE_SIZE;
                            draw();
                            results.querySelectorAll<HTMLAnchorElement>('[data-course-row] .course-link')[firstNew]?.focus();
                            status.textContent = `Showing ${number(page.more)} more courses.`;
                        });
                    }
                    section.append(listLegend(options));
                    const files = registrarFiles(summary.registrarFiles);
                    if (files) section.append(files);
                    if (forecast && filtered.some(course => course.prediction) && registrationVisible) section.append(listForecastSource(forecast));
                } else {
                    const empty = element('div', '', 'empty-results');
                    empty.id = 'courses-empty';
                    const actions = element('div', '', 'cluster');
                    if (q) {
                        const reset = textButton('Clear search');
                        reset.addEventListener('click', () => {
                            update({ q: '' });
                            query.focus();
                        });
                        actions.append(reset);
                    }
                    const reset = textButton('Clear filters');
                    reset.addEventListener('click', clear);
                    actions.append(reset);
                    empty.append(element('p', emptyMessage), actions);
                    section.append(empty);
                }
                results.replaceChildren(section);
                status.textContent = sortLabel ? `Sorted by ${sortLabel}, ${direction}.`
                    : filtered.length ? searchCaption || headline : emptyMessage;
            };

            shown = COURSE_PAGE_SIZE;
            draw();
            const unsubscribe = watch.subscribe(() => {
                if (filters.sort.replace(/^-/, '') === 'watch' || filters.watched) {
                    const active = document.activeElement?.closest<HTMLTableRowElement>('[data-course-row]');
                    draw();
                    active?.querySelector('button')?.focus({ preventScroll: true });
                }
            });
            signal.addEventListener('abort', unsubscribe, { once: true });
            loading.hidden = true;
            content.hidden = false;
        } catch {
            if (signal.aborted) return;
            slots.classList.remove('slot-skeleton');
            showDataFailure();
            loading.replaceChildren(renderLoadError(termName));
        }
    }

    void load();
}

startCourses();
