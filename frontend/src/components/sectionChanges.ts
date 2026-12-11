import type { overviewRows } from '../model/eventText.mjs';
import { courseToSlug } from '../urlSlugs.mjs';
import { enhanceTable } from './table';

export function renderSectionChanges(
    heading: string,
    semesterSlug: string,
    rows: ReturnType<typeof overviewRows>,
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
            + '<thead><tr><th scope="col" data-type="number" aria-sort="descending">Time</th>'
            + '<th scope="col" data-type="text">Course and section</th>'
            + '<th scope="col" data-type="text">Change</th>'
            + '<th scope="col" class="r" data-type="number">Seats</th></tr></thead>';
        const body = table.createTBody();
        const batches = document.createElement('p');
        batches.className = 'overview-activity-note mute';
        for (const [groupIndex, group] of rows.entries()) {
            for (const change of group.rows) {
                const row = body.insertRow();
                const time = document.createElement('th');
                time.scope = 'row';
                time.className = 'mute';
                time.dataset.value = String(-groupIndex);
                time.textContent = group.time;
                row.append(time);

                const course = document.createElement('a');
                course.href = `/courses/${encodeURIComponent(semesterSlug)}/${encodeURIComponent(courseToSlug(change.course))}/`;
                course.textContent = change.course;
                const courseCell = row.insertCell();
                courseCell.className = 'overview-change-course';
                courseCell.append(course);
                if (change.section) {
                    const code = document.createElement('span');
                    code.className = 'mute';
                    code.textContent = change.section;
                    courseCell.append(' ', code);
                }

                const description = row.insertCell();
                description.className = 'mute';
                description.textContent = change.text;
                const seats = row.insertCell();
                seats.className = 'r';
                seats.dataset.value = change.value?.match(/^[+−]?[\d,]+/)?.[0].replaceAll(',', '').replace('−', '-') ?? '';
                if (change.value) {
                    const value = document.createElement('span');
                    value.className = change.className;
                    value.textContent = change.value;
                    seats.append(value);
                }
                if (change.suffix) seats.append(change.suffix);
            }
            if (group.more) {
                if (batches.hasChildNodes()) batches.append(document.createElement('br'));
                batches.append(`${group.time}: ${group.more}`);
            }
        }
        section.append(enhanceTable(table));
        if (batches.hasChildNodes()) section.append(batches);
    }

    if (!rows.length) {
        const note = document.createElement('p');
        note.className = 'overview-activity-note mute';
        note.textContent = beforeCopy ?? 'No section changes recorded.';
        section.append(note);
    }
    return section;
}
