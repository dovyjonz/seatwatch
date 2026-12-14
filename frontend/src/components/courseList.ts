import { courseToSlug } from '../urlSlugs.mjs';
import { formatDelta, formatNumber } from '../model/format.mjs';
import { forecastTimestampText, reasons } from '../model/forecast.mjs';
import { createPriorityLookup, registrationFor } from '../model/priority.mjs';
import { readOverrides, type Profile } from '../model/profile.mjs';
import { courseForecast, forecastSlot } from '../model/registrationForecast.mjs';
import { compareSections, sectionTypeName } from '../model/sectionTypes.mjs';
import { getSlotState, slotLabel, toInstant } from '../model/slots.mjs';
import { seatStatus } from '../model/status.mjs';
import type { loadSemesterManifest, loadCourseIndex, loadForecast } from '../manifestData.mjs';
import type { createWatchStore } from '../model/watchStore.mjs';
import { textButton } from './controls';
import { renderPageWatchToggle } from './miniapp';
import type { loadRegistrationData } from './profileControl';
import { disclosure, element, gridTable } from './sectionLayout';
import { renderSectionBars } from './sectionBars';
import { renderSparkline } from './sparkline';
import { renderCourseTableRow } from './table';
import { renderKitTag } from './tags';

type DecodedSummary = Awaited<ReturnType<typeof loadSemesterManifest>>['summary'];
export type Summary = DecodedSummary & {
    courses: Record<string, CourseIdentity>;
    semester: string;
};
type CourseIdentity = {
    code: string; title: string; department: string; instructors: string[];
    left: number; capacity: number; enrolled: number; fullBy: number; limitingType: string | null;
};
export type SlotState = ReturnType<typeof getSlotState>;
export type WatchStore = ReturnType<typeof createWatchStore>;
type Priorities = Awaited<ReturnType<typeof loadRegistrationData>>['priorities'];
export type Forecast = Awaited<ReturnType<typeof loadForecast>>;
type Registration = ReturnType<typeof registrationFor>;
type Prediction = NonNullable<ReturnType<typeof courseForecast>>;
export type ListCourse = CourseIdentity & {
    sections: [string, string, number, number][];
    spark: (number | null)[];
    capDeltas: number[];
    chips: Parameters<typeof import('../model/eventText.mjs').watchRow>[0];
    level: number;
    seatsLeftDelta: number | null;
    registration?: Registration; prediction?: Prediction; verdict?: string;
};
export type ListGroup = { department: string; rows: ListCourse[]; count?: number; full?: number };
export type Column = 'code' | 'slot' | 'left' | 'gain' | 'sections' | 'trend' | 'watch' | 'watching';
type ListOptions = {
    summary: Summary; state: SlotState; term: string; watch: WatchStore; priorities: boolean; forecast: Forecast;
    groups: ListGroup[]; watching?: boolean; sort?: string; direction?: string;
    onSort?: (column: Column, label: string) => void;
    query?: string; rows?: Map<string, HTMLTableRowElement>; notes?: (course: ListCourse) => string[]; signal: AbortSignal;
};

const names: Record<string, string> = {
    ANT: 'Anthropology', BIOL: 'Biology', CHEM: 'Chemistry', CSCI: 'Computer Science',
    ECON: 'Economics', ENG: 'Engineering', HST: 'History', MATH: 'Mathematics',
    PHYS: 'Physics', SOC: 'Sociology', WCS: 'Writing and Communication',
};
const ordering = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const slotDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const number = formatNumber;
export const departmentName = (code: string) => Object.hasOwn(names, code) ? names[code] : code;
export const compareDepartments = (a: string, b: string) => ordering.compare(departmentName(a), departmentName(b));
export const currentSlot = (state: SlotState) => {
    const milestone = state.milestones[state.buildMilestoneIndex ?? -1];
    return milestone?.label === 'Drop' ? milestone : state.slots[state.buildOpenSlotIndex ?? -1];
};
export const inSlot = (state: SlotState) => currentSlot(state) ? `In ${slotLabel(currentSlot(state))}` : '';
export const deltaText = (delta: number | null) => delta == null ? '—' : formatDelta(delta) || '—';

