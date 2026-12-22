import { changeKind, loadChangeKinds, saveChangeKinds } from '../model/changeFilter.mjs';
import { changeDay, changeRange, changeRangeCaption, sameChangeDay } from '../model/changeTime.mjs';
import { overviewRows } from '../model/eventText.mjs';
import { formatDelta, formatNumber, formatTime } from '../model/format.mjs';
import { recapMilestones, slotLabel, toInstant } from '../model/slots.mjs';
import { courseToSlug } from '../model/urlSlugs.mjs';
import { textButton } from './controls';
import { compareDepartments, deltaText, inSlot, type SlotState, type Summary } from './courseList';
import { disclosure, element, gridTable, pageSection, tab, tableRow } from './sectionLayout';

const number = formatNumber;
const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
});
const day = (time: string) => date.format(toInstant(time)).replace(',', '');

export function slotRecap(summary: Summary, state: SlotState) {
    const first = state.slots[0];
    const section = pageSection('slots-so-far', 'Slots so far');
    if (state.termState === 'before') {
        section.append(element('p', first ? `Starts ${day(first.time)} ${formatTime(first.time)}.` : 'The registration opening time isn’t available.'));
        return section;
    }
    const milestones = recapMilestones(state.milestones);
    const rows = new Map<number, { seatsLeftDelta?: number; filled: number }>(
        summary.slotRecap.map(row => [row.slotIndex, row]),
    );
    const table = gridTable('Slots so far', [['Slot'], ['Seats left change', 'num'], ['Sections filled', 'num']], 'recap-table slot-recap');
    const body = table.createTBody();
    const ended = state.termState === 'ended';
    const missing = [];
    for (const [index, milestone] of milestones.entries()) {
        const recap = rows.get(index);
        if (!recap && !(ended && milestone.kind === 'deadline')) continue;
        if (!recap) missing.push(milestone.label);
        const label = element('span', slotLabel(milestone));
        if (!ended && milestone === state.milestones[state.buildMilestoneIndex]) {
            const active = element('span', label.textContent, 'recap-current');
            active.setAttribute('aria-current', 'step');
            active.dataset.now = '';
            label.replaceChildren(active, ' ', element('span', 'so far', 'meta'));
        }
        tableRow(body, label, [deltaText(recap?.seatsLeftDelta), recap ? number(recap.filled) : '—']);
    }
    const caption = ended ? 'Registration closed.' + (missing.length ? ` No seat counts were recorded at ${missing.join(', ')}.` : '')
        : first ? `Since registration opened on ${day(first.time)}.` : 'No slot activity recorded yet.';
    section.append(element('p', caption, 'meta section-caption'));
    if (body.rows.length) section.append(table);
    else if (!ended && first) section.append(element('p', 'No slot activity recorded yet.'));
    return section;
}

const kinds = [
    ['seatsTaken', 'Seats taken'], ['seatsReleased', 'Seats released'], ['filled', 'Filled'],
    ['seatsAdded', 'Seats added'], ['seatsCut', 'Seats cut'], ['sectionAdded', 'Section added'],
    ['sectionRemoved', 'Section removed'], ['newProfessor', 'New professor'], ['professorAssigned', 'Professor assigned'],
];

