import '../ui/pages/courses.css';
import { loadCourseIndex, loadSemesterManifest } from '../manifestData.mjs';
import { courseGain } from '../model/coursesFilter.mjs';
import { watchRow } from '../model/eventText.mjs';
import { formatDelta, formatNumber, formatTime } from '../model/format.mjs';
import { limitingTypeLabel, shortSectionType } from '../model/sectionTypes.mjs';
import { fullByLabel, getDayWindow, getSlotState, slotGainHeader, toInstant } from '../model/slots.mjs';
import type { createWatchStore } from '../model/watchStore.mjs';
import { buildTelegramImportText, telegramImportPresentation } from '../telegramImport.mjs';
import { courseToSlug, semesterToSlug } from '../urlSlugs.mjs';
import { renderChips } from './chips';
import { renderSeatStrip } from './seatStrip';
import { renderLoadError } from './slotStrip';
import { renderSparkline } from './sparkline';
import { enableTableSort, wrapTable } from './table';
import { renderStatusTag } from './tags';

type WatchStore = ReturnType<typeof createWatchStore>;
type LoadedSemester = Awaited<ReturnType<typeof loadSemesterManifest>>;
type SlotState = ReturnType<typeof getSlotState>;

function text<K extends keyof HTMLElementTagNameMap>(tag: K, value: string, className = '') {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
}

function button(label: string) {
    const control = text('button', label, 'btn');
    control.type = 'button';
    return control;
}

let lastCopyMessage = '';

function copyControl(semester: string, codes: string[]) {
    const source = text('pre', buildTelegramImportText(semester, codes));
    source.id = 'watching-import';
    source.hidden = true;
    const control = button(telegramImportPresentation(codes.length).label);
    control.setAttribute('command', '--copy');
    control.setAttribute('commandfor', source.id);
    const feedback = text('span', '', 'caption');
    feedback.setAttribute('aria-hidden', 'true');
    const status = document.getElementById('status');
    let timeout: ReturnType<typeof setTimeout>;

    async function copy() {
        let message = 'Copied';
        try {
            await navigator.clipboard.writeText(source.textContent);
        } catch {
            message = 'Copy failed';
        }
        clearTimeout(timeout);
        feedback.textContent = message;
        const announcement = message === lastCopyMessage ? `${message}\u00a0` : message;
        lastCopyMessage = announcement;
        status.textContent = announcement;
        timeout = setTimeout(() => {
            feedback.textContent = '';
            if (status.textContent === announcement) status.textContent = '';
        }, 2000);
    }

    if ('commandForElement' in HTMLButtonElement.prototype) {
        source.addEventListener('command', event => {
            if ((event as CommandEvent).command === '--copy') void copy();
        });
    } else {
        control.addEventListener('click', event => {
            if (!event.defaultPrevented) void copy();
        });
    }
    return [control, feedback, source];
}

