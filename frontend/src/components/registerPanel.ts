import { formatAstanaTime, formatCountdown } from '../model/format.mjs';
import { OVERRIDE_VALUES } from '../model/profile.mjs';
import { PRIORITY_STATUS_LABELS, type registrationFor } from '../model/priority.mjs';
import { toInstant } from '../model/slots.mjs';
import { renderStatusTag } from './tags';

export type Registration = ReturnType<typeof registrationFor>;
const tiers = ['1st priority', '2nd priority', '3rd priority', '4th priority'];

function text<K extends keyof HTMLElementTagNameMap>(tag: K, value: string, className = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = value;
    return node;
}

function button(label: string, className: string) {
    const control = text('button', label, className);
    control.type = 'button';
    return control;
}

const stamp = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const slotStamp = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function slotCell(result: Registration, left: HTMLTableCellElement) {
    const label = result.status === 'round' ? (result.overridden ? `P${result.round}` : result.label)
        : ({ permission: 'perm', notListed: 'not listed', unknown: '?' }[result.status] ?? '—');
    const shown = label + (result.overridden ? '*' : '');
    const cell = text('td', shown, 'r registration-cell');
    cell.setAttribute('role', 'cell');
    const description = result.slot ? `${label} · ${slotStamp.format(toInstant(result.slot.time))}`
        : PRIORITY_STATUS_LABELS[result.status] ?? label;
    cell.title = description + (result.overridden ? ' · set by you' : '');
    if (result.slot) {
        cell.append(text('span', formatAstanaTime(result.slot.time, Date.now()), 'caption mute'));
    }
    left.querySelector('.registration-phone')?.remove();
    const phone = text('span', shown, 'registration-phone');
    phone.title = cell.title;
    left.append(phone);
    return cell;
}

export function renderRegisterPanel(
    root: HTMLElement, result: Registration, fetchedAt: string, now: number,
    seats: { left: number; capacity: number; gone: boolean; activeSlotTime?: string },
    profileButton: () => HTMLButtonElement,
    setOverride: (override: string | null) => void,
    focusTarget?: 'override' | 'reset',
) {
    const heading = text('h2', PRIORITY_STATUS_LABELS[result.status] ?? 'Can I register?', 'register-heading');
    heading.id = 'register-heading';
    // Ticket 30 can render a verdict here in place of the heading.
    const status = text('div', '', 'register-status');
    status.append(heading);
    if (result.status === 'round') {
        const start = result.slot ? toInstant(result.slot.time) : null;
        status.append(text('p', start === null ? result.label : `${result.label} · ${slotStamp.format(start).replace(',', '')}`, 'register-slot display'));
        if (start !== null && start > now) {
            status.append(text('p', formatCountdown(start - now), 'caption mute'));
        } else if (start !== null) {
            const current = text('div', '', 'register-actions');
            current.append(
                renderStatusTag(seats.left, seats.capacity, seats.gone),
                text('span', result.slot.time === seats.activeSlotTime
                    ? 'open now' : `opened ${formatAstanaTime(start, now)}`, 'caption mute'),
            );
            status.append(current);
        }
    } else if (!result.status) {
        status.append(text('p', 'Set your year and major to see your slot', 'small'), profileButton());
    }

    const controls = text('div', '', 'register-controls');
    const why = result.matchedText && !result.overridden
        ? `Why P${result.round}: ${tiers[result.tier - 1]} — ${result.matchedText}` : '';
    if (why) controls.append(text('p', why, 'small'));
    const override = text('details', '', 'register-override');
    const toggle = text('summary', 'Not right? Set your round', 'profile-link');
    const group = text('div', '', 'seg register-options');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Set your round');
    for (const [index, label] of ['P1', 'P2', 'P3', 'Permission', 'Not open'].entries()) {
        const pick = button(label, 'btn');
        pick.addEventListener('click', () => setOverride(OVERRIDE_VALUES[index]));
        group.append(pick);
    }
    override.append(toggle, group);
    const reset = button('Reset', 'profile-link');
    reset.addEventListener('click', () => setOverride(null));
    if (result.status) {
        if (result.overridden) {
            const marker = text('div', '', 'register-actions');
            marker.append(text('span', 'set by you', 'caption mute'), reset);
            controls.append(marker);
        }
        controls.append(override);
    }

    if (result.tiers.length) {
        const details = text('details', '', 'register-tiers');
        details.open = result.status === 'notListed';
        const list = text('dl', '');
        result.tiers.forEach((tier, index) => {
            list.append(text('dt', tiers[index], 'lab'), text('dd', tier || '—', 'small'));
        });
        details.append(text('summary', 'Who registers when', 'profile-link'), list);
        controls.append(details);
    }
    controls.append(text('p', `Priorities as of ${stamp.format(toInstant(fetchedAt))}`, 'caption mute'));
    root.replaceChildren(status, controls);
    root.hidden = false;
    if (focusTarget === 'override') (result.status ? toggle : status.querySelector('button'))?.focus({ preventScroll: true });
    if (focusTarget === 'reset') reset.focus({ preventScroll: true });
}
