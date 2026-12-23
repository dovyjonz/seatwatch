import { formatAstanaTime, formatCountdown, formatTime } from '../model/format.mjs';
import { getSlotState, getSlots, nextSlotChange, openSlotLabel, readerOpening, slotCloses, slotLabel, toInstant } from '../model/slots.mjs';
import { profileYear } from '../model/priority.mjs';
import type { Profile } from '../model/profile.mjs';
import { chevron, textButton } from './controls';

const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
});
const monthDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Almaty', day: 'numeric', month: 'short' });
const compactDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', day: 'numeric', month: 'numeric',
});

type Milestone = { kind: 'slot' | 'deadline'; time: string; round: string | null; group: string | null; label: string };
type SlotSummary = {
    semester: string;
    asOf: string;
    openSlotIndex: number | null;
    termEnd: string | null;
    milestones: readonly Milestone[];
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
}

function shortDay(value: string) {
    return day.format(toInstant(value)).replace(',', '');
}

function time(value: string, text = formatTime(toInstant(value))) {
    const element = node('time', text);
    element.dateTime = value;
    return element;
}

function fillCell(cell: HTMLElement, index: number, active: number | null, ended: boolean) {
    cell.dataset.milestone = String(index);
    if (ended || (active !== null && index < active)) cell.classList.add('past');
    if (!ended && active === index) cell.setAttribute('aria-current', 'step');
    const you = node('span', ' You', 'slot-you');
    you.hidden = true;
    return you;
}

function timetable(milestones: readonly Milestone[], active: number | null, ended: boolean) {
    const desktop = node('ol', '', 'slot-desktop');
    desktop.setAttribute('role', 'list');
    desktop.setAttribute('aria-label', 'All slots');
    desktop.style.setProperty('--milestone-count', String(milestones.length));

    const rounds: { group: string; label: string; entries: { slot: Milestone; index: number }[] }[] = [];
    let previousLabel = '';
    for (const [index, slot] of milestones.entries()) {
        const group = slot.kind === 'slot' ? slot.round : slot.label;
        // Deadlines drop the weekday so "Drop 26 Aug" fits one strip column.
        const label = `${group} ${slot.kind === 'slot' ? shortDay(slot.time) : monthDay.format(toInstant(slot.time))}`;
        const previous = rounds.at(-1);
        if (group === previous?.group) previous.entries.push({ slot, index });
        else rounds.push({ group, label, entries: [{ slot, index }] });

        const cell = node('li');
        const you = fillCell(cell, index, active, ended);
        const timeLine = node('span', slot.group ? `${slot.group} ` : '', 'slot-time');
        timeLine.append(time(slot.time), you);
        cell.append(node('span', label === previousLabel ? '' : label, 'slot-date'), timeLine);
        desktop.append(cell);
        previousLabel = label;
    }

    const mobile = node('table', '', 'slot-mobile grid-table');
    mobile.setAttribute('aria-label', 'All slots');
    const groups = rounds.find(round => round.entries.length === Math.max(...rounds.map(row => row.entries.length)))
        ?.entries.map(({ slot }) => slot.group) ?? [];
    const head = mobile.createTHead().insertRow();
    const lead = node('th');
    lead.className = 'first-slot-col';
    lead.scope = 'col';
    lead.append(node('span', 'Priority', 'sr-only'));
    head.append(lead);
    for (const group of groups) {
        const th = node('th', group ?? 'Time');
        th.scope = 'col';
        head.append(th);
    }
    const body = mobile.createTBody();
    for (const round of rounds) {
        const row = body.insertRow();
        const heading = node('th', round.label);
        heading.scope = 'row';
        row.append(heading);
        const firstDay = shortDay(round.entries[0].slot.time);
        const single = round.entries.length === 1;
        let column = 0;
        for (const { slot, index } of round.entries) {
            const cell = row.insertCell();
            // A merged group such as "Y3+" spans every column up to its own year ("Y4+", "Y3").
            const target = slot.group?.endsWith('+') ? groups.indexOf(slot.group.slice(0, -1)) : -1;
            // P3 and the deadlines are the same for every year, so they don't belong to the first one.
            const everyYear = single && (!slot.group || slot.group === 'ALL') && groups.length > 1;
            if (everyYear) cell.colSpan = groups.length;
            else if (!single && target > column) cell.colSpan = target - column + 1;
            const expected = groups[column];
            column += cell.colSpan;
            const you = fillCell(cell, index, active, ended);
            const laterDay = firstDay !== shortDay(slot.time);
            const label = formatTime(toInstant(slot.time));
            const date = laterDay ? `${compactDate.format(toInstant(slot.time))} ` : '';
            const when = time(slot.time, date + label);
            when.setAttribute('aria-label', `${slotLabel(slot)}, ${shortDay(slot.time)} ${label}`);
            if (!single && slot.group && slot.group !== expected) cell.append(`${slot.group} `);
            if (everyYear) cell.append('All years ');
            cell.append(when, you);
        }
        if (column < groups.length) row.insertCell().colSpan = groups.length - column;
    }
    const result = node('div', '', 'slot-body');
    result.append(desktop, mobile);
    return result;
}

