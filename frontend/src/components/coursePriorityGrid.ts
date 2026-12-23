import type { loadPriorities } from '../model/manifestData.mjs';
import { createPriorityLookup, hasBlankPriorities, priorityChanges, priorityGrid, priorityMoves, profileInTerm, registrationOrder, schoolLabel } from '../model/priority.mjs';
import type { Profile } from '../model/profile.mjs';
import { toInstant } from '../model/slots.mjs';
import { disclosure, element, sentences } from './courseMarkup';
import type { Registration } from './courseVerdict';

type Priorities = NonNullable<Awaited<ReturnType<typeof loadPriorities>>>;
type Group = { label: string; lines: readonly { years: string; who: string; yours: boolean }[] };
type Result = ReturnType<ReturnType<typeof createPriorityLookup>>;

const priorityDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', day: 'numeric', month: 'short', year: 'numeric',
});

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

/** A few rows per round or kind of change, so the table reads in order from the top. */
function renderGroups(name: string, headings: readonly string[], groups: readonly Group[]) {
    const table = element('table', '', 'grid-table priority-grid');
    table.setAttribute('aria-label', name);
    const header = table.createTHead().insertRow();
    for (const heading of headings) {
        const cell = element('th', heading, heading === 'Who' ? 'who' : '');
        cell.scope = 'col';
        header.append(cell);
    }
    for (const { label, lines } of groups) {
        const body = table.createTBody();
        for (const [index, { years, who, yours }] of lines.entries()) {
            const row = body.insertRow();
            // Shown once per group, and still read out with every row.
            const heading = element('th');
            heading.scope = 'row';
            heading.append(element('span', label, index ? 'sr-only' : ''));
            row.append(heading);
            const year = row.insertCell();
            year.textContent = years;
            const students = row.insertCell();
            students.className = 'who';
            students.textContent = who;
            if (yours) {
                year.dataset.you = '';
                year.classList.add('hl', 'highlight');
                students.append(element('span', 'You', 'you meta'));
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
        const { rounds, complete } = registrationOrder(grid, priorities.programs, profile);
        content.append(renderGroups(`Priority list for ${code}`, ['Priority', 'Year', 'Who'], rounds));
        if (!complete) content.append(element('p', 'Students not listed have no slot.', 'meta'));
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
        const reader = !oldResult || oldBlank ? ''
            : oldResult.status === 'round' ? `In ${previousTerm}, ${students} had P${oldResult.round}`
            : oldResult.status === 'permission' ? `In ${previousTerm}, ${students} needed instructor permission`
                : `In ${previousTerm}, ${students} had no slot`;
        const changedPermission = Boolean(course?.permission) !== Boolean(old.courses[code].permission);
        const permission = changedPermission && (course?.permission
            ? 'Instructor permission is now an option' : 'Instructor permission is no longer an option');
        const changes = oldBlank ? null : priorityChanges({ ...priorities, course: course ?? { tiers: [] } },
            { ...old, course: old.courses[code] }, profile);
        const summary = oldBlank ? `The ${previousTerm} list gave no priorities for this course`
            : changes.changed || changedPermission ? '' : `Priorities haven’t changed since ${previousTerm}`;
        if (reader || summary || permission) comparison.append(element('p', sentences(reader, summary, permission), 'meta'));
        if (!changes?.changed) return;

        const details = disclosure(`How demand changed since ${previousTerm}`,
            renderGroups(`Priority changes for ${code}`, ['Change', 'Year', 'Who'], priorityMoves(changes, profile)),
            'prior-priority-list');
        details.open = previousDisclosure.open;
        details.addEventListener('toggle', () => { previousDisclosure.open = details.open; });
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