export function sectionChanges(summary: Summary, state: SlotState, term: string) {
    const { start, end } = summary.dayWindow;
    const before = state.termState === 'before';
    const timestamps = (summary.timestamps as string[]).map(time => new Date(toInstant(time)).toISOString());
    const published = summary.semesterHistory.timestamps[0];
    const milestones = recapMilestones(state.milestones);
    const inWindow = (index: number) => {
        const time = toInstant(timestamps[index]);
        return time >= toInstant(start) && time <= Math.min(toInstant(end), state.now) && (!published || time > toInstant(published));
    };
    const activity = summary.seatMovements.filter(row => inWindow(row.t)).map(row => ({
        ...row, description: row.kind === 'filled' ? 'Section filled' : row.kind === 'seatsTaken' ? 'Seats taken' : 'Seats released',
        delta: deltaText(row.seatsLeftDelta),
    }));
    const structural = summary.recentEvents.flatMap(event => {
        if (!inWindow(event.t) || event.kind === 'filled') return [];
        const group = overviewRows([event], {
            timestamps, now: state.now, termState: state.termState, sectionTypeNames: summary.sectionTypeNames,
        })[0];
        return (group?.rows ?? []).map(row => ({
            t: event.t, slotIndex: milestones.findLastIndex(slot => toInstant(slot.time) < toInstant(timestamps[event.t])),
            course: row.course, section: row.section, kind: changeKind(event), description: row.text,
            delta: row.value ? row.value + (row.suffix ?? '') : '—',
        }));
    });
    const entries = [...activity, ...structural].sort((a, b) => b.t - a.t);
    const previous = summary.previousSeenAt;
    const today = entries.length > 0 && entries.every(({ t }) => previous[t]
        && !changeRange(timestamps[t], previous[t]) && sameChangeDay(timestamps[t], state.now));
    const title = today ? 'Section changes today' : 'Latest section changes';
    const section = pageSection('changes', title);
    if (!entries.length) {
        section.append(element('p', summary.snapshotCount === 1 && published
            ? `No changes since the timetable was published on ${changeDay(published)}.`
            : 'No section changes in this period.'));
        return section;
    }
    const chosen = new Set(loadChangeKinds(localStorage, true));
    const filters = element('div', '', 'cluster change-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Show change kinds');
    filters.append(element('span', 'Show', 'meta'));
    const body = element('div');
    const expanded = new Set<string>();
    function draw() {
        const selected = entries.filter(row => before || !row.kind || chosen.has(row.kind));
        if (!selected.length) {
            body.replaceChildren(element('p', 'No section changes match.'));
            return;
        }
        const table = gridTable(title, [
            ['When found', 'activity-time'], ['Course and section'], ['Change', 'activity-change'], ['Seats left change', 'num activity-seats'],
        ], 'activity-table');
        const groups = new Map<number, typeof selected>();
        for (const row of selected) {
            const group = groups.get(row.slotIndex);
            if (group) group.push(row);
            else groups.set(row.slotIndex, [row]);
        }
        for (const [index, rows] of groups) {
            const group = table.createTBody();
            const label = milestones[index] ? slotLabel(milestones[index]) : `before ${state.slots[0]?.round ?? 'registration'}`;
            const add = (entry: typeof entries[number], extra = false) => {
                const found = timestamps[entry.t];
                const range = changeRange(found, previous[entry.t]);
                const time = element('time', range ?? formatTime(found));
                time.dateTime = timestamps[entry.t];
                const link = element('a', entry.course, 'hit');
                const anchor = entry.section ? `#changes-${encodeURIComponent(entry.section)}` : '';
                link.href = `/courses/${term}/${encodeURIComponent(courseToSlug(entry.course))}/${anchor}`;
                if (entry.section) link.append(' ', element('span', entry.section, 'meta'));
                const row = tableRow(group, time, [link, entry.description, entry.delta], false);
                row.cells[0].className = 'activity-time meta';
                row.cells[2].className = 'meta';
                row.cells[3].className = 'num';
                if (extra) row.className = 'activity-extra';
            };
            rows.slice(0, 5).forEach(entry => add(entry));
            if (rows.length > 5) {
                const detail = disclosure(`${number(rows.length - 5)} more in ${label}`, 'activity-more');
                detail.open = expanded.has(label);
                detail.addEventListener('toggle', () => {
                    if (detail.open) expanded.add(label);
                    else expanded.delete(label);
                });
                const cell = group.insertRow().insertCell();
                cell.colSpan = 4;
                cell.append(detail);
                rows.slice(5).forEach(entry => add(entry, true));
            }
        }
        const captions = [...new Set(selected.map(({ t }) => t))]
            .filter(t => changeRange(timestamps[t], previous[t]))
            .map(t => element('p', changeRangeCaption(timestamps[t], previous[t]), 'meta'));
        if (!before) captions.push(element('p', 'Each slot shows the net change, so a seat dropped and retaken in the same slot isn’t shown.', 'meta'));
        body.replaceChildren(...captions, table);
    }
    for (const [kind, label] of kinds) {
        const count = entries.filter(row => row.kind === kind).length;
        if (!count) continue;
        const control = tab(`${label} ${number(count)}`, chosen.has(kind));
        control.dataset.activityKind = kind;
        control.addEventListener('click', () => {
            if (chosen.has(kind)) chosen.delete(kind);
            else chosen.add(kind);
            control.setAttribute('aria-pressed', String(chosen.has(kind)));
            saveChangeKinds(localStorage, [...chosen], true);
            draw();
        });
        filters.append(control);
    }
    if (!before && filters.childElementCount > 1) section.append(filters);
    section.append(body);
    draw();
    return section;
}

