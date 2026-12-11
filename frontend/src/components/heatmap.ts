import { renderChips } from './chips';
import { formatNumber } from '../model/format.mjs';
import { buildHeatmapTerm, defaultHeatmapColumn, otherTermSummary } from '../model/heatmap.mjs';
import { getSlotState, slotLabel } from '../model/slots.mjs';
import { enhanceTable, keepSort, tableName } from './table';

type Slot = ReturnType<typeof getSlotState>['milestones'][number];
/** Terms run from the previous to the current one. A term without the course has no data. */
export type HeatmapTerm = { name: string; slots: Slot[]; data: ReturnType<typeof buildHeatmapTerm> | null };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
}

function legend(items: [string, string][], className = '') {
    const list = element('ul', '', `heat-legend ${className}`);
    list.setAttribute('role', 'list');
    for (const [label, swatch] of items) {
        const item = element('li');
        item.append(element('span', '', `heat-swatch ${swatch}`), label);
        list.append(item);
    }
    return list;
}

export function renderHeatmap(state: ReturnType<typeof getSlotState>, terms: HeatmapTerm[], selectedSlot: string | null) {
    const { slots } = terms.at(-1);
    if (!slots.length) return;
    const placeholder = 'Hover a marked cell for the event.';
    let termIndex = terms.length - 1;
    let selected = slotLabel(slots[defaultHeatmapColumn(state, selectedSlot)]);
    let table: HTMLTableElement;

    const block = element('section', '', 'course-heatmap');
    block.id = 'course-heatmap';
    block.setAttribute('aria-labelledby', 'heat-title');
    const heading = element('div', '', 'h2');
    const title = element('h2', 'Seats left at each slot');
    title.id = 'heat-title';
    heading.append(title);

    const switcher = element('div', '', 'seg');
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', 'Heatmap term');
    const buttons = terms.map(({ name }, index) => {
        const button = element('button', name, 'btn');
        button.type = 'button';
        button.addEventListener('click', () => {
            if (index === termIndex) return;
            termIndex = index;
            drawTable();
        });
        return button;
    });
    if (terms.length > 1) {
        switcher.append(...buttons);
        heading.append(switcher);
    }

    const layout = element('div', '', 'heat-layout');
    const main = element('div', '', 'heat-main');
    const tableSpace = element('div');
    const summary = element('p', '', 'heat-other-term mute');
    main.append(tableSpace, summary);
    const panel = element('div', '', 'heat-panel');
    const answerPanel = element('aside', '', 'heat-answer-panel');
    answerPanel.setAttribute('aria-labelledby', 'heat-answer-title');
    const answerHeading = element('h3', '', 'lab');
    answerHeading.id = 'heat-answer-title';
    const answerValue = element('b');
    const answerText = element('small', '', 'mute');
    answerPanel.append(answerHeading, answerValue, answerText);
    const eventText = element('small', placeholder, 'mute heat-event heat-desktop');
    const markerItems: [string, string][] = [
        ['new professor', 'heat-professor-mark'], ['seats added', 'heat-added'], ['seats cut', 'heat-cut'],
    ];
    panel.append(answerPanel, legend([
        ['empty', 'heat-empty'], ['filling', 'heat-filling'], ['full', 'heat-full'],
    ], 'heat-desktop'), legend(markerItems, 'heat-desktop'), eventText);
    layout.append(main, panel, legend(markerItems, 'heat-phone'));
    block.append(heading, layout);

    const desktop = matchMedia('(width >= 600px)');
    function resize() {
        const wrapper = tableSpace.querySelector<HTMLElement>('.table-wrap');
        if (!wrapper) return;
        wrapper.tabIndex = desktop.matches ? 0 : -1;
        // The phone layout hides the Professor column.
        const leadingCount = desktop.matches ? 2 : 1;
        for (const cell of table.querySelectorAll<HTMLTableCellElement>('.heat-removals')) {
            cell.colSpan = terms[termIndex].slots.length + leadingCount;
        }
        table.querySelector<HTMLTableCellElement>('.heat-count-label').colSpan = leadingCount;
    }

    /** Highlight the selected column and show its answer. Missing columns fall back to the last one. */
    function showSelected() {
        const { slots, data } = terms[termIndex];
        const match = slots.findIndex(slot => slotLabel(slot) === selected);
        const index = match < 0 ? slots.length - 1 : match;
        answerPanel.hidden = !data;
        if (data) {
            for (const cell of table.querySelectorAll<HTMLElement>('[data-column]')) {
                const isSelected = cell.dataset.column === String(index);
                const header = cell.classList.contains('heat-slot-header');
                cell.classList.toggle('heat-selected', isSelected && (header || !cell.classList.contains('mute')));
                if (header) cell.querySelector('button').setAttribute('aria-pressed', String(isSelected));
            }
            const answer = data.answers[index];
            answerHeading.textContent = `At ${slotLabel(slots[index])}`;
            answerValue.textContent = answer.value;
            answerText.textContent = answer.description;
        }
        const other = terms.find((_, position) => position !== termIndex);
        summary.hidden = !other;
        if (other) summary.textContent = otherTermSummary(other, data ? slotLabel(slots[index]) : selected);
    }

    function drawTable(previousTable?: HTMLTableElement) {
        const { name, slots, data } = terms[termIndex];
        for (const [index, button] of buttons.entries()) button.setAttribute('aria-pressed', String(index === termIndex));
        eventText.textContent = placeholder;
        if (!data) {
            tableSpace.replaceChildren(element('p', `Not offered in ${name}`, 'mute'));
            showSelected();
            return;
        }

        table = element('table', '', 'heat');
        table.id = 'heat-table';
        const caption = table.createCaption();
        caption.className = 'visually-hidden';
        caption.textContent = `Seats left at each slot, ${name}`;
        const headers = table.createTHead().insertRow();
        for (const [label, className] of [['Sec', 'heat-section-code'], ['Professor', 'heat-professor-col heat-desktop']]) {
            const cell = element('th', label, className);
            cell.scope = 'col';
            cell.dataset.type = label === 'Sec' ? 'number' : 'text';
            if (label === 'Sec') cell.setAttribute('aria-sort', 'ascending');
            headers.append(cell);
        }
        for (const [index, slot] of slots.entries()) {
            const cell = element('th', '', 'heat-slot-header r');
            cell.scope = 'col';
            cell.dataset.column = String(index);
            const button = element('button', '', 'heat-slot-label');
            button.type = 'button';
            if (slot.kind === 'deadline') button.textContent = slot.label;
            else button.append(`${slot.round} `, element('span', slot.group));
            button.addEventListener('click', () => {
                selected = slotLabel(slot);
                showSelected();
            });
            cell.append(button);
            headers.append(cell);
        }

        const body = table.createTBody();
        for (const [order, { code, professor, professorChips, cells }] of data.rows.entries()) {
            const row = body.insertRow();
            const section = element('th', code, 'code');
            section.scope = 'row';
            section.dataset.value = String(order);
            const instructor = element('td', '', 'heat-desktop table-professor');
            instructor.dataset.value = professor;
            instructor.append(tableName(professor));
            if (professorChips.length) instructor.append(renderChips(professorChips));
            row.append(section, instructor);
            for (const [index, { left, capacity, marks, events }] of cells.entries()) {
                const cell = row.insertCell();
                cell.className = 'heat-cell r';
                cell.dataset.column = String(index);
                const hasSeatsData = typeof left === 'number';
                const notOffered = !hasSeatsData && Boolean(data.answers[index].count);
                if (hasSeatsData && left > 0) {
                    cell.classList.add('heat-available');
                    cell.style.setProperty('--heat-fill', `${6 + 30 * (1 - left / capacity)}%`);
                } else if (hasSeatsData) cell.classList.add('heat-full');
                else cell.classList.add('mute');
                if (notOffered) cell.setAttribute('aria-label', 'not offered yet');
                for (const mark of marks) cell.classList.add(`heat-${mark === 'professor' ? 'professor-mark' : mark}`);
                const value = hasSeatsData ? formatNumber(left) : notOffered ? '—' : '';
                if (!events.length) {
                    cell.textContent = value;
                    continue;
                }
                const trigger = element('button', value, 'heat-event-trigger heat-desktop');
                trigger.type = 'button';
                const availability = hasSeatsData ? `, ${value} left` : notOffered ? ', not offered yet' : '';
                trigger.setAttribute('aria-label', `${code}, ${slotLabel(slots[index])}, ${name}${availability}`);
                const text = events.join('; ');
                trigger.setAttribute('aria-description', text);
                const show = () => { eventText.textContent = text; };
                const clear = () => { eventText.textContent = placeholder; };
                cell.addEventListener('pointerenter', show);
                trigger.addEventListener('focus', show);
                trigger.addEventListener('click', show);
                cell.addEventListener('pointerleave', () => { if (document.activeElement !== trigger) clear(); });
                trigger.addEventListener('blur', () => { if (!cell.matches(':hover')) clear(); });
                cell.append(trigger, element('span', value, 'heat-phone'));
            }
        }
        if (data.removals.length) {
            const row = body.insertRow();
            row.setAttribute('data-sort-fixed', '');
            const removed = row.insertCell();
            removed.className = 'heat-removals fl';
            removed.textContent = data.removals.join('; ');
        }
        const count = body.insertRow();
        count.setAttribute('data-sort-fixed', '');
        const label = element('th', 'With seats', 'lab heat-count-label');
        label.scope = 'row';
        count.append(label, ...data.answers.map(answer => element('td', answer.count, 'heat-count r')));

        if (previousTable) keepSort(previousTable, table);
        const wrapper = enhanceTable(table);
        wrapper.classList.add('heat-table-wrap');
        tableSpace.replaceChildren(wrapper);
        resize();
        showSelected();
    }

    desktop.addEventListener('change', resize);
    drawTable();
    return {
        block,
        selectSlot(slot: string | null) {
            const { slots } = terms.at(-1);
            selected = slotLabel(slots[defaultHeatmapColumn(state, slot)]);
            showSelected();
        },
        /** Redraw the marks for the same terms, keeping the term, column and sort. */
        update(next: HeatmapTerm[]) {
            terms = next;
            drawTable(table);
        },
    };
}
