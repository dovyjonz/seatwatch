import { formatNumber } from '../model/format.mjs';
import { heatmapFillTone } from '../model/heatmap.mjs';
import { appendInstructors, sentences } from './courseMarkup';
import { chevron, textButton } from './controls';

type Observation = {
    label: string; fill: number | null; unavailableReason?: string;
};
type HeatmapRow = {
    section: string;
    professor: string;
    enrolled: number | null;
    capacity: number;
    status: Node;
    statusValue: number | null;
    timing: string;
    timingValue: number | null;
    observations: readonly Observation[];
    removed?: boolean;
    removalNote?: string;
};
type SortKey = 'section' | 'professor' | 'enrolled' | 'statusValue' | 'timingValue';
type Sort = { key: SortKey; ascending: boolean };
type Options = {
    label: string;
    groups: readonly { label: string; rows: readonly HeatmapRow[] }[];
    columns: readonly { label: string; count: string; answer: string }[];
    slotColumnCount: number;
    compact: boolean;
    footerLabel: string;
    timingHeading: string;
    activeColumn?: number;
    readerColumn?: number;
    watch?: (section: string) => HTMLButtonElement | undefined;
    /** Opens a section's graph from its code. */
    openGraph?(section: string, group: string): void;
    removals?: readonly string[];
    onSelect?(index: number): void;
    sort?: Sort;
    onSort?(sort: Sort): void;
    expandedGroups?: Set<string>;
    initialMessage?: string;
    comparison?(index: number): string;
};

let instructorId = 0;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

