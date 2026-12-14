import { chevron, textButton } from './controls';

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}

export function pageSection(id: string, title: string, ...content: Node[]) {
    const section = element('section', '', 'section');
    section.id = id;
    section.setAttribute('aria-labelledby', `${id}-heading`);
    const head = element('div', '', 'shead');
    const heading = element('h2', title);
    heading.id = `${id}-heading`;
    head.append(heading);
    section.append(head, ...content);
    return section;
}

export function disclosure(label: string, className = '', ...content: Node[]) {
    const details = element('details', '', className);
    const summary = element('summary', label, 'tbtn hit');
    summary.append(chevron());
    details.append(summary, ...content);
    return details;
}

export function tab(label: string, selected = false, className = 'tab hit') {
    const button = textButton('', className);
    const reserved = element('span', '', 'tab-label');
    reserved.dataset.label = label;
    reserved.append(element('span', label));
    button.append(reserved);
    button.setAttribute('aria-pressed', String(selected));
    return button;
}

export function gridTable(label: string, columns: readonly (readonly [string, string?])[], className: string) {
    const table = element('table', '', `grid-table ${className}`);
    table.createCaption().append(element('span', label, 'sr-only'));
    const header = table.createTHead().insertRow();
    for (const [text, style] of columns) {
        const cell = element('th', text, style);
        cell.scope = 'col';
        header.append(cell);
    }
    return table;
}

export function tableRow(body: HTMLTableSectionElement, heading: string | Node, cells: (string | Node)[], numeric = true) {
    const row = body.insertRow();
    const label = element('th');
    label.scope = 'row';
    label.append(heading);
    row.append(label);
    for (const value of cells) {
        const cell = row.insertCell();
        if (numeric) cell.className = 'num';
        cell.append(value);
    }
    return row;
}
