import { buildProfessorRows } from '../model/heatmap.mjs';
import { formatNumber } from '../model/format.mjs';
import { getSlots } from '../model/slots.mjs';
import { renderKitTag } from './tags';
import { textButton } from './controls';
import type { CourseTerm } from './courseData';
import { disclosure, element, section } from './courseMarkup';

export function renderCourseProfessors(term: CourseTerm, prior: CourseTerm, coursesUrl: string, priorName: string) {
    const rows = buildProfessorRows(term.detail, prior?.detail ?? { s: {}, ev: [] },
        prior?.payload.timestamps ?? [], prior?.summary ?? term.summary, prior ? getSlots(prior.summary) : []);
    if (!rows.length) return;
    const root = section('professors', 'Professors');
    const table = element('table', '', 'grid-table prof-list');
    table.setAttribute('role', 'table');
    table.setAttribute('aria-label', 'Professors');
    const header = table.createTHead().insertRow();
    const body = table.createTBody();
    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const columns = [
        { title: 'Professor', className: 'fill', value: row => row.name },
        { title: 'Sections', className: 'num', value: row => row.sections.length },
        { title: 'Seats left', className: 'num', value: row => row.left },
        ...(prior ? [{ title: priorName, className: 'prof-prior', value: row => row.fullByIndex }] : []),
    ] satisfies { title: string; className: string; value(row: typeof rows[number]): string | number }[];
    header.setAttribute('role', 'row');
    let sort = 2;
    let ascending = false;
    const rendered = rows.map(row => {
        const tr = element('tr');
        tr.setAttribute('role', 'row');
        const { name, sections, left, fullBy } = row;
        const label = element('span', name, 'prof-name');
        label.title = name;
        const link = element('a', '', 'hit');
        link.href = `${coursesUrl}?q=${encodeURIComponent(name)}`;
        link.append(label);
        const instructor = element('th');
        instructor.scope = 'row';
        instructor.append(link);
        const last = element('td', '', 'meta');
        const labelText = 'title' in fullBy ? fullBy.title : fullBy.text === 'never' ? 'Never full' : `Full by ${fullBy.text}`;
        last.append(renderKitTag(labelText, row.fullByIndex == null ? undefined : 'full'));
        const count = `${formatNumber(sections.length)} ${sections.length === 1 ? 'section' : 'sections'}`;
        const history = prior ? `, ${labelText.charAt(0).toLowerCase() + labelText.slice(1)}${'title' in fullBy ? '' : ` in ${priorName}`}` : '';
        instructor.append(element('span', `${count}, ${formatNumber(left)} seats left${history}`, 'meta prof-summary row-detail'));
        tr.append(instructor, element('td', formatNumber(sections.length), 'num'), element('td', formatNumber(left), 'num'));
        if (prior) tr.append(last);
        return { row, tr };
    });
    const status = element('p', '', 'sr-only');
    status.setAttribute('role', 'status');
    function draw() {
        for (const [index, cell] of [...header.cells].entries()) {
            if (index === sort) cell.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
            else cell.removeAttribute('aria-sort');
        }
        body.append(...rendered.toSorted((a, b) => {
            const left = columns[sort].value(a.row);
            const right = columns[sort].value(b.row);
            if (left == null || right == null) return Number(left == null) - Number(right == null);
            const order = typeof left === 'number' ? left - Number(right) : collator.compare(left, String(right));
            return (ascending ? order : -order) || collator.compare(a.row.name, b.row.name);
        }).map(({ tr }) => tr));
    }
    for (const [index, { title, className }] of columns.entries()) {
        const cell = element('th', '', className);
        cell.scope = 'col';
        const button = textButton('', 'sort-header hit');
        const label = element('span', title, 'sort-label');
        const arrow = element('span', '↑', 'sort-arrow');
        arrow.setAttribute('aria-hidden', 'true');
        label.append(arrow);
        button.append(label);
        button.addEventListener('click', () => {
            ascending = sort !== index || !ascending;
            sort = index;
            draw();
            status.textContent = `Sorted by ${title}, ${ascending ? 'ascending' : 'descending'}, ${rows.length} rows`;
        });
        cell.append(button);
        header.append(cell);
    }
    draw();
    const content = element('div');
    content.append(table, status);
    if (prior) root.append(element('p', `Full by is the first slot when all of a professor’s sections were full in ${priorName}.`, 'meta section-caption'));
    root.append(disclosure('View professors and seat counts', content));
    return root;
}
