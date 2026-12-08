import '../ui/components.css';
import { formatAstanaTime, formatCountdown, formatNumber, formatTime } from '../model/format.mjs';
import { getSlotState, phoneSlotWindow, toInstant } from '../model/slots.mjs';

const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
});

type SlotSummary = {
    semester: string;
    asOf: string;
    openSlotIndex: number | null;
    termEnd: string | null;
    milestones: readonly {
        kind: 'slot' | 'deadline';
        time: string;
        round: string | null;
        group: string | null;
    }[];
    slotRecap: readonly { slotIndex: number; filled: number }[];
    totals: { fullSections: number };
};

function textElement<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className: string) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
}

function renderClock(summary: SlotSummary, termState: string, now: number) {
    const clock = document.createElement('div');
    clock.className = 'slot-clock';
    // Before the first slot there is nothing live to count down to, so show the data time.
    const clockTime = termState === 'before' ? toInstant(summary.asOf) : now;
    clock.append(
        textElement('span', summary.semester, 'lab slot-term'),
        textElement('span', termState === 'ended' ? 'Ended' : formatTime(clockTime), 'clock'),
    );
    if (termState !== 'ended') {
        clock.append(textElement('span', date.format(clockTime).replace(',', ''), 'small slot-date'));
    }
    return clock;
}

/** Slot strip (spec §4.5), one cell per slot; phones show a 4-slot window. */
export function renderSlotStrip(
    summary: SlotSummary, options: { isLatest: boolean; now?: number; manifestStale?: boolean },
) {
    const state = getSlotState(summary, options);
    const { slots, termState, browserOpenSlotIndex, now, stale } = state;
    const { start, end } = phoneSlotWindow(state);
    const open = termState === 'ended' ? slots.length : browserOpenSlotIndex ?? -1;
    const clockReference = termState === 'before' ? toInstant(summary.asOf) : now;
    const filledBySlot = new Map(summary.slotRecap.map(recap => [recap.slotIndex, recap.filled]));

    const list = document.createElement('ol');
    list.className = 'slots';
    // Safari drops list semantics from unstyled lists.
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Registration slots');

    for (const [index, slot] of slots.entries()) {
        const previous = slots[index - 1];
        const cell = document.createElement('li');
        cell.className = 'slot';
        if (index < start || index >= end) cell.classList.add('slot--off-phone');
        if (previous && previous.round !== slot.round) cell.classList.add('slot--boundary');
        // The day name shows only on the first slot of a new day.
        const desktopLabel = formatAstanaTime(slot.time, previous?.time ?? slot.time);
        const time = textElement('time', desktopLabel, 'slot-time');
        time.dateTime = slot.time;
        // The phone window can start mid-day, so its first cell names the day unless it is the clock's day.
        const phoneLabel = index === start ? formatAstanaTime(slot.time, clockReference) : desktopLabel;
        if (phoneLabel !== desktopLabel) {
            time.replaceChildren(
                textElement('span', desktopLabel, 'slot-time-wide'),
                textElement('span', phoneLabel, 'slot-time-phone'),
            );
        }
        const label = textElement('span', `${slot.group} `, 'slot-group');
        label.append(textElement('span', slot.round, 'slot-round'));

        let text = '';
        if (index < open) {
            cell.classList.add('done');
            const filled = filledBySlot.get(index);
            // Slots that opened after the build have no recap yet.
            if (filled !== undefined) text = `${formatNumber(filled)} full`;
        } else if (index === open) {
            cell.classList.add('now');
            cell.setAttribute('aria-current', 'step');
            text = `open, ${formatNumber(summary.totals.fullSections)} full`;
        } else if (index === open + 1) {
            text = formatCountdown(toInstant(slot.time) - now);
        }
        cell.append(time, label, textElement('span', text, 'slot-state'));
        list.append(cell);
    }

    const band = document.createElement('div');
    band.className = 'slot-band';
    band.append(renderClock(summary, termState, now), list);

    const strip = document.createElement('div');
    strip.className = 'slot-strip';
    strip.dataset.termState = termState;
    strip.append(band);
    if (termState === 'live' && (stale || options.manifestStale)) {
        strip.append(renderStaleLine(summary.asOf, now));
    }
    return strip;
}

/** Shown under the strip in `live` when the build is behind the browser clock. */
function renderStaleLine(asOf: string, now = Date.now()) {
    const text = `Data as of ${formatAstanaTime(asOf, now)}. Seats update here when the registrar file changes.`;
    return textElement('p', text, 'stale caption');
}

/** Load error block; the message also goes to the page's `#status` live region. */
export function renderLoadError(semester: string) {
    const message = `Couldn't load ${semester} data. Reload the page to try again.`;
    const block = document.createElement('div');
    block.className = 'load-error';
    const reload = textElement('button', 'Reload', 'btn');
    reload.type = 'button';
    reload.addEventListener('click', () => location.reload());
    block.append(textElement('p', message, 'small'), reload);
    const status = document.getElementById('status');
    if (status) status.textContent = message;
    return block;
}