export function renderSlotStrip(
    summary: SlotSummary,
    options: { isLatest: boolean; now?: number; manifestStale?: boolean },
) {
    const state = getSlotState(summary, options);
    const { milestones, termState, browserMilestoneIndex, now, stale } = state;
    const strip = node('div', '', 'registration-strip');
    strip.dataset.termState = termState;

    const line = node('span', '', 'slot-text');
    const stamp = node('span', `Last change found ${shortDay(summary.asOf)} ${formatTime(toInstant(summary.asOf))}`, 'stamp meta');
    if (milestones.length) {
        const details = node('details', '', 'slot-toggle');
        details.open = document.querySelector<HTMLElement>('.top').dataset.page === 'overview'
            && document.documentElement.dataset.frame !== 'mini' && matchMedia('(width >= 600px)').matches;
        const heading = node('summary', '', 'slotline');
        const action = node('span', 'All slots', 'slot-action');
        action.append(chevron());
        heading.append(line, action, stamp);
        details.append(heading, timetable(milestones, browserMilestoneIndex, termState === 'ended'));
        strip.append(details);
    } else {
        const heading = node('div', '', 'slotline');
        heading.append(line, stamp);
        strip.append(heading);
    }

    if (termState === 'live' && (stale || options.manifestStale)) {
        strip.append(node('p', `Data as of ${formatAstanaTime(summary.asOf, now)}. Seat counts update when the registrar publishes a new file.`, 'slot-stale meta'));
    }
    updateSlotLine(strip, summary, state, -1);
    return strip;
}

function updateSlotLine(strip: HTMLElement, summary: SlotSummary, state: ReturnType<typeof getSlotState>, yours: number) {
    const { termState, now, milestones, browserMilestoneIndex } = state;
    const line = strip.querySelector('.slot-text');
    const dateTime = document.createElement('strong');
    line.replaceChildren();
    if (!milestones.length && !summary.termEnd) {
        line.append("Registration times for this term weren't recorded.");
    } else if (termState === 'ended') {
        line.append('Registration closed');
        const close = summary.termEnd ?? milestones.at(-1)?.time;
        if (close) {
            dateTime.append(time(close, `${shortDay(close)} ${formatTime(toInstant(close))}`));
            line.append(dateTime);
        }
    } else if (termState === 'before') {
        const opening = milestones[yours] ?? milestones[0];
        if (!opening) {
            line.append('Registration dates pending');
            return;
        }
        dateTime.append(time(opening.time, `${shortDay(opening.time)} ${formatTime(toInstant(opening.time))}`));
        const countdown = node('span', formatCountdown(toInstant(opening.time) - now));
        if (yours >= 0) countdown.dataset.you = '';
        line.append(yours >= 0 ? 'Your slot' : 'First slot', dateTime, countdown);
    } else {
        const active = milestones[browserMilestoneIndex];
        const next = milestones[browserMilestoneIndex + 1];
        const closes = active.kind === 'slot' ? slotCloses(getSlots(summary), active) : null;
        const closed = closes !== null && closes <= now;
        dateTime.textContent = closed ? `${active.round} closed`
            : active.kind === 'slot' ? openSlotLabel(getSlots(summary), active) : `${slotLabel(active)} now`;
        line.append(dateTime);
        if (next) {
            const at = formatAstanaTime(next.time, now);
            // A slot stays open while its round goes on. Kept short: the line has to fit a phone.
            line.append(node('span', next.kind === 'deadline'
                ? `${next.label} ${monthDay.format(toInstant(next.time))} ${formatTime(toInstant(next.time))}`
                : closed ? `${slotLabel(next)} opens ${at}`
                    : next.round === active.round ? `${next.group} opens ${at}`
                        : `closes ${formatAstanaTime(closes, now)}`));
        }
    }
}

/**
 * Reload when a slot opens or a round closes, so everything that depends on the reader's
 * slot moves on together. Waits while the reader is filling in a field.
 */
export function reloadWhenSlotsChange(summary: SlotSummary, isLatest: boolean) {
    const change = isLatest ? nextSlotChange(summary, Date.now()) : null;
    if (change === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
        clearTimeout(timer);
        const wait = change - Date.now();
        // Browsers overflow delays above 24 days, and pause timers in sleeping tabs.
        if (wait > 0) timer = setTimeout(check, Math.min(wait, 86_400_000));
        else if (!document.activeElement?.matches('input, select, textarea')) location.reload();
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    document.addEventListener('focusout', () => setTimeout(check));
    check();
}

/** A course supplies an exact slot label, or null when its reader has no slot. */
export function highlightProfileSlots(strip: HTMLElement, summary: SlotSummary, profile: Profile | null, courseSlot?: string | null) {
    const ended = strip.dataset.termState === 'ended';
    const cells = [...strip.querySelectorAll<HTMLElement>('[data-milestone]')];
    let own = courseSlot;
    if (own === undefined && profile) {
        const slot = readerOpening(getSlots(summary), profileYear(profile.year), 'P1', Date.now());
        own = slot && slotLabel(slot);
    }
    const yours = !profile || ended ? -1
        : summary.milestones.findIndex(slot => slot.kind === 'slot' && slotLabel(slot) === own);
    for (const cell of cells) {
        const active = Number(cell.dataset.milestone) === yours;
        cell.toggleAttribute('data-you', active);
        cell.classList.toggle('highlight', active);
        cell.querySelector<HTMLElement>('.slot-you').hidden = !active;
    }
    if (strip.dataset.termState === 'before') {
        updateSlotLine(strip, summary, getSlotState(summary), yours);
    }
}

export function renderLoadError(semester: string) {
    const message = 'Couldn’t load registration data.';
    const block = node('div', '', 'state-message cluster');
    const reload = textButton('Reload');
    reload.addEventListener('click', () => location.reload());
    block.append(node('p', message), reload);
    const status = document.getElementById('status');
    if (status) status.textContent = `${semester}. ${message}`;
    return block;
}