export function courseListData(summary: Summary, index: Awaited<ReturnType<typeof loadCourseIndex>>): ListCourse[] {
    return Object.entries(index.courses).map(([code, data]) => ({ ...(summary.courses[code] as CourseIdentity), ...(data as Omit<ListCourse, keyof CourseIdentity>), code }));
}

export function listRegistration(summary: Summary, state: SlotState, term: string, priorities: Priorities, forecast: Forecast) {
    const lookup = priorities && state.termState !== 'ended'
        ? createPriorityLookup(priorities.courses, priorities.aliases) : null;
    const overrides = lookup ? readOverrides(term) : {};
    return (course: ListCourse, profile: Profile | null, section?: string) => {
        if (!lookup) return;
        course.registration = registrationFor(lookup, course.code, profile, state.slots,
            Object.hasOwn(overrides, course.code) ? overrides[course.code] : null);
        const prediction = forecast?.courses[course.code];
        const selected = section && course.sections.find(([code]) => code === section);
        const target = selected ? { limitingType: selected[1], sections: [selected] } : course;
        course.prediction = prediction ? courseForecast(
            forecast, prediction, forecastSlot(course.registration, state.now), summary, target,
        ) : null;
        const { status, slot } = course.registration;
        const left = selected ? selected[3] - selected[2] : course.left;
        course.verdict = status === 'permission' ? 'permission only'
            : status === 'notListed' ? 'not open to you'
                : status === 'unknown' ? 'not in the priority list'
                    : left <= 0 && state.termState === 'live' ? 'full now'
                    : slot && toInstant(slot.time) <= state.now ? 'open now' : course.prediction?.best.outcome;
    };
}

function verdictTag(verdict: string, forecast = false) {
    const tone = ['likely open', 'open now'].includes(verdict) ? 'open'
        : ['likely full', 'full now'].includes(verdict) ? 'full' : verdict === 'risky' ? 'risky' : undefined;
    const label = verdict
        ? renderKitTag(verdict[0].toUpperCase() + verdict.slice(1), tone)
        : element('span', '—', 'meta');
    label.dataset.verdict = '';
    if (forecast) label.classList.add('forecast-tag');
    return label;
}

function personalSlot(course: ListCourse, options: ListOptions, phone: boolean) {
    const { registration, prediction, verdict } = course;
    const holder = element('div', '', phone ? 'phone-verdict' : 'list-verdict');
    if (!registration || !options.priorities) return holder;
    const slot = registration.slot;
    const name = slot ? (slot.group === 'ALL' ? slot.round : slotLabel(slot)) : registration.label;
    if (slot) holder.title = `${slotDate.format(toInstant(slot.time))} Astana`;
    if (registration.overridden) holder.title += `${holder.title ? ' · ' : ''}Slot set by you`;
    const mini = phone && options.watching && options.watch.kind === 'miniapp';
    const spread = prediction && prediction.count < prediction.total
        ? `${number(prediction.count)} of ${number(prediction.total)} ${verdict} at your slot.` : '';
    const fills = prediction?.latest ? `Usually fills by ${prediction.latest}.` : '';
    const detail = [name && (spread || fills) ? `${name}.` : name, spread, fills].filter(Boolean).join(' ');
    const shownVerdict = verdict ?? (registration.status === 'round' && options.forecast ? 'forecast unavailable' : null);
    holder.append(verdictTag(shownVerdict, Boolean(prediction)));
    if (mini && (detail || prediction)) {
        const why = element('div', '', 'mini-watch-forecasts');
        if (detail) why.append(element('p', detail, 'meta'));
        if (prediction && options.forecast) {
            const facts = reasons(forecastSlot(registration, options.state.now).result,
                options.forecast.courses[course.code], prediction.best.code, 3,
                { semester: options.summary.semester, capacity: prediction.best.capacity });
            if (facts.length) {
                const list = element('ul', '', 'reasons');
                list.append(...facts.map(fact => element('li', fact)));
                why.append(list);
            }
            why.append(element('p', forecastTimestampText(options.forecast), 'meta'));
        }
        const evidence = disclosure('Why', 'mini-watch-why', why);
        evidence.dataset.watchForecast = course.code;
        holder.append(evidence);
    } else if (phone ? detail : name) {
        holder.append(' ', element('span', phone ? detail : name, 'meta'));
    }
    if (registration.overridden) {
        const star = element('span', '★', 'meta');
        star.title = 'Slot set by you';
        star.setAttribute('aria-label', star.title);
        holder.append(' ', star);
    }
    return holder;
}

