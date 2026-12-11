import { formatAstanaTime, formatDelta, formatNumber } from '../model/format.mjs';
import { getSlotState, recapMilestones, slotGroupLabel, slotLabel, toInstant } from '../model/slots.mjs';
import { enableTableSort, wrapTable } from './table';

type SlotRecap = {
    slotIndex: number;
    taken: number;
    filled: number;
};

export function renderSlotRecap(
    recap: readonly SlotRecap[],
    state: ReturnType<typeof getSlotState>,
    beforeCopy: string,
) {
    const section = document.createElement('section');
    section.setAttribute('aria-labelledby', 'overview-recap-heading');
    section.innerHTML = '<div class="h2"><h2 id="overview-recap-heading">Slots so far</h2>'
        + '<span class="lab">Seats taken</span></div>';

    if (state.termState === 'before' || !recap.length) {
        const empty = document.createElement('p');
        empty.className = 'overview-activity-note mute';
        empty.textContent = state.termState === 'before' ? beforeCopy : 'No slot activity recorded yet.';
        section.append(empty);
        return section;
    }

    const table = document.createElement('table');
    table.className = 'overview-recap';
    table.innerHTML = '<caption class="visually-hidden">Seats taken by slot</caption>'
        + '<thead><tr><th scope="col" data-type="number" aria-sort="ascending">Slot</th>'
        + '<th scope="col" class="r" data-type="number">Taken</th>'
        + '<th scope="col" class="r" data-type="number">Filled</th></tr></thead>';
    const body = table.createTBody();

    const milestones = recapMilestones(state.milestones);
    for (const { slotIndex, taken, filled } of recap) {
        const slot = milestones[slotIndex];
        const live = state.termState === 'live';
        const open = live && slot === state.milestones[state.buildMilestoneIndex];
        const row = body.insertRow();
        if (open) row.className = 'overview-recap-open';

        const label = document.createElement('th');
        label.scope = 'row';
        label.dataset.value = String(slotIndex);
        const group = document.createElement('b');
        group.textContent = live && slot.kind === 'slot' ? slotGroupLabel(slot) : slotLabel(slot);
        label.append(group);
        if (live) {
            const time = document.createElement('time');
            time.dateTime = new Date(toInstant(slot.time)).toISOString();
            time.className = 'mute';
            time.textContent = formatAstanaTime(slot.time, state.now);
            label.append(' ', time);
        }
        row.append(label);

        const seats = row.insertCell();
        seats.className = 'r';
        seats.dataset.value = String(taken);
        seats.textContent = open ? `${formatDelta(taken) || '0'} so far` : formatDelta(taken);
        const full = row.insertCell();
        full.className = 'r fl';
        full.dataset.value = String(filled);
        full.textContent = formatNumber(filled);
    }
    enableTableSort(table);
    section.append(wrapTable(table));
    return section;
}