export function departmentActivity(summary: Summary, state: SlotState, term: string) {
    type Totals = { capacity: number; enrolled: number; left: number; fullSections: number; seatsLeftDelta?: number };
    const live = state.termState === 'live' && inSlot(state);
    const columns: [string, string?][] = [
        ['Department', 'dept-name'], ['', 'recap-bar'], ['% taken', 'num dept-rate'], ['Full', 'num dept-full'],
        ['Seats left', 'num dept-left'], ...live ? [[live, 'num dept-gain'] as [string, string]] : [],
    ];
    const table = gridTable('Department activity', columns, 'recap-table dept-table');
    table.tHead.rows[0].cells[1].append(element('span', 'Seats taken bar', 'sr-only'));
    const body = table.createTBody();
    const departments = Object.entries(summary.departments as Record<string, Omit<Totals, 'left'>>)
        .map(([code, totals]): [string, Totals] => [code, { ...totals, left: seatsLeft(summary, code) }]);
    const all: Totals = { ...summary.totals, left: seatsLeft(summary), seatsLeftDelta: summary.slotRecap.at(-1)?.seatsLeftDelta };
    let sorted = 0;
    let ascending = true;
    const percent = (totals: Totals) => totals.capacity ? 100 * totals.enrolled / totals.capacity : 0;
    function value(code: string, totals: Totals, column: number) {
        return [code, null, percent(totals), totals.fullSections,
            totals.left, totals.seatsLeftDelta][column];
    }
    function render() {
        body.replaceChildren();
        departments.sort(([a, first], [b, second]) => {
            const left = value(a, first, sorted);
            const right = value(b, second, sorted);
            if (left == null || right == null) return Number(left == null) - Number(right == null) || compareDepartments(a, b);
            return (ascending ? 1 : -1) * (typeof left === 'number' && typeof right === 'number'
                ? left - right : compareDepartments(a, b)) || compareDepartments(a, b);
        });
        for (const [code, totals] of [['All', all] as const, ...departments]) {
            const link = element('a', code, 'hit');
            link.title = link.textContent;
            link.href = `/semesters/${term}/courses/${code === 'All' ? '' : `?d=${encodeURIComponent(code)}`}`;
            const bar = element('i');
            const share = `${Math.round(percent(totals))}%`;
            bar.style.setProperty('--share', `${Math.min(100, Math.round(percent(totals)))}%`);
            const row = tableRow(body, link, [bar, share, number(totals.fullSections),
                number(totals.left), ...live ? [deltaText(totals.seatsLeftDelta)] : []]);
            row.cells[1].className = 'recap-bar';
            row.cells[1].setAttribute('aria-hidden', 'true');
        }
    }
    for (const [index, [label]] of columns.entries()) {
        if (!label) continue;
        const header = table.tHead.rows[0].cells[index];
        const button = textButton('', 'sort-header hit');
        const caption = element('span', label, 'sort-label');
        const arrow = element('span', '↑', 'sort-arrow');
        arrow.setAttribute('aria-hidden', 'true');
        caption.append(arrow);
        button.append(caption);
        header.replaceChildren(button);
        if (!index) header.setAttribute('aria-sort', 'ascending');
        button.addEventListener('click', () => {
            ascending = sorted !== index || !ascending;
            sorted = index;
            table.querySelector('[aria-sort]')?.removeAttribute('aria-sort');
            const direction = ascending ? 'ascending' : 'descending';
            header.setAttribute('aria-sort', direction);
            render();
            document.getElementById('status').textContent = `Sorted by ${label}, ${direction}.`;
        });
    }
    render();
    const detail = disclosure('Department activity', 'dept-detail', table);
    if (live) detail.append(element('p', `${live} shows how seats left changed since that slot opened.`, 'meta legend'));
    return detail;
}

/** Seats left summed over courses, so an over-enrolled course doesn't hide seats in another. */
export function seatsLeft(summary: Summary, department?: string) {
    let left = 0;
    for (const course of Object.values(summary.courses as Record<string, { department: string; left: number }>)) {
        if (!department || course.department === department) left += course.left;
    }
    return left;
}

export function seatsCaption(
    totals: { capacity: number; enrolled: number; left: number; fullSections: number; sections: number; seatsLeftDelta?: number },
    state: SlotState,
) {
    const { capacity, enrolled, left, fullSections, sections, seatsLeftDelta } = totals;
    const before = state.termState === 'before';
    const parts = [];
    if (capacity) parts.push(`${number(left)} of ${number(capacity)} seats left`
        + (before && !enrolled ? '' : ` (${Math.round(100 * enrolled / capacity)}% taken)`));
    if (sections && (!before || fullSections)) parts.push(`${number(fullSections)} of ${number(sections)} ${sections === 1 ? 'section' : 'sections'} full`);
    const live = state.termState === 'live' && inSlot(state);
    if (live && seatsLeftDelta) parts.push(`${formatDelta(seatsLeftDelta)} ${Math.abs(seatsLeftDelta) === 1 ? 'seat' : 'seats'} left in ${live.slice(3)}`);
    return parts.length ? parts.join(', ') + '.' : '';
}