/** Sections by slot's table or matrix, with the same leading columns in both views. */
export function renderSlotHeatmap({ label, groups, columns, slotColumnCount, compact, footerLabel, timingHeading, activeColumn = 0,
    readerColumn, watch, openGraph, removals, onSelect, sort = { key: 'section', ascending: true }, onSort,
    expandedGroups = new Set(), initialMessage = 'No section history recorded.', comparison }: Options) {
    const matrix = columns.length > 0;
    const showProfessor = !compact;
    const showCounts = !matrix || !compact;
    const unusedColumns = slotColumnCount - columns.length;
    const region = element('div');
    const scroller = element('div', 'heat-scroll');
    scroller.setAttribute('role', 'region');
    scroller.setAttribute('aria-label', label);
    scroller.tabIndex = 0;
    const table = element('table', `grid-table section-list${matrix ? ' heat heat-every' : ''}${compact ? ' section-list-compact' : ''}`);
    table.setAttribute('aria-label', label);


    const colgroup = element('colgroup');
    const columnClasses = ['section-code heat-code', ...(showProfessor ? ['heat-prof'] : []), ...(showCounts ? ['section-seats heat-seats', 'section-status heat-status', 'section-history heat-timing', ...(watch ? ['section-watch'] : [])] : [])];
    for (const className of columnClasses) colgroup.append(element('col', className));
    if (matrix) {
        const slots = element('col', 'heat-slot');
        slots.span = columns.length;
        colgroup.append(slots);
    }
    // The empty tracks reserve the same grid when a view has fewer slot columns.
    if (unusedColumns) {
        const unused = element('col', 'heat-slot heat-slot-unused');
        unused.span = unusedColumns;
        colgroup.append(unused);
    }
    table.append(colgroup);
    const colSpan = columnClasses.length + slotColumnCount;
    function appendUnused(row: HTMLTableRowElement, tag: 'th' | 'td') {
        if (!unusedColumns) return;
        const cell = element(tag, 'heat-slot-unused');
        cell.colSpan = unusedColumns;
        cell.setAttribute('aria-hidden', 'true');
        row.append(cell);
    }
    const headers = table.createTHead().insertRow();
    const leadColumns = [
        { title: 'Section', className: 'heat-code', key: 'section' },
        { title: 'Professor', className: 'heat-prof fill', key: 'professor' },
        { title: 'Seats', className: 'num heat-seats', key: 'enrolled' },
        { title: 'Status', className: 'heat-status', key: 'statusValue' },
        { title: timingHeading, className: 'num heat-timing', key: 'timingValue' },
    ] as const;
    const visibleColumns = leadColumns.slice(0, showCounts ? undefined : 1).filter(({ key }) => showProfessor || key !== 'professor');

    if (!visibleColumns.some(column => column.key === sort.key)) sort = { key: 'section', ascending: true };

    const readout = element('p', 'meta heat-readout');
    readout.setAttribute('role', 'status');
    function select(index: number) {
        activeColumn = index;
        for (const cell of table.querySelectorAll<HTMLTableCellElement>('[data-column]')) {
            const active = Number(cell.dataset.column) === index;
            cell.toggleAttribute('data-active', active);
            if (cell.scope === 'col') cell.querySelector('button')?.setAttribute('aria-pressed', String(active));
        }
        const missing = groups.flatMap(group => group.rows)
            .filter(row => !row.removed && row.observations[index]?.unavailableReason)
            .reduce((reasons, row) => {
                const reason = row.observations[index].unavailableReason;
                reasons.set(reason, [...(reasons.get(reason) ?? []), row.section]);
                return reasons;
            }, new Map<string, string[]>());
        readout.textContent = sentences(columns[index]?.answer, comparison?.(index),
            ...[...missing].filter(([reason]) => !columns[index]?.answer.includes(reason))
                .map(([reason, sections]) => `${sections.join(', ')}: ${reason}`));
    }

    const sections: { body: HTMLTableSectionElement; rows: { node: HTMLTableRowElement; names: HTMLTableRowElement | null; data: HeatmapRow }[];
        refresh(): void }[] = [];
    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const announcements = element('p', 'sr-only');
    announcements.setAttribute('role', 'status');
    function applySort(announce: boolean) {
        for (const header of headers.cells) {
            if (header.dataset.sortKey === sort.key) header.setAttribute('aria-sort', sort.ascending ? 'ascending' : 'descending');
            else header.removeAttribute('aria-sort');
        }
        for (const group of sections) {
            group.rows.sort((a, b) => {
                if (Boolean(a.data.removed) !== Boolean(b.data.removed)) return Number(Boolean(a.data.removed)) - Number(Boolean(b.data.removed));
                const left = a.data[sort.key];
                const right = b.data[sort.key];
                if (left === null || right === null) return Number(left === null) - Number(right === null);
                const order = typeof left === 'string' ? collator.compare(left, String(right)) : left - Number(right);
                return sort.ascending ? order : -order;
            });
            for (const row of group.rows) {
                group.body.append(row.node);
                if (row.names) group.body.append(row.names);
            }
            group.refresh();
        }
        if (announce) {
            const title = leadColumns.find(col => col.key === sort.key).title;
            const count = sections.reduce((sum, group) => sum + group.rows.length, 0);
            announcements.textContent = `Sorted by ${title}, ${sort.ascending ? 'ascending' : 'descending'}, ${count} rows`;
        }
    }
    for (const { title, className, key } of visibleColumns) {
        const cell = element('th', className);
        cell.scope = 'col';
        cell.dataset.sortKey = key;
        const button = textButton('', 'sort-header hit');
        button.setAttribute('aria-description', 'Sortable');
        const label = element('span', 'sort-label', title);
        const arrow = element('span', 'sort-arrow', '↑');
        arrow.setAttribute('aria-hidden', 'true');
        label.append(arrow);
        button.append(label);
        button.addEventListener('click', () => {
            sort = { key, ascending: sort.key !== key || !sort.ascending };
            applySort(true);
            onSort?.(sort);
        });
        cell.append(button);
        headers.append(cell);
    }
    if (watch && showCounts) {
        const cell = element('th', 'section-watch');
        cell.scope = 'col';
        cell.append(element('span', 'sr-only', 'Watch'));
        headers.append(cell);
    }
    for (const [index, column] of columns.entries()) {
        const cell = element('th', 'heat-cell');
        cell.scope = 'col';
        cell.dataset.column = String(index);
        if (readerColumn === index) {
            cell.dataset.you = '';
            cell.classList.add('highlight');
        }
        const button = textButton(column.label, 'hit');
        button.addEventListener('click', () => { select(index); onSelect?.(index); });
        cell.append(button);
        headers.append(cell);
    }
    appendUnused(headers, 'th');

    for (const group of groups) {
        const body = table.createTBody();
        const groupRow = body.insertRow();
        groupRow.className = 'heat-group';
        const groupLabel = element('th');
        groupLabel.scope = 'rowgroup';
        groupLabel.colSpan = colSpan;
        groupLabel.append(element('span', '', group.label));
        groupRow.append(groupLabel);
        const rows = group.rows.toSorted((a, b) => collator.compare(a.section, b.section)).map(data => {
            const row = body.insertRow();
            const code = element('th', 'heat-code', data.section);
            code.scope = 'row';
            if (data.removed) {
                code.replaceChildren(element('s', '', data.section));
                row.dataset.removed = '';
            } else if (openGraph && data.capacity) {
                const open = textButton(data.section, 'tbtn hit action');
                open.title = 'View graph';
                open.addEventListener('click', () => openGraph(data.section, group.label));
                code.replaceChildren(open);
            }

            row.append(code);
            const professors = data.professor.split(',').map(name => name.trim()).filter(Boolean);
            const wideNames = !data.removed && (compact || professors.length > 2 || data.professor.length > 72);
            const names = wideNames || (compact && !showCounts && data.removed) ? body.insertRow() : null;
            const text = element('span', 'section-instructors-line');
            if (data.removed) text.textContent = compact ? data.removalNote : '—';
            else appendInstructors(text, professors.length ? professors : ['Professor not assigned']);
            if (names) {
                row.classList.add('row-lead');
                names.className = 'section-instructors row-continuation';
                names.setAttribute('aria-hidden', 'true');
                names.toggleAttribute('data-removed', Boolean(data.removed));
                const cell = names.insertCell();
                cell.className = 'meta';
                cell.colSpan = colSpan;
                text.id = `section-instructors-${++instructorId}`;
                code.setAttribute('aria-describedby', text.id);
                cell.append(text);
            }
            if (showProfessor) {
                const instructor = element('td', 'heat-prof');
                if (!names) instructor.append(text);
                row.append(instructor);
            }
            if (showCounts) {
                const count = element('td', 'num heat-seats');
                if (data.enrolled === null) count.textContent = '—';
                else {
                    const bar = element('span', 'taken-bar');
                    const fill = element('b');
                    bar.setAttribute('aria-hidden', 'true');
                    bar.style.setProperty('--share', `${data.capacity ? Math.min(100, 100 * data.enrolled / data.capacity) : 0}%`);
                    bar.append(fill);
                    count.append(bar, `${formatNumber(data.enrolled)}/${formatNumber(data.capacity)}`);
                }
                const status = element('td', 'heat-status');
                status.append(data.status);
                const timing = element('td', 'num heat-timing', data.timing);
                row.append(count, status, timing);
                if (watch) {
                    const cell = element('td', 'section-watch');
                    const toggle = watch(data.section);
                    if (toggle) cell.append(toggle);
                    row.append(cell);
                }
            }
            for (const [index] of columns.entries()) {
                const observation = data.observations[index];
                const cell = element('td', 'heat-cell', observation?.label ?? '—');
                cell.dataset.column = String(index);
                if (observation?.fill != null) {
                    const { share, inverse } = heatmapFillTone(observation.fill);
                    cell.style.setProperty('--cell-bg', `color-mix(in oklch, var(--ink) ${share}%, var(--paper))`);
                    cell.style.setProperty('--cell-ink', inverse ? 'var(--paper)' : 'var(--ink)');
                }
                row.append(cell);
            }
            appendUnused(row, 'td');
            return { node: row, names, data };
        });

        const shown = rows.length > 6 ? 5 : rows.length;
        if (shown === rows.length) {
            sections.push({ body, rows, refresh() {} });
            continue;
        }
        const disclosure = body.insertRow();
        disclosure.className = 'section-more';
        const cell = disclosure.insertCell();
        cell.colSpan = colSpan;
        const more = textButton('', 'tbtn hit');
        const moreLabel = document.createTextNode('');
        more.append(moreLabel, chevron());
        let expanded = expandedGroups.has(group.label);
        function refresh() {
            rows[shown].node.before(disclosure);
            for (const [index, { node, names }] of rows.entries()) {
                node.hidden = !expanded && index >= shown;
                if (names) names.hidden = node.hidden;
            }
            moreLabel.data = expanded ? `Show fewer ${group.label.toLowerCase()}`
                : `${rows.length - shown} more ${group.label.toLowerCase()}`;
            more.setAttribute('aria-expanded', String(expanded));
        }
        more.addEventListener('click', () => {
            expanded = !expanded;
            if (expanded) expandedGroups.add(group.label);
            else expandedGroups.delete(group.label);
            refresh();
        });
        cell.append(more);
        sections.push({ body, rows, refresh });
        refresh();
    }
    if (!groups.length) {
        const message = table.createTBody().insertRow().insertCell();
        message.colSpan = colSpan;
        message.textContent = initialMessage;
    }
    if (matrix) {
        const footer = table.createTFoot().insertRow();
        const lead = element('th', 'heat-code', footerLabel);
        lead.scope = 'row';
        footer.append(lead);
        for (const className of columnClasses.slice(1)) footer.append(element('td', className));
        for (const [index, column] of columns.entries()) {
            const cell = element('td', 'heat-cell', column.count);
            cell.dataset.column = String(index);
            footer.append(cell);
        }
        appendUnused(footer, 'td');
        select(activeColumn);
    }
    scroller.append(table);
    region.append(scroller);
    if (matrix) region.prepend(readout);
    if (removals?.length) {
        const list = element('ul', 'heat-removals meta');
        for (const removal of removals) list.append(element('li', '', removal));
        region.append(list);
    }
    applySort(false);
    region.append(announcements);
    function revealActiveColumn() {
        if (!compact || !matrix) return;
        const selected = headers.querySelector<HTMLElement>('th[data-active]');
        if (!selected) return;
        const start = headers.cells[0].getBoundingClientRect().right;
        const end = scroller.getBoundingClientRect().right;
        const slot = selected.getBoundingClientRect();
        if (slot.left < start) scroller.scrollLeft += slot.left - start;
        else if (slot.right > end) {
            // Whole columns only, so no heading starts half hidden behind the section code.
            scroller.scrollLeft = Math.ceil((scroller.scrollLeft + slot.right - end) / slot.width) * slot.width;
        }
    }
    return { element: region, revealActiveColumn };
}