function seatsLabel(course: ListCourse, options: ListOptions) {
    const status = seatStatus(course.left, course.capacity, !course.sections.length);
    const limit = course.limitingType && new Set(course.sections.map(([, type]) => type)).size > 1
        ? sectionTypeName(options.summary, course.limitingType) : '';
    const low = status.className === 'fast' && (options.state.termState !== 'before' || course.left < course.capacity);
    const tag = renderKitTag(course.left > 0
        ? `${limit ? limit + ': ' : ''}${low ? 'Only ' : ''}${number(course.left)} left` : status.text,
    course.left > 0 ? (low ? 'risky' : 'open') : status.className === 'full' ? 'full' : undefined);
    tag.dataset.status = '';
    if (!course.capDeltas.length) return tag;
    const content = element('span');
    content.append(tag, ' ', element('span', `cap ${course.capDeltas.map(deltaText).join(' ')}`, 'meta'));
    return content;
}

function trend(course: ListCourse, options: ListOptions, placeholder = true) {
    const root = element('span');
    const at = course.registration?.slot ? options.state.slots.indexOf(course.registration.slot) : -1;
    renderSparkline(root, { values: course.spark, selectedSlot: at < 0 ? undefined : at });
    const svg = root.firstElementChild;
    if (svg) {
        svg.removeAttribute('aria-hidden');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', `Percent taken by slot: ${course.spark.map(value => value === null ? 'no count' : `${value}%`).join(', ')}`);
        svg.querySelector('.tick')?.setAttribute('data-you', '');
        if (options.watching) svg.querySelector('.end')?.remove();
    } else if (placeholder) root.append(element('span', '—', 'meta'));
    return root;
}

export const normalizeCourseText = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();

function professorMatch(course: ListCourse, query: string) {
    const match = normalizeCourseText(query ?? '');
    if (!match || normalizeCourseText(`${course.code} ${course.title}`).includes(match)) return;
    const matches = [...new Set(course.instructors.flatMap(name => name.split(',').map(part => part.trim())))]
        .filter(name => normalizeCourseText(name).includes(match));
    if (!matches.length) return;
    const note = element('span', 'Taught by ', 'meta prof-match');
    note.title = matches.join(', ');
    matches.forEach((name, index) => note.append(index ? ', ' : '', element('mark', name)));
    return note;
}

