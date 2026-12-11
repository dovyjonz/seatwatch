import { formatAstanaTime, formatDelta, formatNumber } from '../model/format.mjs';
import { getSlotState, slotGroupLabel, toInstant } from '../model/slots.mjs';
import { renderSeatBar } from './seatStrip';
import { enableTableSort, wrapTable } from './table';

type SlotRecap = {
    slotIndex: number;
    takenFirst5m: number | null;
    takenRest: number;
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
        + '<th scope="col" data-type="number">First 5 min</th>'
        + '<th scope="col" class="r" data-type="number">Rest</th>'
        + '<th scope="col" class="r" data-type="number">Filled</th></tr></thead>';
    const body = table.createTBody();

    for (const { slotIndex, takenFirst5m, takenRest, filled } of recap) {
        const slot = state.slots[slotIndex];
        const live = state.termState === 'live';
        const open = live && slotIndex === state.buildOpenSlotIndex;
        const row = body.insertRow();
        if (open) row.className = 'overview-recap-open';

        const label = document.createElement('th');
        label.scope = 'row';
        label.dataset.value = String(slotIndex);
        const group = document.createElement('b');
        group.textContent = live ? slotGroupLabel(slot) : `${slot.round} ${slot.group}`;
        label.append(group);
        if (live) {
            const time = document.createElement('time');
            time.dateTime = new Date(toInstant(slot.time)).toISOString();
            time.className = 'mute';
            time.textContent = formatAstanaTime(slot.time, state.now);
            label.append(' ', time);
        }
        row.append(label);

        const first = row.insertCell();
        first.dataset.value = String(takenFirst5m ?? '');
        if (takenFirst5m === null) {
            first.textContent = '—';
        } else {
            const content = document.createElement('span');
            content.className = 'overview-first-five';
            if (takenFirst5m >= 0 && takenRest >= 0 && takenFirst5m + takenRest > 0) {
                const bar = renderSeatBar(takenFirst5m, takenFirst5m + takenRest);
                bar.setAttribute('aria-hidden', 'true');
                content.append(bar);
            }
            if (!content.hasChildNodes()) content.classList.add('overview-first-five--no-bar');
            content.append(formatNumber(takenFirst5m));
            first.append(content);
        }

        const rest = row.insertCell();
        rest.className = 'r mute';
        rest.dataset.value = String(takenRest);
        rest.textContent = open ? `${formatNumber(takenRest)} so far` : formatDelta(takenRest);
        const full = row.insertCell();
        full.className = 'r fl';
        full.dataset.value = String(filled);
        full.textContent = formatNumber(filled);
    }
    enableTableSort(table);
    section.append(wrapTable(table));
    return section;
}
