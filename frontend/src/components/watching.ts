import { forecastExplanation, slotCell, verdictTag, type Forecast } from './registerPanel';
import { createPriorityLookup, registrationFor } from '../model/priority.mjs';
import { readOverrides, type Profile } from '../model/profile.mjs';
import type { loadRegistrationData } from './profileControl';
import { loadCourseIndex, loadForecast, loadSemesterManifest } from '../manifestData.mjs';
import { courseGain } from '../model/coursesFilter.mjs';
import { watchRow } from '../model/eventText.mjs';
import { formatDelta, formatNumber } from '../model/format.mjs';
import { courseForecast, forecastSlot } from '../model/registrationForecast.mjs';
import { compareSections, limitingTypeLabel, shortSectionType } from '../model/sectionTypes.mjs';
import { fullByLabel, getSlotState, slotGainHeader, toInstant } from '../model/slots.mjs';
import type { createWatchStore } from '../model/watchStore.mjs';
import { buildTelegramImportText, telegramImportPresentation } from '../telegramImport.mjs';
import { courseToSlug, semesterToSlug } from '../urlSlugs.mjs';
import { renderChips } from './chips';
import { renderSeatStrip } from './seatStrip';
import { renderLoadError } from './slotStrip';
import { renderSparkline } from './sparkline';
import { enhanceTable, keepSort } from './table';
import { renderStatusTag } from './tags';

type WatchStore = ReturnType<typeof createWatchStore>;
type LoadedSemester = Awaited<ReturnType<typeof loadSemesterManifest>>;
type SlotState = ReturnType<typeof getSlotState>;
type RegistrationCell = (code: string, left: HTMLTableCellElement) => HTMLTableCellElement;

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

function watchForecastCell(forecasts: NonNullable<ReturnType<WatchStore['details']>>['forecasts']) {
    const cell = text('td', '', 'watching-forecast');
    cell.setAttribute('role', 'cell');
    cell.dataset.value = forecasts?.[0]?.slot ?? '';
    for (const { id, section, verdict, slot, fillsBy, reasons, forecastTimestamp } of forecasts ?? []) {
        const item = text('div', '', 'watching-forecast-item');
        if (section || forecasts.length > 1) item.append(text('span', section || 'Course', 'caption mute'));
        if (slot) item.append(text('span', slot, 'small'));
        if (verdict) item.append(verdictTag(verdict));
        if (fillsBy) item.append(text('p', `Usually fills by ${fillsBy}`, 'caption mute'));
        if (reasons?.length) {
            const details = document.createElement('details');
            details.dataset.watchForecast = id;
            const list = text('ul', '', 'caption');
            list.append(...reasons.map(reason => text('li', reason)));
            details.append(text('summary', forecastTimestamp || 'Why this verdict?', 'caption mute'), list);
            item.append(details);
        }
        cell.append(item);
    }
    return cell;
}

