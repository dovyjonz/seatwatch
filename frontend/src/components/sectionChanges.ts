import type { overviewRows } from '../model/eventText.mjs';
import { formatNumber } from '../model/format.mjs';
import { courseToSlug } from '../urlSlugs.mjs';
import { wrapTable } from './table';

export function renderSectionChanges(
    heading: string,
    semesterSlug: string,
    rows: ReturnType<typeof overviewRows>,
    reopenSummary: { seats: number; sections: number },
    day: string,
    beforeCopy: string | null,
) {
    const section = document.createElement('section');
    section.setAttribute('aria-labelledby', 'overview-changes-heading');
    section.innerHTML = '<div class="h2"><h2 id="overview-changes-heading"></h2>'
        + '<span class="lab">Seats</span></div>';
    section.querySelector('h2').textContent = heading;

    if (rows.length) {
        const table = document.createElement('table');
        table.className = 'overview-changes';
        table.innerHTML = '<caption class="visually-hidden">Changes by observation time</caption>'
            + '<thead class="visually-hidden"><tr><th scope="col">Time</th><th scope="col">Course and section</th>'
            + '<th scope="col">Change</th><th scope="col">Seats</th></tr></thead>';
        for (const group of rows) {
            const body = table.createTBody();
            const time = document.createElement('th');
            time.scope = 'rowgroup';
            time.rowSpan = group.rows.length + Number(Boolean(group.more));
            time.className = 'mute';
            time.textContent = group.time;
            for (const change of group.rows) {
                const row = body.insertRow();
                if (!time.parentElement) row.append(time);

                const course = document.createElement('a');
                course.href = `/courses/${encodeURIComponent(semesterSlug)}/${encodeURIComponent(courseToSlug(change.course))}/`;
                course.textContent = change.course;
                const courseCell = row.insertCell();
                courseCell.append(course);
                if (change.section) {
                    const code = document.createElement('span');
                    code.className = 'mute';
                    code.textContent = change.section;
                    courseCell.append(' ', code);
                }

                const description = row.insertCell();
                description.className = 'mute';
                description.textContent = change.text.replace(/ ·$/, '');
                const seats = row.insertCell();
                seats.className = 'r';
                if (change.value) {
                    const value = document.createElement('span');
                    value.className = change.className;
                    value.textContent = change.value;
                    seats.append(value);
                }
                if (change.suffix) seats.append(change.suffix);
            }
            if (group.more) {
                const more = body.insertRow().insertCell();
                more.colSpan = 3;
                more.className = 'mute';
                more.textContent = group.more;
            }
        }
        section.append(wrapTable(table));
    }

    const note = document.createElement('p');
    note.className = 'overview-activity-note mute';
    const { seats, sections } = reopenSummary;
    const seatLabel = seats === 1 ? 'seat' : 'seats';
    const sectionLabel = sections === 1 ? 'section' : 'sections';
    note.textContent = beforeCopy ?? (
        `${formatNumber(seats)} ${seatLabel} reopened in ${formatNumber(sections)} full ${sectionLabel} ${day}`
    );
    section.append(note);
    return section;
}