function courseRow(course: ListCourse, options: ListOptions, live: string, closed: boolean) {
    const { watch, watching, term, priorities, state, signal } = options;
    const watchDetails = watching && watch.details(course.code);
    const watched = watchDetails ? watchDetails.sections.toSorted(compareSections).join(', ') : '';
    const sections = course.sections.map(([code, type, enrolled, capacity]) => ({ code, type, enrolled, capacity }));
    const open = sections.filter(section => section.enrolled < section.capacity).length;
    const count = `${number(open)} of ${number(sections.length)} open`;
    const bars = element('span');
    bars.append(renderSectionBars(sections), element('span', count, 'meta watch-sections'));
    const timing = state.slots[course.fullBy] ? slotLabel(state.slots[course.fullBy]) : 'Never full';
    const remove = watching ? textButton('×', 'star hit') : renderPageWatchToggle(watch, course.code, signal, '');
    if (watching) {
        remove.setAttribute('aria-label', `Stop watching ${course.code}${watchDetails && watchDetails.count > 1
            ? ` (${number(watchDetails.count)} watches)` : ''}`);
        remove.addEventListener('click', () => void watch.remove(course.code));
    }

    const phone = element('div');
    const line = element('div', '', 'phone-line');
    const seats = element('span', '', 'num phone-seats');
    seats.append(seatsLabel(course, options));
    line.append(personalSlot(course, options, true), seats);
    const lower = element('div', '', 'phone-line');
    const cluster = element('span', '', 'cluster');
    if (watched) {
        const label = element('span', `Watching ${watched}`, 'meta watched-inline');
        label.title = label.textContent;
        cluster.append(label);
    }
    if (sections.length <= 12) cluster.append(renderSectionBars(sections));
    cluster.append(element('span', count, 'meta'));
    if (state.termState !== 'before') cluster.append(trend(course, options, false));
    if (live && course.seatsLeftDelta) {
        cluster.append(element('span', `${deltaText(course.seatsLeftDelta)} ${Math.abs(course.seatsLeftDelta) === 1 ? 'seat' : 'seats'} left in ${live.slice(3)}`, 'meta list-delta'));
    }
    if (closed) cluster.append(element('span', course.fullBy < 0 ? timing : `Full by ${timing}`, 'meta'));
    lower.append(cluster);
    phone.append(line, lower);
    const watchLabel = element('span', watched || 'All', watched ? '' : 'meta');
    if (watched) watchLabel.title = `Sections ${watched}`;

    const row = renderCourseTableRow({
        code: course.code, title: course.title, href: `/courses/${term}/${encodeURIComponent(courseToSlug(course.code))}/`,
    }, [
        ...watching ? [{ content: watchLabel, className: 'watching-c' }] : [],
        ...priorities ? [{ content: personalSlot(course, options, false), className: 'verdict-c' }] : [],
        { content: seatsLabel(course, options), numeric: true, className: 'seats' },
        ...live ? [{ content: deltaText(course.seatsLeftDelta), numeric: true, className: 'gain meta' }] : [],
        { content: bars, className: 'secs' },
        ...state.termState !== 'before' ? [{ content: trend(course, options), className: 'hist' }] : [],
        ...closed ? [{ content: timing, className: 'timing meta' }] : [],
        { content: remove, numeric: true, className: 'watch' },
        { content: phone, className: 'phone-only phone-detail' },
    ]);
    row.dataset.courseRow = course.code;
    row.querySelector('a').title = course.title;
    row.querySelector<HTMLElement>('.course-name').title = course.title;
    const match = professorMatch(course, options.query);
    if (match) row.cells[0].append(match);
    const notes = options.notes?.(course) ?? [];
    if (notes.length) row.cells[0].append(element('span', notes.join(' · '), 'meta watch-note'));
    return row;
}

