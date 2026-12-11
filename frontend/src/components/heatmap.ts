import { renderChips } from './chips';
import { formatNumber } from '../model/format.mjs';
import { buildHeatmapTerm, defaultHeatmapColumn, heatmapColumns } from '../model/heatmap.mjs';
import { getSlotState, slotLabel as slotName } from '../model/slots.mjs';
import { enhanceTable, tableName } from './table';

type Slot = ReturnType<typeof getSlotState>['milestones'][number];
type Term = { name: string; data: ReturnType<typeof buildHeatmapTerm> | null };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
}

function slotLabel(slot: Slot, node: HTMLElement) {
    if (slot.kind === 'deadline') node.textContent = slot.label;
    else node.append(`${slot.round} `, element('span', slot.group));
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

export function renderHeatmap(state: ReturnType<typeof getSlotState>, terms: Term[], selectedSlot: string | null) {
    const slots = heatmapColumns(state.milestones);
    if (!slots.length) return;
    const desktopTitle = 'Seats left when each slot opened';
    const phoneTitle = 'Seats left at each slot';
    const placeholder = 'Hover a marked cell for the event.';
    const block = element('section', '', 'course-heatmap');
    block.id = 'course-heatmap';
    block.setAttribute('aria-labelledby', 'heat-title');
    const heading = element('div', '', 'h2');
    const title = element('h2');
    title.id = 'heat-title';
    title.append(element('span', desktopTitle, 'heat-desktop'), element('span', phoneTitle, 'heat-phone'));
    heading.append(title);

    const layout = element('div', '', 'heat-layout');
    const table = element('table', '', 'heat');
    table.id = 'heat-table';
    const caption = table.createCaption();
    caption.className = 'visually-hidden';
    const panel = element('div', '', 'heat-panel');
    const answerPanel = element('aside', '', 'heat-answer-panel');
    answerPanel.setAttribute('aria-labelledby', 'heat-answer-title');
    answerPanel.hidden = state.termState === 'ended';
    if (answerPanel.hidden) panel.classList.add('heat-desktop');
    const answerHeading = element('h3', '', 'lab');
    answerHeading.id = 'heat-answer-title';
    answerHeading.tabIndex = -1;
    const answers = element('div', '', 'heat-answers');
    const eventText = element('small', placeholder, 'mute heat-event');
    const markerItems: [string, string][] = [
        ['new professor', 'heat-professor-mark'], ['seats added', 'heat-added'], ['seats cut', 'heat-cut'],
    ];
    answerPanel.append(answerHeading, answers);
    panel.append(answerPanel, legend([
        ['empty', 'heat-empty'], ['filling', 'heat-filling'], ['full', 'heat-full'],
    ], 'heat-desktop'), legend(markerItems, 'heat-desktop'), eventText);
    eventText.classList.add('heat-desktop');
    block.append(heading, layout);

    const head = table.createTHead();
    const headers = head.insertRow();
    for (const [label, className] of [['Sec', 'heat-section-code'], ['Professor', 'heat-professor-col']]) {
        const cell = element('th', '', className);
        cell.scope = 'col';
        cell.dataset.type = label === 'Sec' ? 'number' : 'text';
        if (label === 'Sec') cell.setAttribute('aria-sort', 'ascending');
        cell.append(label);
        headers.append(cell);
    }
    const professorHeader = headers.cells[1];
    const phoneSort = head.insertRow(0);
    phoneSort.hidden = true;
    phoneSort.className = 'heat-phone-sort';
    const slotHeaders = slots.map((slot, index) => {
        const cell = element('th', '', 'heat-slot-header r');
        cell.scope = 'col';
        cell.dataset.column = String(index);
        const text = element('span', '', 'heat-slot-label');
        slotLabel(slot, text);
        cell.append(text);
        headers.append(cell);
        return cell;
    });

    const cellsByColumn: HTMLElement[][] = slotHeaders.map(cell => [cell]);
    const spanning: HTMLTableCellElement[] = [];
    const countLabels: HTMLTableCellElement[] = [];
    for (const { name, data } of terms) {
        const body = table.createTBody();
        const term = element('th', data ? name : `Not offered in ${name}`, 'lab heat-term');
        term.scope = 'rowgroup';
        spanning.push(term);
        const termRow = body.insertRow();
        termRow.setAttribute('data-sort-fixed', '');
        termRow.append(term);
        if (!data) continue;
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
                const notOffered = !hasSeatsData && Boolean(data.answers[index]?.count);
                if (hasSeatsData) {
                    cellsByColumn[index].push(cell);
                    if (left === 0) cell.classList.add('heat-full');
                    else {
                        cell.classList.add('heat-available');
                        cell.style.setProperty('--heat-fill', `${6 + 30 * (1 - left / capacity)}%`);
                    }
                }
                if (notOffered) {
                    cell.classList.add('mute');
                    cell.setAttribute('aria-label', 'not offered yet');
                }
                for (const mark of marks) cell.classList.add(`heat-${mark === 'professor' ? 'professor-mark' : mark}`);
                const value = hasSeatsData ? formatNumber(left) : notOffered ? '—' : '';
                if (!events.length) {
                    cell.textContent = value;
                    continue;
                }
                const trigger = element('button', value, 'heat-event-trigger heat-desktop');
                trigger.type = 'button';
                const slot = slots[index];
                const availability = hasSeatsData ? `, ${value} left` : notOffered ? ', not offered yet' : '';
                trigger.setAttribute('aria-label', `${code}, ${slotName(slot)}, ${name}${availability}`);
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
            const removedRow = body.insertRow();
            removedRow.setAttribute('data-sort-fixed', '');
            const removed = removedRow.insertCell();
            spanning.push(removed);
            removed.className = 'heat-removals fl';
            removed.textContent = data.removals.join('; ');
        }
        const count = body.insertRow();
        count.setAttribute('data-sort-fixed', '');
        const label = element('th', 'With seats', 'lab heat-count-label');
        label.scope = 'row';
        count.append(label);
        countLabels.push(label);
        for (const answer of data.answers) count.append(element('td', answer.count, 'heat-count r'));
    }

    let highlighted: number | undefined;
    function select(slot: string | null) {
        if (state.termState === 'ended') return;
        for (const cell of cellsByColumn[highlighted] ?? []) cell.classList.remove('heat-selected');
        const index = defaultHeatmapColumn(state, slot);
        highlighted = slot ? index : undefined;
        for (const cell of cellsByColumn[highlighted] ?? []) cell.classList.add('heat-selected');
        answerHeading.textContent = `At ${slotName(slots[index])}`;
        answers.replaceChildren(...terms.map(({ name, data }) => {
            const row = element('div', '', 'heat-answer');
            const answer = data?.answers[index];
            if (!answer) row.append(element('span', `Not offered in ${name}`, 'lab'));
            else row.append(element('span', name, 'lab'), element('b', answer.value), element('small', answer.description, 'mute'));
            return row;
        }));
    }
    const wrapper = enhanceTable(table);
    wrapper.classList.add('heat-table-wrap');
    layout.append(wrapper, panel, legend(markerItems, 'heat-phone'));
    select(selectedSlot);
    const desktop = matchMedia('(width >= 600px)');
    function resize() {
        wrapper.tabIndex = desktop.matches ? 0 : -1;
        caption.textContent = desktop.matches ? desktopTitle : phoneTitle;
        const leadingCount = desktop.matches ? 2 : 1;
        phoneSort.hidden = desktop.matches;
        professorHeader.colSpan = desktop.matches ? 1 : slots.length + leadingCount;
        if (desktop.matches) headers.insertBefore(professorHeader, slotHeaders[0]);
        else phoneSort.append(professorHeader);
        for (const cell of spanning) cell.colSpan = slots.length + leadingCount;
        for (const cell of countLabels) cell.colSpan = leadingCount;
    }
    desktop.addEventListener('change', resize);
    resize();
    return { block, selectSlot: select };
}
