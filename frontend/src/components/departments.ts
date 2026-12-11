import { courseGain } from '../model/coursesFilter.mjs';
import { formatDelta, formatNumber } from '../model/format.mjs';
import { getSlotState, slotGainHeader, toInstant } from '../model/slots.mjs';
import type { loadSemesterManifest } from '../manifestData.mjs';
import { renderSeatBar } from './seatStrip';
import { renderSparkline } from './sparkline';
import { enhanceTable } from './table';

type Summary = Awaited<ReturnType<typeof loadSemesterManifest>>['summary'];
type SlotState = ReturnType<typeof getSlotState>;
type Department = Summary['departments'][string];

function semesterTrend(summary: Summary, state: SlotState) {
    const asOf = toInstant(summary.asOf);
    const { timestamps, runs } = summary.semesterHistory;
    const history = runs.map(([index, enrolled, capacity]: [number, number, number]) => ({
        time: toInstant(timestamps[index]), enrolled, capacity,
    }));
    return state.milestones
        .filter(milestone => toInstant(milestone.time) <= asOf)
        .map((_, index) => {
            const end = state.milestones[index + 1]?.time ?? summary.termEnd ?? summary.asOf;
            const point = history.findLast(point => point.time <= Math.min(toInstant(end), asOf));
            return point?.capacity ? Math.round(100 * point.enrolled / point.capacity) : 0;
        });
}

export function renderDepartments(summary: Summary, state: SlotState, coursesRoute: string) {
    const section = document.createElement('section');
    section.setAttribute('aria-labelledby', 'overview-dept-heading');
    section.innerHTML = '<div class="h2"><h2 id="overview-dept-heading">Departments</h2></div>';

    const gainHeader = state.termState === 'live' ? slotGainHeader(state) : null;
    const table = document.createElement('table');
    table.className = 't--reflow departments-table';
    table.innerHTML = '<caption class="visually-hidden">Department seat availability</caption>'
        + '<thead><tr><th scope="col" data-type="text" aria-sort="ascending">Department</th>'
        + '<th scope="col" class="r" data-type="number">Fill</th>'
        + '<th scope="col" class="table-wide" data-type="number">Trend</th>'
        + '<th scope="col" class="r table-wide" data-type="number">Seats left</th>'
        + '<th scope="col" class="r" data-type="number">Sections full</th></tr></thead>';
    if (gainHeader) {
        const header = document.createElement('th');
        header.scope = 'col';
        header.className = 'r';
        header.dataset.type = 'number';
        header.dataset.sortDirection = 'descending';
        header.dataset.sortLabel = gainHeader.label;
        const label = document.createElement('span');
        label.className = 'table-slot-label';
        label.textContent = gainHeader.label;
        header.append(label, ' ', gainHeader.sortLabel);
        table.tHead.rows[0].append(header);
    }

    const slot = state.slots[state.buildOpenSlotIndex ?? -1];
    const body = table.createTBody();
    const all = body.insertRow();
    all.dataset.sortFixed = '';
    all.className = 'department-all';
    addRow(all, '', {
        ...summary.totals, spark: semesterTrend(summary, state),
        atSlotStart: slot?.totalsAt?.enrolled ?? null,
    });
    for (const code of Object.keys(summary.departments).sort()) {
        addRow(body.insertRow(), code, summary.departments[code]);
    }

    function addRow(row: HTMLTableRowElement, code: string, department: Department) {
        const { enrolled, capacity, spark, sections, fullSections } = department;
        const identity = document.createElement('th');
        identity.scope = 'row';
        identity.className = 'table-identity';
        const link = document.createElement('a');
        link.className = 'table-code';
        link.href = code ? `${coursesRoute}?${new URLSearchParams({ d: code })}` : coursesRoute;
        link.textContent = code || 'All';
        identity.append(link);
        row.append(identity);

        const ratio = capacity ? enrolled / capacity : 0;
        const fill = row.insertCell();
        fill.className = 'r table-row-second department-fill';
        fill.dataset.value = String(ratio);
        const percent = document.createElement('span');
        percent.className = 'department-percent';
        percent.textContent = `${formatNumber(Math.round(100 * ratio))}%`;
        fill.append(renderSeatBar(enrolled, capacity), percent);

        const trend = row.insertCell();
        trend.className = 'table-wide';
        trend.dataset.value = String(spark.at(-1) ?? '');
        renderSparkline(trend, { values: spark });
        if (trend.firstElementChild) {
            trend.firstElementChild.removeAttribute('aria-hidden');
            trend.firstElementChild.setAttribute('role', 'img');
            trend.firstElementChild.setAttribute('aria-label', `Percent taken: ${spark.join('%, ')}%`);
        }

        const left = row.insertCell();
        left.className = 'r table-wide';
        left.dataset.value = String(Math.max(0, capacity - enrolled));
        left.textContent = formatNumber(Math.max(0, capacity - enrolled));

        const full = row.insertCell();
        full.className = `r table-row-third ${fullSections ? 'fl' : 'mute'}`;
        full.dataset.value = String(fullSections);
        full.textContent = `${formatNumber(fullSections)}/${formatNumber(sections)}`;
        if (gainHeader) {
            const gain = courseGain(department);
            const cell = row.insertCell();
            cell.className = `r table-row-second-secondary ${gain < 0 ? 'fl' : 'up'}`;
            cell.dataset.value = String(gain ?? '');
            cell.textContent = gain === null ? '' : formatDelta(gain);
        }
    }

    section.append(enhanceTable(table));
    return section;
}