function watchingTable(
    loaded: LoadedSemester, index: Awaited<ReturnType<typeof loadCourseIndex>>,
    state: SlotState, store: WatchStore, codes: string[], registration: RegistrationCell, previous?: HTMLTableElement,
) {
    const { summary } = loaded;
    const semester = semesterToSlug(summary.semester);
    const gainHeader = slotGainHeader(state);
    const showWatchForecasts = store.kind === 'miniapp'
        && codes.some(code => store.details(code)?.forecasts.length);
    const chipContext = {
        timestamps: index.timestamps.map(time => new Date(toInstant(time)).toISOString()),
        sectionTypeNames: summary.sectionTypeNames,
        termState: state.termState,
        now: state.now,
    };

    const table = document.createElement('table');
    // Share the Courses table's responsive grid and cell layout.
    table.className = 't--reflow watching-table';
    table.setAttribute('role', 'table');
    table.createCaption().replaceChildren(text('span', 'Watched courses', 'visually-hidden'));
    const head = table.createTHead();
    head.setAttribute('role', 'rowgroup');
    const header = head.insertRow();
    header.setAttribute('role', 'row');
    for (const [label, className, type] of [
        ['Course', '', 'text'], ['Sections', '', 'number'], ['Taken by slot', 'table-wide', 'number'], ['Left', 'r', 'number'],
        ...(registration || store.kind === 'miniapp'
            ? [['Your slot', registration ? 'r registration-column' : 'registration-column', 'text']] : []),
        ...(gainHeader ? [[gainHeader.label, 'r', 'number']] : []), ['Status', 'r', 'text'], ['Remove watch', 'r', 'number'],
    ]) {
        const cell = text('th', label === 'Remove watch' ? '' : label, className);
        if (!cell.textContent) cell.append(text('span', label, 'visually-hidden'));
        cell.scope = 'col';
        cell.dataset.type = type;
        cell.hidden = label === 'Your slot' && !registration && !showWatchForecasts;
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
        const identity = text('th', '', 'table-identity');
        identity.scope = 'row';
        identity.dataset.value = code;
        identity.setAttribute('role', 'rowheader');
        const link = text('a', code, 'table-code big');
        link.href = `/courses/${semester}/${encodeURIComponent(courseToSlug(code))}/`;
        const title = text('span', course.title, 'courses-course-title table-ellipsis mute');
        title.title = course.title;
        identity.append(link, title);
        if (details?.sections.length) {
            identity.append(text('p', `Watching sections ${details.sections.toSorted((a, b) => compareSections(a, b)).join(', ')}`, 'caption mute'));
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
        const trend = cell('table-wide');
        trend.dataset.value = String(spark.at(-1) ?? '');
        renderSparkline(trend, { values: spark });
        if (spark.length) {
            const graphic = trend.firstElementChild;
            graphic.removeAttribute('aria-hidden');
            graphic.setAttribute('role', 'img');
            graphic.setAttribute('aria-label', `Percent taken: ${spark.join('%, ')}%`);
        }
        const left = cell('r courses-left table-row-second', text('span', formatNumber(course.left), 'big'));
        left.dataset.value = String(course.left);
        const limit = limitingTypeLabel(summary, course);
        if (limit) left.append(text('span', limit, 'lim'));
        if (capDeltas.length) {
            const net = capDeltas.reduce((total, delta) => total + delta, 0);
            left.append(text('span', `cap ${capDeltas.map(formatDelta).join(' ')}`,
                `lim courses-cap-delta ${net < 0 ? 'fl' : net > 0 ? 'up' : 'mute'}`));
        }

        row.append(identity, seats, trend, left);
        if (registration) row.append(registration(code, left));
        if (store.kind === 'miniapp') {
            const watchForecast = watchForecastCell(details?.forecasts);
            watchForecast.hidden = !showWatchForecasts;
            row.append(watchForecast);
        }
        if (gainHeader) {
            const delta = courseGain(course);
            const gain = state.termState === 'ended' ? fullByLabel(state.slots, course.fullBy) : {
                text: delta === null ? '' : formatDelta(delta), className: delta < 0 ? 'fl' : 'up',
            };
            const gainCell = cell('r table-row-second-secondary', text('span', gain.text, gain.className));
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
        row.append(cell('r table-row-third', renderStatusTag(course.left, course.capacity, !typed.length)), removeCell);
    }
    if (previous && store.kind === 'miniapp') {
        const previousCodes = [...previous.tBodies[0].rows].map(row => row.dataset.code).sort();
        if (previousCodes.length === codes.length && previousCodes.every((code, i) => code === codes[i])) {
            keepSort(previous, table);
        }
    }
    return enhanceTable(table);
}

export function renderWatching(
    host: HTMLElement, loaded: LoadedSemester, state: SlotState, store: WatchStore,
    priorities: Awaited<ReturnType<typeof loadRegistrationData>>['priorities'], initialProfile: Profile | null,
) {
    const { summary, manifest, manifestUrl } = loaded;
    const semester = semesterToSlug(summary.semester);
    const lookup = store.kind === 'web' && priorities ? createPriorityLookup(priorities.courses, priorities.aliases) : null;
    const overrides = lookup ? readOverrides(semester) : null;
    let profile = initialProfile;
    const registration: RegistrationCell = lookup ? (code, left) => {
        const result = registrationFor(lookup, code, profile, state.slots,
            Object.hasOwn(overrides, code) ? overrides[code] : null);
        const now = Date.now();
        const prediction = forecast?.courses[code];
        const outcome = prediction ? courseForecast(
            forecast, prediction, forecastSlot(result, now), summary, {
                limitingType: summary.courses[code].limitingType,
                sections: index.courses[code].sections,
            },
        )?.best.outcome : null;
        return slotCell(result, left, outcome);
    } : null;
    const section = document.createElement('section');
    const header = text('div', '', 'h2');
    const heading = text('h2', 'Watching');
    heading.tabIndex = -1;
    const caption = text('span', store.kind === 'web' ? 'Saved in this browser' : 'Alerts go to Telegram', 'lab');
    const content = text('div', '');
    header.append(heading, caption);
    section.append(header, content);
    host.replaceChildren(section);

    let index: Awaited<ReturnType<typeof loadCourseIndex>>;
    let forecast: Forecast;
    let explanation: HTMLElement;
    let loading = false;
    let indexFailed = false;

    function render() {
        const focused = document.activeElement;
        const previousRow = focused?.closest('tr');
        const previousHeader = store.kind === 'miniapp' && focused?.closest<HTMLTableCellElement>('th[scope="col"]');
        const previousPosition = previousRow?.sectionRowIndex ?? 0;
        const openedForecasts = new Set([...content.querySelectorAll<HTMLDetailsElement>('details[open][data-watch-forecast]')]
            .map(node => node.dataset.watchForecast));
        const focusedForecast = focused?.closest<HTMLDetailsElement>('details[data-watch-forecast]')?.dataset.watchForecast;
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
            const empty = text('div', '', 'watching-empty prose');
            empty.append(message, link);
            nodes.push(empty);
        } else if (index) {
            nodes.push(watchingTable(loaded, index, state, store, codes, registration, content.querySelector('table')));
        } else if (indexFailed) {
            nodes.push(renderLoadError(summary.semester));
        } else {
            nodes.push(text('p', 'Loading watched courses…'));
            if (!loading) {
                loading = true;
                void Promise.all([
                    loadCourseIndex(manifest, manifestUrl, summary),
                    registration && state.termState !== 'ended'
                        ? loadForecast(manifest, manifestUrl).catch(() => null) : null,
                ]).then(([loadedIndex, loadedForecast]) => {
                    index = loadedIndex;
                    forecast = loadedForecast;
                    if (forecast) {
                        explanation = forecastExplanation(forecast);
                        explanation.hidden = true;
                        section.append(explanation);
                    }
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
        for (const detail of content.querySelectorAll<HTMLDetailsElement>('details[data-watch-forecast]')) {
            detail.open = openedForecasts.has(detail.dataset.watchForecast);
        }
        if (explanation) explanation.hidden = !content.querySelector('.forecast-tag');
        if (copyFocused) {
            (header.querySelector<HTMLButtonElement>('button') ?? heading).focus({ preventScroll: true });
        } else if (focusWasInWatching && previousHeader) {
            const table = content.querySelector('table');
            const header = table?.tHead.rows[0].cells[previousHeader.cellIndex];
            (header && !header.hidden ? header.querySelector('button') : heading).focus({ preventScroll: true });
        } else if (tableFocused || previousRow?.dataset.code && focusWasInWatching) {
            const rows = [...content.querySelectorAll<HTMLTableRowElement>('tbody tr')];
            const row = rows.find(row => row.dataset.code === previousRow?.dataset.code)
                ?? rows[Math.min(previousPosition, rows.length - 1)];
            const replacement = tableFocused ? content.querySelector<HTMLElement>('.table-wrap')
                : (focusedForecast && row?.querySelector<HTMLElement>(
                    `details[data-watch-forecast="${CSS.escape(focusedForecast)}"] summary`,
                )) || row?.querySelector<HTMLElement>(focused.matches('button') ? 'button' : 'a');
            (replacement ?? heading).focus({ preventScroll: true });
        }
    }

    render();
    store.subscribe(render);
    return (next: Profile | null) => {
        profile = next;
        if (!registration) return;
        for (const row of content.querySelectorAll<HTMLTableRowElement>('tbody tr[data-code]')) {
            row.querySelector('.registration-cell').replaceWith(
                registration(row.dataset.code, row.querySelector('.courses-left')),
            );
        }
        if (explanation) explanation.hidden = !content.querySelector('.forecast-tag');
    };
}