function watchingTable(
    loaded: LoadedSemester, index: Awaited<ReturnType<typeof loadCourseIndex>>,
    state: SlotState, store: WatchStore, codes: string[],
) {
    const { summary } = loaded;
    const semester = semesterToSlug(summary.semester);
    const gainHeader = slotGainHeader(state);
    const day = getDayWindow(summary, state.now);
    const bySlot = document.body.dataset.isLatest !== 'true'
        || (summary.termEnd && toInstant(summary.asOf) >= toInstant(summary.termEnd));
    const sparkHeading = bySlot ? 'Taken by slot' : day.start && day.end
        ? `${formatTime(day.start)}–${formatTime(day.end)}` : 'Taken';
    const sparkOptions: Omit<Parameters<typeof renderSparkline>[1], 'values'> = {
        termState: bySlot ? 'ended' : 'live',
        dayWindow: day,
        slotStarts: state.slots.map(slot => toInstant(slot.time)),
    };
    const chipContext = {
        timestamps: index.timestamps.map(time => new Date(toInstant(time)).toISOString()),
        sectionTypeNames: summary.sectionTypeNames,
        termState: state.termState,
        now: state.now,
    };

    const table = document.createElement('table');
    // Share the Courses table's responsive grid and cell layout.
    table.id = 'courses-table';
    table.style.setProperty('--table-min', '0');
    table.setAttribute('role', 'table');
    table.createCaption().replaceChildren(text('span', 'Watched courses', 'visually-hidden'));
    const head = table.createTHead();
    head.setAttribute('role', 'rowgroup');
    const header = head.insertRow();
    header.setAttribute('role', 'row');
    for (const [label, className, type] of [
        ['Course', '', 'text'], ['Sections', '', 'number'], [sparkHeading, 'courses-wide', 'number'], ['Left', 'r', 'number'],
        ...(gainHeader ? [[gainHeader.label, 'r', 'number']] : []), ['Status', 'r', 'text'], ['Remove watch', 'r', 'number'],
    ]) {
        const cell = text('th', label, className);
        cell.scope = 'col';
        cell.dataset.type = type;
        cell.setAttribute('role', 'columnheader');
        header.append(cell);
    }
    const body = table.createTBody();
    body.setAttribute('role', 'rowgroup');

    for (const code of codes) {
        const course = summary.courses[code];
        const { sections, spark, capDeltas, chips } = index.courses[code];
        const details = store.details(code);
        const row = body.insertRow();
        row.className = 'courses-row';
        row.dataset.code = code;
        row.setAttribute('role', 'row');
        const identity = text('th', '', 'courses-identity');
        identity.scope = 'row';
        identity.dataset.value = code;
        identity.setAttribute('role', 'rowheader');
        const link = text('a', code, 'courses-code big');
        link.href = `/courses/${semester}/${encodeURIComponent(courseToSlug(code))}/`;
        const title = text('span', course.title, 'courses-course-title mute');
        title.title = course.title;
        identity.append(link, title);
        if (details?.sections.length) {
            identity.append(text('p', `Watching sections ${details.sections.join(', ')}`, 'caption mute'));
        }

        const [note] = watchRow(chips.slice(0, 1), chipContext);
        const change = chips[0];
        if (note && change?.kind === 'typeChanged') {
            const type = shortSectionType(summary, change.section.replace(/^\d+/, ''));
            note.text = `${change.related ?? change.section} now ${type}`;
        }
        const typed = sections.map(([code, type, enrolled, capacity]) => ({ code, type, enrolled, capacity }));
        const open = typed.filter(section => section.enrolled < section.capacity).length;
        const strip = renderSeatStrip(typed, summary);
        const count = text('p', `${formatNumber(open)} of ${formatNumber(typed.length)} open`, 'caption mute slot-time-wide');
        function cell(className: string, ...nodes: Node[]) {
            const td = text('td', '', className);
            td.setAttribute('role', 'cell');
            td.append(...nodes);
            return td;
        }
        const seats = cell('courses-sections', strip, count);
        seats.dataset.value = String(typed.length);
        if (note) {
            const wideNote = renderChips([note]);
            wideNote.classList.add('slot-time-wide');
            identity.append(wideNote);
            const phoneNote = renderChips([note]);
            phoneNote.classList.add('slot-time-phone');
            seats.append(phoneNote);
        }
        const trend = cell('courses-wide');
        trend.dataset.value = String(spark.at(-1) ?? '');
        renderSparkline(trend, { ...sparkOptions, values: spark });
        if (spark.length) {
            const graphic = trend.firstElementChild;
            graphic.removeAttribute('aria-hidden');
            graphic.setAttribute('role', 'img');
            graphic.setAttribute('aria-label', `Percent taken: ${spark.join('%, ')}%`);
        }
        const left = cell('r courses-left', text('span', formatNumber(course.left), 'big'));
        left.dataset.value = String(course.left);
        const limit = limitingTypeLabel(summary, course);
        if (limit) left.append(text('span', limit, 'lim'));
        if (capDeltas.length) {
            const net = capDeltas.reduce((total, delta) => total + delta, 0);
            left.append(text('span', `cap ${capDeltas.map(formatDelta).join(' ')}`,
                `lim courses-cap-delta ${net < 0 ? 'fl' : net > 0 ? 'up' : 'mute'}`));
        }

        row.append(identity, seats, trend, left);
        if (gainHeader) {
            const delta = courseGain(course);
            const gain = state.termState === 'ended' ? fullByLabel(state.slots, course.fullBy) : {
                text: delta === null ? '' : formatDelta(delta), className: delta < 0 ? 'fl' : 'up',
            };
            const gainCell = cell('r courses-gain', text('span', gain.text, gain.className));
            gainCell.dataset.value = String((state.termState === 'ended'
                ? (course.fullBy >= 0 ? course.fullBy : null) : delta) ?? '');
            row.append(gainCell);
        }
        const remove = button('×');
        const suffix = details?.count > 1 ? ` (${formatNumber(details.count)} watches)` : '';
        remove.setAttribute('aria-label', `Stop watching ${code}${suffix}`);
        remove.addEventListener('click', () => void store.remove(code));
        const removeCell = cell('r courses-watch', remove);
        removeCell.dataset.value = String(details?.count ?? 1);
        row.append(cell('r courses-status', renderStatusTag(course.left, course.capacity, !typed.length)), removeCell);
    }
    enableTableSort(table);
    return wrapTable(table);
}

