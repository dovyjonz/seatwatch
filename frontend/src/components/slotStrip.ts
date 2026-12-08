import '../ui/components.css';
import { formatAstanaTime, formatCountdown, formatNumber, formatTime } from '../model/format.mjs';
import { getSlotState, phoneMilestoneWindow, readYourSlot, saveYourSlot, slotLabel, toInstant } from '../model/slots.mjs';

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
        label: string;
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

function renderSlotPicker(slots: SlotSummary['milestones'], onChange?: (slot: string | null) => void) {
    const label = textElement('label', 'Your slot:', 'slot-choice small');
    const select = document.createElement('select');
    select.append(new Option('None', ''), ...slots.map(slot => new Option(slotLabel(slot), slotLabel(slot))));
    select.value = readYourSlot(slots) ?? '';
    select.addEventListener('change', () => {
        const slot = select.value || null;
        saveYourSlot(slot, undefined);
        onChange?.(slot);
    });
    label.append(select);
    return label;
}

/** One cell per milestone, with a four-cell window on phones. */
export function renderSlotStrip(
    summary: SlotSummary,
    options: { isLatest: boolean; now?: number; manifestStale?: boolean; onSlotChange?: (slot: string | null) => void },
) {
    const state = getSlotState(summary, options);
    const { milestones, slots, termState, browserMilestoneIndex, now, stale } = state;
    const active = browserMilestoneIndex ?? 0;
    const { start, end } = phoneMilestoneWindow(state);
    const clockReference = termState === 'before' ? toInstant(summary.asOf) : now;
    const filledBySlot = new Map(summary.slotRecap.map(recap => [recap.slotIndex, recap.filled]));

    const list = document.createElement('ol');
    list.className = 'slots';
    // Safari drops list semantics from unstyled lists.
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Registration milestones');

    let slotIndex = -1;
    for (const [index, slot] of milestones.entries()) {
        const previous = milestones[index - 1];
        const isSlot = slot.kind === 'slot';
        if (isSlot) slotIndex++;
        const cell = document.createElement('li');
        cell.className = 'slot';
        if (index < start || index >= end) cell.classList.add('slot--off-phone');
        if (isSlot && previous && previous.round !== slot.round) cell.classList.add('slot--boundary');
        // The day name shows only on the first slot of a new day.
        const desktopLabel = formatAstanaTime(slot.time, toInstant(previous?.time ?? slot.time));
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
        const label = textElement('span', isSlot ? `${slot.group} ` : slot.label, 'slot-group');
        if (isSlot) label.append(textElement('span', slot.round, 'slot-round'));

        let text = '';
        const done = termState === 'ended' || index < active;
        if (done) {
            cell.classList.add('done');
            const filled = isSlot ? filledBySlot.get(slotIndex) : undefined;
            // Slots that opened after the build have no recap yet.
            if (filled !== undefined) text = `${formatNumber(filled)} full`;
        } else if (index === active) {
            cell.classList.add('now');
            cell.setAttribute('aria-current', 'step');
            if (browserMilestoneIndex === null) text = formatCountdown(toInstant(slot.time) - now);
            else if (isSlot) text = `open, ${formatNumber(summary.totals.fullSections)} full`;
        } else if (browserMilestoneIndex !== null && index === active + 1) {
            text = formatCountdown(toInstant(slot.time) - now);
        }
        cell.append(time, label, textElement('span', text, 'slot-state'));
        list.append(cell);
    }

    const band = document.createElement('div');
    band.className = 'slot-band';
    const clock = renderClock(summary, termState, now);
    clock.append(renderSlotPicker(slots, options.onSlotChange));
    band.append(clock, list);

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
