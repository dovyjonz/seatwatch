import type { loadPriorities } from '../model/manifestData.mjs';
import { createPriorityLookup, hasBlankPriorities, priorityChanges, priorityGrid, profileInTerm, schoolLabel } from '../model/priority.mjs';
import type { Profile } from '../model/profile.mjs';
import { toInstant } from '../model/slots.mjs';
import { disclosure, element, sentences } from './courseMarkup';
import type { Registration } from './courseVerdict';

type Priorities = NonNullable<Awaited<ReturnType<typeof loadPriorities>>>;
type Grid = { years: readonly number[]; yours: number | null;
    rows: readonly { label: string; rounds: (number | null)[]; oldRounds?: (number | null)[] }[] };
type Result = ReturnType<ReturnType<typeof createPriorityLookup>>;

const priorityDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', day: 'numeric', month: 'short', year: 'numeric',
});
const roundLabel = (round: number | null) => round === null ? '–' : `P${round}`;

const studentsLike = (profile: Profile) =>
    `Year ${profile.year} ${profile.undeclared ? `undeclared ${schoolLabel(profile.school)}` : profile.major} students`;

const BLANK_NOTE = 'The registrar’s list gives no priorities for this course, so it’s probably open to everyone from P1';

function ruleNote(result: Result | Registration, profile: Profile, blank: boolean) {
    if ('overridden' in result && result.overridden) {
        return result.status === 'round' ? `You set P${result.round}`
            : result.status === 'permission' ? 'You set this course to permission only' : 'You set this course to not open';
    }
    if (blank) return BLANK_NOTE;
    const students = studentsLike(profile);
    if (result.status === 'round') return `The registrar’s list puts ${students} in P${result.round}`;
    if (result.status === 'permission') return `The registrar’s list has no slot for ${students}. Ask the instructor for permission`;
    if (result.status === 'notListed') return `The registrar’s list has no slot for ${students}`;
    return 'This course isn’t on the registrar’s priority list';
}

function renderGrid(code: string, grid: Grid, profile: Profile | null, comparing = false) {
    const table = element('table', '', 'grid-table priority-grid stacked-label-table');
    table.setAttribute('role', 'table');
    table.style.setProperty('--data-columns', String(grid.years.length));
    table.setAttribute('aria-label', `${comparing ? 'Priority changes' : 'Priority list'} for ${code}`);
    const header = table.createTHead().insertRow();
    header.setAttribute('role', 'row');
    const cohortHeading = element('th');
    cohortHeading.scope = 'col';
    cohortHeading.append(element('span', 'Group', 'sr-only'));
    header.append(cohortHeading);
    for (const year of grid.years) {
        const column = element('th', year === 5 ? 'Y5+' : `Y${year}`);
        column.scope = 'col';
        header.append(column);
    }

    const body = table.createTBody();
    const readerYear = profile ? grid.years.indexOf(Math.min(profile.year, 5)) : -1;
    for (const [index, row] of grid.rows.entries()) {
        const tr = body.insertRow();
        tr.setAttribute('role', 'row');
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
            if (comparing && row.oldRounds[column] !== priority) {
                const before = roundLabel(row.oldRounds[column]);
                cell.append(element('span', `${before} → `, 'meta'), element('strong', roundLabel(priority)));
                cell.setAttribute('aria-label', `Changed from ${before} to ${roundLabel(priority)}`);
            } else cell.textContent = roundLabel(priority);
            if (yours && column === readerYear) {
                cell.dataset.you = '';
                if (priority !== null) cell.classList.add('hl', 'highlight');
            }
        }
    }
    return table;
}