export function renderWatching(host: HTMLElement, loaded: LoadedSemester, state: SlotState, store: WatchStore) {
    const { summary, manifest, manifestUrl } = loaded;
    const semester = semesterToSlug(summary.semester);
    const section = document.createElement('section');
    section.className = 'page--courses';
    const header = text('div', '', 'h2');
    const heading = text('h2', 'Watching');
    heading.tabIndex = -1;
    const caption = text('span', store.kind === 'web' ? 'Saved in this browser' : 'Alerts go to Telegram', 'lab');
    const content = text('div', '', 'courses-results');
    header.append(heading, caption);
    section.append(header, content);
    host.replaceChildren(section);

    let index: Awaited<ReturnType<typeof loadCourseIndex>>;
    let loading = false;
    let indexFailed = false;

    function render() {
        const focused = document.activeElement;
        const previousRow = focused?.closest('tr');
        const previousPosition = previousRow?.sectionRowIndex ?? 0;
        const codes = store.list();
        const nodes: Node[] = [];
        if (store.error) nodes.push(text('p', store.error));
        if (!store.loaded) {
            if (!store.error) nodes.push(text('p', 'Loading Telegram watches…'));
        } else if (store.kind === 'miniapp' && store.activeSemester !== summary.semester) {
            if (store.activeSemester) {
                const link = text('a', store.activeSemester);
                link.href = `/semesters/${semesterToSlug(store.activeSemester)}/`;
                const message = text('p', 'Your Telegram watches are for ');
                message.append(link, '.');
                nodes.push(message);
            } else {
                nodes.push(text('p', 'Telegram watches are unavailable until registration data is available.'));
            }
        } else if (!codes.length) {
            const link = text('a', 'Courses', 'btn');
            link.href = `/semesters/${semester}/courses/`;
            const message = text('p', "You're not watching any courses. Use Watch on a course to follow it here.", 'small mute');
            const empty = text('div', '', 'courses-empty prose');
            empty.append(message, link);
            nodes.push(empty);
        } else if (index) {
            nodes.push(watchingTable(loaded, index, state, store, codes));
        } else if (indexFailed) {
            nodes.push(renderLoadError(summary.semester));
        } else {
            nodes.push(text('p', 'Loading watched courses…'));
            if (!loading) {
                loading = true;
                void loadCourseIndex(manifest, manifestUrl).then(result => {
                    index = result;
                }, () => {
                    indexFailed = true;
                }).then(render);
            }
        }

        const focusWasInWatching = section.contains(focused);
        const copyFocused = focusWasInWatching && focused.matches('[command="--copy"]');
        const tableFocused = focusWasInWatching && focused.matches('.table-wrap');
        header.replaceChildren(heading, caption, ...(store.kind === 'web' && codes.length
            ? copyControl(summary.semester, codes) : []));
        content.replaceChildren(...nodes);
        if (copyFocused) {
            (header.querySelector<HTMLButtonElement>('button') ?? heading).focus({ preventScroll: true });
        } else if (tableFocused || previousRow?.dataset.code && focusWasInWatching) {
            const rows = [...content.querySelectorAll<HTMLTableRowElement>('tbody tr')];
            const row = rows.find(row => row.dataset.code === previousRow?.dataset.code)
                ?? rows[Math.min(previousPosition, rows.length - 1)];
            const replacement = tableFocused ? content.querySelector<HTMLElement>('.table-wrap')
                : row?.querySelector<HTMLElement>(focused.matches('button') ? 'button' : 'a');
            (replacement ?? heading).focus({ preventScroll: true });
        }
    }

    render();
    store.subscribe(render);
}
