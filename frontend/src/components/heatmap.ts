import { renderChips } from './chips';
import { formatNumber } from '../model/format.mjs';
import { buildHeatmapTerm, defaultHeatmapColumn } from '../model/heatmap.mjs';
import { getSlotState } from '../model/slots.mjs';

type Slot = ReturnType<typeof getSlotState>['slots'][number];
type Term = { name: string; data: ReturnType<typeof buildHeatmapTerm> | null };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
}

function slotLabel(slot: Slot, node: HTMLElement) {
    node.append(`${slot.round} `, element('br'), element('span', slot.group));
}

function columnToolbar(toolbar: HTMLElement, buttons: HTMLButtonElement[], selected: number) {
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Pick your slot');
    toolbar.setAttribute('focusgroup', 'toolbar wrap');
    if ('focusGroup' in HTMLElement.prototype) return;
    const setTabStop = (active: HTMLButtonElement) => {
        for (const button of buttons) button.tabIndex = button === active ? 0 : -1;
    };
    setTabStop(buttons[selected]);
    toolbar.addEventListener('focusin', event => {
        if (event.target instanceof HTMLButtonElement) setTabStop(event.target);
    });
    toolbar.addEventListener('keydown', event => {
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        if (index < 0) return;
        const rtl = getComputedStyle(toolbar).direction === 'rtl' ? -1 : 1;
        let next: number;
        switch (event.key) {
            case 'ArrowLeft': next = index - rtl; break;
            case 'ArrowRight': next = index + rtl; break;
            case 'Home': next = 0; break;
            case 'End': next = buttons.length - 1; break;
            default: return;
        }
        event.preventDefault();
        buttons[(next + buttons.length) % buttons.length].focus();
    });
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

export function renderHeatmap(state: ReturnType<typeof getSlotState>, terms: Term[], year: string, yearPicker: HTMLElement) {
    const { slots } = state;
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
    heading.append(title, element('span', 'Pick your slot', 'lab heat-desktop'));

    const layout = element('div', '', 'heat-layout');
    const wrapper = element('div', '', 'table-wrap heat-table-wrap');
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-labelledby', title.id);
    const table = element('table', '', 'heat');
    table.id = 'heat-table';
    const caption = table.createCaption();
    caption.className = 'visually-hidden';
    wrapper.append(table);
    const panel = element('aside', '', 'heat-panel heat-desktop');
    panel.setAttribute('aria-labelledby', 'heat-answer-title');
    const answerHeading = element('h3', '', 'lab');
    answerHeading.id = 'heat-answer-title';
    answerHeading.tabIndex = -1;
    const answers = element('div', '', 'heat-answers');
    const eventText = element('small', placeholder, 'mute heat-event');
    const markerItems: [string, string][] = [
        ['new professor', 'heat-professor-mark'], ['seats added', 'heat-added'], ['seats cut', 'heat-cut'],
    ];
    panel.append(answerHeading, answers, yearPicker, legend([
        ['empty', 'heat-empty'], ['filling', 'heat-filling'], ['full', 'heat-full'],
    ]), legend(markerItems), eventText);
    layout.append(wrapper, panel, legend(markerItems, 'heat-phone'));
    block.append(heading, layout);

    const head = table.createTHead();
    const headers = head.insertRow();
    const leading: HTMLTableCellElement[] = [];
    for (const [label, className] of [['Sec', 'lab heat-section-code'], ['Professor', 'lab heat-professor-col heat-desktop']]) {
        const cell = element('th', '', className);
        cell.scope = 'col';
        cell.append(element('span', label));
        headers.append(cell);
        leading.push(cell);
    }
    const slotHeaders = slots.map((slot, index) => {
        const cell = element('th', '', 'heat-slot-header');
        cell.scope = 'col';
        cell.dataset.column = String(index);
        const text = element('span', '', 'heat-slot-label');
        slotLabel(slot, text);
        cell.append(text);
        headers.append(cell);
        return cell;
    });

    // Keep the column headers associated with data cells and put the picker in one toolbar.
    const toolbarRow = head.insertRow();
    toolbarRow.className = 'heat-desktop';
    const toolbarCell = toolbarRow.insertCell();
    toolbarCell.colSpan = slots.length;
    const toolbar = element('div');
    const group = element('div', '', 'seg seg--slots heat-toolbar');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Registration slots');
    toolbar.setAttribute('aria-controls', table.id);
    toolbar.append(group);
    toolbarCell.append(toolbar);
    const buttons = slots.map((slot, index) => {
        const button = element('button', '', 'btn');
        button.type = 'button';
        slotLabel(slot, button);
        button.addEventListener('click', () => {
            select(index);
            const status = document.getElementById('status');
            if (status) status.textContent = [answerHeading.textContent, ...terms.map(({ name, data }) => {
                const answer = data?.answers[index];
                return answer ? `${name}. ${answer.value} ${answer.description}` : `Not offered in ${name}`;
            })].join('. ');
        });
        group.append(button);
        return button;
    });

    const cellsByColumn: HTMLElement[][] = slotHeaders.map(cell => [cell]);
    const spanning: HTMLTableCellElement[] = [];
    const countLabels: HTMLTableCellElement[] = [];
    for (const { name, data } of terms) {
        const body = table.createTBody();
        const term = element('th', data ? name : `Not offered in ${name}`, 'lab heat-term');
        term.scope = 'rowgroup';
        spanning.push(term);
        body.insertRow().append(term);
        if (!data) continue;
        for (const { code, professor, professorChips, cells } of data.rows) {
            const row = body.insertRow();
            const section = element('th', code, 'code');
            section.scope = 'row';
            const instructor = element('td', professor || '—', 'heat-desktop heat-professor-name');
            if (professorChips.length) instructor.append(renderChips(professorChips));
            row.append(section, instructor);
            for (const [index, { left, capacity, marks, events }] of cells.entries()) {
                const cell = row.insertCell();
                cell.className = 'heat-cell';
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
                trigger.setAttribute('aria-label', `${code}, ${slot.round} ${slot.group}, ${name}${availability}`);
                const text = events.map(event => event.replaceAll(' · ', ', ')).join('; ');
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
            const removed = body.insertRow().insertCell();
            spanning.push(removed);
            removed.className = 'heat-removals fl';
            removed.textContent = data.removals.join('; ');
        }
        const count = body.insertRow();
        const label = element('th', 'With seats', 'lab heat-count-label');
        label.scope = 'row';
        count.append(label);
        countLabels.push(label);
        for (const answer of data.answers) count.append(element('td', answer.count, 'heat-count'));
    }

    let currentYear = year;
    let selected = defaultHeatmapColumn(state, currentYear);
    function select(index: number) {
        for (const cell of cellsByColumn[selected]) cell.classList.remove('heat-selected');
        buttons[selected].setAttribute('aria-pressed', 'false');
        selected = index;
        for (const cell of cellsByColumn[index]) cell.classList.add('heat-selected');
        buttons[index].setAttribute('aria-pressed', 'true');
        answerHeading.textContent = `At ${slots[index].round} ${slots[index].group}`;
        answers.replaceChildren(...terms.map(({ name, data }) => {
            const row = element('div', '', 'heat-answer');
            const answer = data?.answers[index];
            if (!answer) row.append(element('span', `Not offered in ${name}`, 'lab'));
            else row.append(element('span', name, 'lab'), element('b', answer.value), element('small', answer.description, 'mute'));
            return row;
        }));
    }
    for (const button of buttons) button.setAttribute('aria-pressed', 'false');
    columnToolbar(toolbar, buttons, selected);
    select(selected);
    yearPicker.hidden = Boolean(year);
    const desktop = matchMedia('(width >= 600px)');
    function resize() {
        wrapper.tabIndex = desktop.matches ? 0 : -1;
        caption.textContent = desktop.matches ? desktopTitle : phoneTitle;
        leading[0].firstElementChild.classList.toggle('visually-hidden', !desktop.matches);
        const leadingCount = desktop.matches ? 2 : 1;
        for (const cell of leading) cell.rowSpan = leadingCount;
        for (const cell of spanning) cell.colSpan = slots.length + leadingCount;
        for (const cell of countLabels) cell.colSpan = leadingCount;
        if (!desktop.matches) select(defaultHeatmapColumn(state, currentYear));
    }
    desktop.addEventListener('change', resize);
    resize();
    return {
        block,
        selectForYear(year: string) {
            currentYear = year;
            select(defaultHeatmapColumn(state, year));
            if (yearPicker.contains(document.activeElement)) answerHeading.focus();
            yearPicker.hidden = true;
        },
    };
}
