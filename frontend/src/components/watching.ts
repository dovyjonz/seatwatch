import { loadCourseIndex, loadForecast, loadSemesterManifest } from '../model/manifestData.mjs';
import { watchRow } from '../model/eventText.mjs';
import { formatNumber } from '../model/format.mjs';
import type { Profile } from '../model/profile.mjs';
import { toInstant } from '../model/slots.mjs';
import { buildTelegramImportTexts } from '../model/telegramImport.mjs';
import { semesterToSlug } from '../model/urlSlugs.mjs';
import { textButton } from './controls';
import { dismissPanel } from './dismissPanel';
import {
    courseListData, listForecastSource, listLegend, listRegistration, renderCourseList,
    type Column, type Forecast, type ListCourse, type SlotState, type Summary, type WatchStore,
} from './courseList';
import type { loadRegistrationData } from './profileControl';
import { disclosure, element, pageSection } from './sectionLayout';
import { renderLoadError } from './slotStrip';

export function renderWatching(
    loaded: Awaited<ReturnType<typeof loadSemesterManifest>>, state: SlotState, store: WatchStore,
    priorities: Awaited<ReturnType<typeof loadRegistrationData>>['priorities'], profile: Profile | null,
) {
    const summary = loaded.summary as Summary;
    const term = semesterToSlug(summary.semester);
    const content = element('div', '', 'watch-content');
    const section = pageSection('watching', 'Watching', content);
    const heading = section.querySelector('h2');
    heading.tabIndex = -1;

    let courses: ListCourse[];
    let forecast: Forecast;
    let timestamps: string[];
    let pending = false;
    let failure = false;
    let sort: Column = 'code';
    let direction = 'ascending';
    let rowListeners: AbortController;

    function importControls(watches: { course: string, sections: string[] }[]) {
        const texts = buildTelegramImportTexts(summary.semester, watches);
        const body = element('div', '', 'profile-body import-steps');
        body.append(element('p', '1. Copy your watches. 2. Open the bot and paste.'));
        texts.forEach((text, index) => {
            const label = texts.length > 1 ? `Copy part ${index + 1} of ${texts.length}` : 'Copy';
            const copy = textButton(label);
            const failure = element('p', 'Copy failed. Select the text and copy it.', 'meta');
            failure.hidden = true;
            failure.setAttribute('role', 'status');
            const fallback = document.createElement('textarea');
            fallback.readOnly = true;
            fallback.value = text;
            fallback.rows = Math.min(text.split('\n').length, 6);
            fallback.hidden = true;
            fallback.setAttribute('aria-label', texts.length > 1 ? `Part ${index + 1} of ${texts.length}` : 'Watches to copy');
            let reset: ReturnType<typeof setTimeout>;
            copy.addEventListener('click', async () => {
                clearTimeout(reset);
                try {
                    await navigator.clipboard.writeText(text);
                    failure.hidden = fallback.hidden = true;
                    copy.textContent = 'Copied';
                    reset = setTimeout(() => { copy.textContent = label; }, 2000);
                } catch {
                    copy.textContent = label;
                    failure.hidden = fallback.hidden = false;
                    fallback.focus();
                    fallback.select();
                }
            });
            body.append(copy, failure, fallback);
        });
        const details = disclosure('Import in Telegram', '', body);
        details.open = Boolean(content.querySelector('.watch-actions details[open]'));
        dismissPanel(details, rowListeners.signal);
        const wrapper = element('div', '', 'cluster watch-actions');
        wrapper.append(details);
        return wrapper;
    }

    function loadIndex() {
        pending = true;
        void Promise.all([
            loadCourseIndex(loaded.manifest, loaded.manifestUrl, summary),
            priorities && state.termState !== 'ended'
                ? loadForecast(loaded.manifest, loaded.manifestUrl).catch(() => null) : null,
        ]).then(([index, source]) => {
            courses = courseListData(summary, index);
            forecast = source;
            timestamps = index.timestamps.map(time => new Date(toInstant(time)).toISOString());
        }, () => {
            failure = true;
        }).then(render);
    }

    function render() {
        const focused = document.activeElement;
        const focusInside = content.contains(focused);
        const focusedRow = focused?.closest<HTMLTableRowElement>('tr[data-course-row]');
        const rowPosition = focusedRow?.sectionRowIndex ?? 0;
        const focusedSort = focused instanceof HTMLElement && focused.dataset.courseSort;
        const openWhy = new Set(Array.from(content.querySelectorAll<HTMLDetailsElement>('.mini-watch-why[open]'),
            details => details.dataset.watchForecast));
        const nodes: Node[] = [];
        const codes = new Set(store.list());
        const registrationVisible = Boolean(priorities && state.termState !== 'ended');
        if (store.error) nodes.push(element('p', store.error));
        rowListeners?.abort();
        rowListeners = new AbortController();
        if (!store.loaded) {
            if (!store.error) nodes.push(element('p', 'Loading Telegram watches…'));
        } else if (store.kind === 'miniapp' && store.activeSemester !== summary.semester) {
            if (store.activeSemester) {
                const link = element('a', store.activeSemester, 'hit action');
                link.href = `/semesters/${semesterToSlug(store.activeSemester)}/`;
                const message = element('p', 'Your Telegram watches are for ');
                message.append(link, '.');
                nodes.push(message);
            } else {
                nodes.push(element('p', 'Your Telegram watches appear when registration data is available.'));
            }
        } else if (!codes.size) {
            const link = element('a', 'Courses', 'hit action');
            link.href = `/semesters/${term}/courses/`;
            const message = element('p', 'Star a course on ');
            message.append(link, ' to watch it here.');
            nodes.push(message);
        } else if (!courses) {
            nodes.push(failure ? renderLoadError(summary.semester) : element('p', 'Loading watched courses…'));
            if (!failure && !pending) loadIndex();
        } else {
            const entries = courses.filter(course => codes.has(course.code));
            const withRegistration = listRegistration(summary, state, term, priorities, forecast);
            for (const course of entries) {
                const details = store.details(course.code);
                withRegistration(course, profile, store.kind === 'miniapp' && !store.hasTarget(course.code) && details?.sections.length === 1
                    ? details.sections[0] : undefined);
            }
            const sections = entries.reduce((total, course) => total + (store.details(course.code)?.sections.length ?? 0), 0);
            const caption = element('div', '', 'cluster section-caption watch-caption');
            caption.append(element('p', `${formatNumber(entries.length)} ${entries.length === 1 ? 'course' : 'courses'}, ${formatNumber(sections)} ${sections === 1 ? 'section' : 'sections'} watched.`, 'meta'));
            const imports = entries.map(course => ({
                course: course.code,
                sections: store.hasTarget(course.code) ? [] : store.details(course.code)?.sections ?? [],
            })).filter(watch => watch.sections.length || store.hasTarget(watch.course));
            if (store.kind === 'web' && imports.length) caption.append(importControls(imports));

            const values = (course: ListCourse) => ({
                code: course.code, watching: store.details(course.code)?.sections.join(', ') || 'All',
                slot: course.registration?.slot ? toInstant(course.registration.slot.time) : null,
                left: course.left, gain: state.termState === 'ended' ? (course.fullBy < 0 ? null : course.fullBy) : course.seatsLeftDelta,
                watch: store.details(course.code)?.count, trend: course.spark.findLast(value => value !== null),
                sections: course.sections.filter(([, , enrolled, capacity]) => enrolled < capacity).length,
            })[sort];
            const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
            entries.sort((a, b) => {
                const first = values(a);
                const second = values(b);
                if (first == null || second == null) return Number(first == null) - Number(second == null) || collator.compare(a.code, b.code);
                return (direction === 'ascending' ? 1 : -1) * (typeof first === 'number' && typeof second === 'number'
                    ? first - second : collator.compare(String(first), String(second))) || collator.compare(a.code, b.code);
            });
            const options = {
                summary, state, term, watch: store, forecast, priorities: registrationVisible,
                groups: [{ department: '', rows: entries }], watching: true, sort, direction, signal: rowListeners.signal,
                onSort(column: Column, label: string) {
                    direction = sort === column && direction === 'ascending' ? 'descending' : 'ascending';
                    sort = column;
                    render();
                    document.getElementById('status').textContent = `Sorted by ${label}, ${direction}.`;
                },
                notes: (course: ListCourse) => watchRow(course.chips, {
                    timestamps, now: state.now, termState: state.termState, sectionTypeNames: summary.sectionTypeNames,
                }).map(note => note.text),
            };
            const table = renderCourseList(options);
            for (const details of table.querySelectorAll<HTMLDetailsElement>('.mini-watch-why')) {
                details.open = openWhy.has(details.dataset.watchForecast);
            }
            nodes.push(caption, table, listLegend(options));
            if (entries.some(course => course.prediction) && forecast) nodes.push(listForecastSource(forecast));
        }
        content.replaceChildren(...nodes);
        if (!focusInside || content.contains(focused)) return;
        const rows = Array.from(content.querySelectorAll<HTMLTableRowElement>('tr[data-course-row]'));
        const next = focusedRow && (rows.find(row => row.dataset.courseRow === focusedRow.dataset.courseRow)
            ?? rows[Math.min(rowPosition, rows.length - 1)]);
        const replacement = focusedSort ? content.querySelector<HTMLElement>(`[data-course-sort="${CSS.escape(focusedSort)}"]`)
            : next ? next.querySelector<HTMLElement>(focused.matches('summary') ? '.mini-watch-why summary'
                : focused.matches('button') ? 'button' : 'a')
                : content.querySelector<HTMLElement>(focused.matches('.watch-actions summary') ? '.watch-actions summary' : '.watch-actions button');
        (replacement ?? heading).focus({ preventScroll: true });
    }

    store.subscribe(render);
    render();
    return {
        section,
        updateProfile(next: Profile | null) {
            profile = next;
            if (courses) render();
        },
    };
}
