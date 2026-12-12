import type { loadForecast } from '../manifestData.mjs';
import { fillsByText, reasons } from '../model/forecast.mjs';
import { formatAstanaTime, formatCountdown, formatNumber } from '../model/format.mjs';
import { OVERRIDE_VALUES } from '../model/profile.mjs';
import { PRIORITY_STATUS_LABELS, type registrationFor } from '../model/priority.mjs';
import type { courseForecast } from '../model/registrationForecast.mjs';
import { toInstant } from '../model/slots.mjs';
import { renderStatusTag, renderTag } from './tags';

export type Registration = ReturnType<typeof registrationFor>;
export type Forecast = Awaited<ReturnType<typeof loadForecast>>;
type CoursePrediction = ReturnType<typeof courseForecast>;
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
const forecastDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', day: 'numeric', month: 'short',
});

export function verdictTag(outcome: string) {
    const tone = outcome === 'risky' ? 'fast' : outcome === 'likely full' ? 'full' : '';
    const tag = renderTag(outcome[0].toUpperCase() + outcome.slice(1), tone);
    tag.classList.add('forecast-tag');
    return tag;
}

export function forecastExplanation(forecast: Forecast, open = false) {
    const details = text('details', '', 'forecast-explanation');
    details.id = 'forecast-explanation';
    details.open = open;
    details.append(
        text('summary', 'How the forecast works', 'profile-link'),
        text('p', 'Forecasts use past registration at the same slots, matched by professor, along with priority lists and class sizes.', 'small'),
        text('p', 'Likely open stays open about 9 times in 10. Risky fills roughly half the time. Likely full fills at least 3 times in 4. Round 1 caps at Risky because timing can shift between terms. Check when a section usually fills to see whether it is often full before your slot opens.', 'small'),
        text('p', 'Your slot follows the hourly priority list. Pre-registration forecasts use the seats and sections known on the build date.', 'small'),
    );
    const date = text('a', `Forecast from ${forecastDate.format(toInstant(forecast.builtAt))}`, 'caption mute');
    date.href = '#forecast-explanation';
    date.addEventListener('click', () => { details.open = true; });
    const footer = text('div', '', 'forecast-source');
    footer.append(date, details);
    return footer;
}

export function slotCell(result: Registration, left: HTMLTableCellElement, outcome?: string) {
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
    cell.dataset.value = cell.textContent.trim();
    left.querySelector('.registration-phone')?.remove();
    const phone = text('span', shown, 'registration-phone');
    phone.title = cell.title;
    left.append(phone);
    if (outcome) {
        cell.append(verdictTag(outcome));
        phone.append(verdictTag(outcome));
    }
    return cell;
}

export function renderRegisterPanel(
    root: HTMLElement, result: Registration, fetchedAt: string, now: number,
    seats: { left: number; capacity: number; gone: boolean; activeSlotTime?: string },
    profileButton: () => HTMLButtonElement,
    setOverride: (override: string | null) => void,
    focusTarget?: 'override' | 'reset',
    forecast?: { data: Forecast; course: Forecast['courses'][string]; prediction: CoursePrediction; showSource: boolean },
) {
    const heading = text('h2', PRIORITY_STATUS_LABELS[result.status] ?? 'Can I register?', 'register-heading');
    heading.id = 'register-heading';
    const start = result.slot ? toInstant(result.slot.time) : null;
    const opened = start !== null && start <= now;
    const prediction = forecast?.prediction;
    const outcome = prediction?.best.outcome;
    if (forecast) {
        const label = opened ? 'Your slot has opened' : outcome
            ?? (result.status === 'notListed' ? 'Not open to you' : null);
        if (label) heading.replaceChildren(verdictTag(label));
        else if (seats.left <= 0 && !seats.gone) {
            heading.replaceChildren(renderStatusTag(seats.left, seats.capacity));
        }
    }
    const status = text('div', '', 'register-status');
    status.append(heading);
    if (outcome && prediction.count < prediction.total) {
        status.append(text('p', `${formatNumber(prediction.count)} of ${formatNumber(prediction.total)} sections ${outcome} at ${result.label}`, 'small'));
    }
    if (result.status === 'round') {
        status.append(text('p', start === null ? result.label : `${result.label} · ${slotStamp.format(start).replace(',', '')}`, 'register-slot display'));
        if (start !== null && !opened) {
            status.append(text('p', formatCountdown(start - now), 'caption mute'));
        } else if (opened) {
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
    const slot = result.slot ? result.label : null;
    if (prediction && outcome !== 'permission only') {
        const fill = fillsByText(prediction.latest, slot);
        const label = prediction.latest && slot ? `Usually fills by ${prediction.latest} · ${fill}`
            : fill[0].toUpperCase() + fill.slice(1);
        status.append(text('p', label, 'small'));
    }
    if (outcome) {
        const list = text('ul', '', 'register-reasons small');
        const why = reasons({ status: result.status, slot }, forecast.course, prediction.best.code, 3, {
            semester: forecast.data.semester, capacity: prediction.best.capacity,
        });
        for (const reason of why) list.append(text('li', reason));
        if (why.length) status.append(list);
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
    if (forecast?.showSource) {
        controls.append(forecastExplanation(forecast.data,
            root.querySelector<HTMLDetailsElement>('.forecast-explanation')?.open));
    }
    if (forecast?.course.tiersChanged) {
        controls.append(text('p', 'Priority list updated since forecast — slot is current, forecast may lag', 'caption mute'));
    }
    root.replaceChildren(status, controls);
    root.hidden = false;
    if (focusTarget === 'override') (result.status ? toggle : status.querySelector('button'))?.focus({ preventScroll: true });
    if (focusTarget === 'reset') reset.focus({ preventScroll: true });
}
