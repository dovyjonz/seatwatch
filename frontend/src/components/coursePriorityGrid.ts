import type { priorityGrid } from '../model/priority.mjs';
import type { Profile } from '../model/profile.mjs';
import { toInstant } from '../model/slots.mjs';
import { disclosure, element } from './courseMarkup';

export const priorityDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', day: 'numeric', month: 'short',
});

export function renderArchivedPriorityList(code: string, grid: ReturnType<typeof priorityGrid>, profile: Profile | null,
    fetchedAt: string, open: boolean) {
    const root = disclosure('Priority list', renderCoursePriorityGrid(code, grid, profile, fetchedAt));
    root.id = 'course-register';
    root.open = open;
    return root;
}

export function renderCoursePriorityGrid(code: string, grid: ReturnType<typeof priorityGrid>,
    profile: Profile | null, fetchedAt: string) {
    const content = element('div');
    const table = element('table', '', 'grid-table priority-grid');
    table.setAttribute('aria-label', `Priority list for ${code}`);
    table.createCaption().textContent = `Priorities as of ${priorityDate.format(toInstant(fetchedAt))}`;
    table.caption.className = 'meta';

    const header = table.createTHead().insertRow();
    const cohortHeading = element('th');
    cohortHeading.scope = 'col';
    cohortHeading.append(element('span', 'Cohort', 'sr-only'));
    header.append(cohortHeading);
    for (const year of grid.years) {
        const column = element('th', year === 5 ? 'Y5+' : `Y${year}`);
        column.scope = 'col';
        header.append(column);
    }

    const body = table.createTBody();
    const readerYear = profile ? grid.years.indexOf(Math.min(profile.year, 5)) : -1;
    let emptyReaderCell = false;
    let hasMissing = false;
    for (const [index, row] of grid.rows.entries()) {
        const tr = body.insertRow();
        const yours = grid.yours === index;
        const name = element('th', row.label);
        name.scope = 'row';
        if (yours) {
            tr.classList.add('yours');
            name.append(element('span', 'You', 'you meta'));
        }
        tr.append(name);
        for (const [column, priority] of row.rounds.entries()) {
            const cell = tr.insertCell();
            if (priority === null) {
                cell.append(element('span', '–', 'meta'));
                hasMissing = true;
            } else cell.textContent = `P${priority}`;
            if (yours && column === readerYear) {
                cell.dataset.you = '';
                emptyReaderCell = priority === null;
                if (!emptyReaderCell) cell.classList.add('hl', 'highlight');
            }
        }
    }
    content.append(table);
    const reader = profile?.major ?? (profile?.undeclared ? `Undeclared ${profile.school}` : null);
    if (reader && (grid.yours === null || emptyReaderCell)) {
        const message = emptyReaderCell ? `${reader} is not on this list for Year ${profile.year}.`
            : `Year ${profile.year} ${reader} is not on this list.`;
        content.append(element('p', message, 'meta'));
    }
    if (hasMissing) content.append(element('p', '– means no slot.', 'meta'));
    return content;
}