export function renderCoursePriorityList(code: string, priorities: Priorities, profile: Profile | null,
    result: Registration | null, previousTerm: string | null, previous: Promise<Priorities | null>,
    previousDisclosure: { open: boolean }) {
    const content = element('div');
    const course = priorities.courses[code];
    const grid = priorityGrid(course, priorities.aliases, profile, priorities.programs);
    const lookup = createPriorityLookup(priorities.courses, priorities.aliases);
    const date = priorities.fetchedAt
        ? `List downloaded ${priorityDate.format(toInstant(priorities.fetchedAt))}` : 'Archived list, download date unknown';
    const note = profile ? ruleNote(result ?? lookup(code, profile), profile, hasBlankPriorities(course))
        : course?.permission ? 'You might need instructor permission'
            : !course ? 'This course isn’t on the registrar’s priority list'
                : hasBlankPriorities(course) ? BLANK_NOTE : '';
    content.append(element('p', sentences(note, date), 'meta'));
    if (grid?.rows.length) {
        content.append(renderGrid(code, grid, profile));
        if (grid.rows.some(row => row.rounds.includes(null))) content.append(element('p', '– means no slot.', 'meta'));
    }
    if (!previousTerm) return content;
    const comparison = element('div', '', 'priority-comparison');
    content.append(comparison);
    void previous.then(old => {
        if (!old) {
            comparison.textContent = `The ${previousTerm} priority list isn’t available.`;
            comparison.classList.add('meta');
            return;
        }
        if (!old.courses[code]) {
            comparison.textContent = `This course wasn’t on the ${previousTerm} priority list.`;
            comparison.classList.add('meta');
            return;
        }
        const oldProfile = profileInTerm(profile, { ...old, course: old.courses[code] });
        const oldResult = oldProfile && createPriorityLookup(old.courses, old.aliases)(code, oldProfile);
        const students = profile && studentsLike(profile);
        const oldBlank = hasBlankPriorities(old.courses[code]);
        const reader = !oldResult ? '' : oldBlank ? `The ${previousTerm} list gave no priorities for this course`
            : oldResult.status === 'round' ? `In ${previousTerm}, ${students} had P${oldResult.round}`
            : oldResult.status === 'permission' ? `In ${previousTerm}, ${students} needed instructor permission`
                : `In ${previousTerm}, ${students} had no slot`;
        const changedPermission = Boolean(course?.permission) !== Boolean(old.courses[code].permission);
        const permission = changedPermission && (course?.permission
            ? 'Instructor permission is now an option' : 'Instructor permission is no longer an option');
        const compare = () => priorityChanges({ ...priorities, course: course ?? { tiers: [] } },
            { ...old, course: old.courses[code] }, profile);
        const before = reader ? undefined : compare();
        const summary = reader || (before?.changed || changedPermission
            ? `Priorities changed since ${previousTerm}` : `Priorities haven’t changed since ${previousTerm}`);
        comparison.append(element('p', sentences(summary), 'meta'));

        const body = element('div');
        const details = disclosure(`${previousTerm} priorities`, body, 'prior-priority-list');
        function openHistory() {
            if (!details.open || body.childElementCount) return;
            const changes = before ?? compare();
            if (changes.changed) {
                body.append(element('p', sentences(`Arrows show changes since ${previousTerm}`, permission), 'meta'));
                body.append(renderGrid(code, changes, profile, true));
            } else {
                const oldGrid = priorityGrid(old.courses[code], old.aliases, oldProfile, old.programs);
                if (oldGrid?.rows.length) body.append(renderGrid(code, oldGrid, profile));
                if (permission) body.append(element('p', sentences(permission), 'meta'));
                if (!body.childElementCount) body.append(element('p', old.courses[code].permission
                    ? 'The list required instructor permission.' : oldBlank ? 'The list gave no priorities for this course.'
                        : 'The list has no slots for this course.', 'meta'));
            }
            if (body.querySelector('table')) body.append(element('p', '– means no slot.', 'meta'));
        }
        details.open = previousDisclosure.open;
        details.addEventListener('toggle', () => {
            previousDisclosure.open = details.open;
            openHistory();
        });
        openHistory();
        comparison.append(details);
    });
    return content;
}

export function renderArchivedPriorityList(content: HTMLElement, open: boolean) {
    const root = disclosure('Priority list', content);
    root.id = 'course-register';
    root.open = open;
    return root;
}
