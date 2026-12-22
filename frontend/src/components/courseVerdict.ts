import type { loadForecast } from '../model/manifestData.mjs';
import { reasons } from '../model/forecast.mjs';
import { formatAstanaTime, formatNumber } from '../model/format.mjs';
import { courseVerdictCopy } from '../model/courseVerdict.mjs';
import { hasNoSeats, NO_SEATS } from '../model/status.mjs';
import { OVERRIDE_VALUES } from '../model/profile.mjs';
import { PRIORITY_STATUS_LABELS, type registrationFor } from '../model/priority.mjs';
import type { courseForecast, forecastSlot } from '../model/registrationForecast.mjs';
import { textButton } from './controls';
import { element } from './courseMarkup';
import { forecastExplanation } from './forecastExplanation';
import { renderVerdictBlock } from './verdictBlock';

export type Registration = ReturnType<typeof registrationFor>;
export type Forecast = Awaited<ReturnType<typeof loadForecast>>;

export function verdictTone(outcome: string): 'open' | 'risky' | 'full' | undefined {
    return { 'likely open': 'open', risky: 'risky', 'likely full': 'full', full: 'full' }[outcome] as
        'open' | 'risky' | 'full' | undefined;
}

export const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const slotDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function renderCourseVerdict({ registration, slot, forecast, prediction, seats, priorityList,
    viewProfessors, setOverride, openPanel, focus, openProfile }:
    {
        registration: Registration; slot: ReturnType<typeof forecastSlot>;
        forecast?: { data: Forecast; course: Forecast['courses'][string] };
        prediction: ReturnType<typeof courseForecast>;
        seats: { left: number; capacity: number; gone: boolean; limitingType?: string; openTime?: string };
        setOverride(value: string | null): void;
        priorityList: HTMLDivElement;
        viewProfessors?: () => void;
        openPanel?: string;
        focus?: 'reset' | 'override';
        openProfile(button: HTMLElement): void;
    }) {
    const result = registration;
    const outcome = prediction?.best.outcome;
    const fullLabel = seats.limitingType ? `${seats.limitingType}: full` : 'Full';
    const noSeats = hasNoSeats(seats.capacity, seats.gone);
    const liveStatus = seats.gone ? 'Gone' : noSeats ? NO_SEATS : seats.left <= 0 ? fullLabel
        : `${seats.limitingType ? `${seats.limitingType}: ` : ''}${formatNumber(seats.left)} left`;
    const label = slot.opened ? liveStatus
        : result.status === 'notListed' ? 'Not open to you'
            : result.status === 'permission' ? 'Permission only'
                : seats.gone ? 'Gone' : noSeats ? NO_SEATS : seats.left <= 0 ? fullLabel : outcome ? sentenceCase(outcome)
                    : PRIORITY_STATUS_LABELS[result.status] ?? (result.status === 'round' ? 'Forecast unavailable' : 'Can I register?');
    const copy = courseVerdictCopy(result, slot, prediction);
    const caption = document.createDocumentFragment();
    if (copy.permissionNote) caption.append(copy.permissionNote);
    if (result.slot) {
        const when = new Date(slot.opensAt);
        const formatted = slotDate.format(when).replace(',', '');
        const time = element('time', formatted);
        time.dateTime = when.toISOString();
        const context = element('span', '', 'verdict-slot');
        context.append('At your slot, ', element('strong', result.label), ', ', time, copy.timeSuffix);
        caption.append(context);
    }
    const spread = copy.showForecast && outcome && prediction.count < prediction.total
        ? `${prediction.count} of ${prediction.total} sections ${outcome} at your slot.` : '';
    const context = [
        slot.opened ? `Your slot has opened. ${seats.left === 0 && !noSeats ? 'Full now. ' : ''}${result.slot.time === seats.openTime
            ? 'Open now.' : `Opened ${formatAstanaTime(result.slot.time, slot.now)}.`}` : '',
        spread, copy.fill ? `${sentenceCase(copy.fill)}.` : '',
        result.overridden ? 'You set this slot.' : '',
    ].filter(Boolean).join(' ');
    if (context) caption.append(caption.childNodes.length ? ` ${context}` : context);

    const why = element('div');
    if (outcome && prediction && forecast) {
        const list = element('ul', '', 'reasons');
        for (const reason of reasons({ status: result.status, slot: result.label }, forecast.course,
            prediction.best.code, 3, { semester: forecast.data.semester, capacity: prediction.best.capacity })) {
            list.append(element('li', reason));
        }
        if (list.childElementCount) why.append(list);
    }

    const details = why.childElementCount ? [{ label: 'Why', content: why }] : [];
    if (forecast && copy.showForecast) {
        details.push({ label: 'How it works', content: forecastExplanation(forecast.data) });
    }
    details.push({ label: 'Priority list', content: priorityList });
    if (result.status && (!copy.permissionNote || result.overridden)) {
        const overrides = element('div');
        const group = element('div', '', 'verdict-options cluster');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', 'Set your priority');
        ['P1', 'P2', 'P3', 'Permission', 'Not open'].forEach((name, index) => {
            const option = textButton(name, 'tab hit');
            const value = OVERRIDE_VALUES[index];
            option.setAttribute('aria-pressed', String(Boolean(result.overridden && (value === result.status || value === `P${result.round}`))));
            option.addEventListener('click', () => setOverride(value));
            group.append(option);
        });
        overrides.append(group);
        if (result.overridden) {
            const note = element('p', 'You set this slot. ', 'meta');
            const reset = textButton('Reset');
            reset.dataset.reset = '';
            reset.addEventListener('click', () => setOverride(null));
            note.append(reset);
            overrides.append(note);
        }
        details.push({ label: 'Edit slot', content: overrides });
    }

    const tone = slot.opened && seats.left > 0 && !seats.gone ? 'open' : verdictTone(label.toLowerCase());
    const block = renderVerdictBlock({ verdict: label, tone, caption: caption.childNodes.length ? caption : undefined, details });
    if (forecast?.course.tiersChanged && copy.showForecast) block.querySelector('.links').before(element('p',
        'The forecast uses an older priority list.', 'meta'));
    if (copy.permissionNote && viewProfessors) {
        const links = block.querySelector('.links') ?? block.appendChild(element('div', '', 'cluster links'));
        const command = textButton('View professors', 'tbtn hit action');
        command.addEventListener('click', viewProfessors);
        links.prepend(command);
    }
    block.id = 'course-register';
    block.setAttribute('aria-label', 'Registration verdict');
    if (!result.status) {
        const setup = textButton('Set your year and major');
        setup.addEventListener('click', () => openProfile(setup));
        const links = block.querySelector('.links') ?? block.appendChild(element('div', '', 'cluster links'));
        links.prepend(setup);
    }
    const body = block.querySelector<HTMLElement>('.verdict-detail');
    for (const [index, button] of block.querySelectorAll<HTMLButtonElement>('.links [aria-expanded]').entries()) {
        const panel = details[index].label;
        if (panel === (focus ? 'Edit slot' : openPanel)) button.click();
        if (focus && panel === 'Edit slot') {
            const target = focus === 'reset' ? body.querySelector<HTMLButtonElement>('[data-reset]') : button;
            requestAnimationFrame(() => target?.focus({ preventScroll: true }));
        }
    }
    return block;
}