export function renderCourseList(options: ListOptions) {
    const { groups, watching, state, priorities, sort, direction, onSort } = options;
    const live = state.termState === 'live' ? inSlot(state) : '';
    const closed = state.termState === 'ended';
    const columns: (readonly [string, string, Column?])[] = [
        ['Course', 'course-col', 'code'],
        ...watching ? [['Watching', 'watching-c', 'watching'] as const] : [],
        ...priorities ? [['At your slot', 'verdict-c', 'slot'] as const] : [],
        ['Seats left', 'num seats', 'left'],
        ...live ? [[live, 'num gain', 'gain'] as const] : [],
        ['Sections', 'secs', 'sections'],
        ...state.termState !== 'before' ? [['Seats taken', 'hist', 'trend'] as const] : [],
        ...closed ? [['Full by', 'timing', 'gain'] as const] : [],
        ['Watch', 'num watch', 'watch'], ['Summary', 'phone-only'],
    ];
    const table = gridTable(watching ? 'Watched courses' : 'Course results', columns.map(([label, style]) => [label, style]), `list${watching ? ' watch-list' : ''}`);
    table.setAttribute('role', 'table');
    table.tHead.setAttribute('role', 'rowgroup');
    table.tHead.rows[0].setAttribute('role', 'row');
    for (const [index, [label, , key]] of columns.entries()) {
        const header = table.tHead.rows[0].cells[index];
        header.setAttribute('role', 'columnheader');
        if (key && sort === key) header.setAttribute('aria-sort', direction);
        if (!key || !onSort) continue;
        const control = textButton('', 'sort-header');
        control.dataset.courseSort = key;
        const caption = element('span', label, 'sort-label');
        const arrow = element('span', '↑', 'sort-arrow');
        arrow.setAttribute('aria-hidden', 'true');
        caption.append(arrow);
        control.append(caption);
        control.addEventListener('click', () => onSort(key, label));
        header.replaceChildren(control);
    }
    for (const group of groups) {
        const body = table.createTBody();
        body.setAttribute('role', 'rowgroup');
        if (group.department) {
            const heading = body.insertRow();
            heading.className = 'dept-row';
            const size = `${number(group.count)} ${group.count === 1 ? 'course' : 'courses'}`;
            const meta = state.termState === 'before' ? size : `${number(group.full)} of ${size} full`;
            const cell = element('th', `${departmentName(group.department)}, ${meta}`);
            cell.colSpan = columns.length;
            cell.scope = 'rowgroup';
            heading.append(cell);
        }
        for (const course of group.rows) {
            const row = options.rows?.get(course.code) ?? courseRow(course, options, live, closed);
            options.rows?.set(course.code, row);
            row.setAttribute('role', 'row');
            row.cells[0].setAttribute('role', 'rowheader');
            for (const cell of Array.from(row.cells).slice(1)) cell.setAttribute('role', 'cell');
            body.append(row);
        }
    }
    return table;
}

export function listLegend(options: Pick<ListOptions, 'groups' | 'state' | 'priorities' | 'watching'>) {
    const { groups, state, priorities, watching } = options;
    const rows = groups.flatMap(group => group.rows);
    const legend = element('p', '', 'legend meta');
    const add = (text: string, className = '') => legend.append(legend.childElementCount ? ' ' : '', element('span', text, className));
    add('Each bar fills as seats are taken in a section.', 'section-bars-key');
    const live = state.termState === 'live' && inSlot(state);
    if (live) add(`${live} shows how seats left changed since that slot opened.`, 'desktop-only');
    if (state.termState !== 'before' && rows.some(row => row.spark.some(value => value !== null))) {
        add(watching ? (priorities ? 'Seats taken lines mark your slot in yellow.' : 'Lines show seats taken by slot.')
            : `Seats taken lines tick each registration slot. The dot marks ${live ? 'the latest update' : 'the last slot'}.${priorities ? ' Yellow marks your slot.' : ''}`);
    }
    if (rows.some(row => row.registration?.overridden)) add('★ marks a slot you set.');
    if (state.termState !== 'before' && rows.some(row => !row.spark.some(value => value !== null))) {
        add('Dash means no seat history.', 'desktop-only');
    }
    return legend;
}

export function listForecastSource(forecast: Forecast) {
    const notes = Object.entries(forecast.thresholds).flatMap(([round, cuts]) => Array.isArray(cuts)
        ? [`Priority ${round} uses ${Math.round(cuts[0] * 100)}% for Likely open${cuts[1] === null
            ? '' : ` and ${Math.round(cuts[1] * 100)}% for Likely full`}.`] : []);
    const source = element('div', '', 'forecast-provenance forecast-source');
    const details = disclosure('How the forecast works', 'forecast-explanation', element('p', notes.join(' '), 'meta'));
    details.id = 'forecast-explanation';
    const stamp = element('a', forecastTimestampText(forecast), 'action');
    stamp.href = '#forecast-explanation';
    stamp.addEventListener('click', () => { details.open = true; });
    const date = element('p', '', 'meta');
    date.append(stamp);
    source.append(date, details);
    return source;
}
