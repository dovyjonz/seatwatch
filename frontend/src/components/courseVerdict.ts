import type { loadForecast } from '../manifestData.mjs';
import { forecastTimestampText, reasons } from '../model/forecast.mjs';
import { formatAstanaTime, formatNumber } from '../model/format.mjs';
import { courseVerdictCopy } from '../model/courseVerdict.mjs';
import { OVERRIDE_VALUES, type Profile } from '../model/profile.mjs';
import { PRIORITY_STATUS_LABELS, type priorityGrid, type registrationFor } from '../model/priority.mjs';
import type { courseForecast, forecastSlot } from '../model/registrationForecast.mjs';
import { toInstant } from '../model/slots.mjs';
import { textButton } from './controls';
import { disclosure, element, revealOnPointer } from './courseMarkup';
import { priorityDate, renderCoursePriorityGrid } from './coursePriorityGrid';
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

export function renderCourseVerdict({ registration, slot, forecast, prediction, seats, fetchedAt, code, grid, profile,
    viewProfessors, setOverride, openPanel, focus, openProfile }:
    {
        registration: Registration; slot: ReturnType<typeof forecastSlot>; fetchedAt: string;
        forecast?: { data: Forecast; course: Forecast['courses'][string] };
        prediction: ReturnType<typeof courseForecast>;
        seats: { left: number; capacity: number; gone: boolean; limitingType?: string; openTime?: string };
        setOverride(value: string | null): void;
        code: string;
        grid: ReturnType<typeof priorityGrid>;
        profile: Profile | null;
        viewProfessors?: () => void;
        openPanel?: string;
        focus?: 'reset' | 'override';
        openProfile(button: HTMLElement): void;
    }) {
    const result = registration;
    const outcome = prediction?.best.outcome;
    const liveStatus = seats.gone ? 'Gone' : seats.left <= 0 ? 'Full'
        : `${seats.limitingType ? `${seats.limitingType}: ` : ''}${formatNumber(seats.left)} left`;
    const label = slot.opened ? liveStatus
        : result.status === 'notListed' ? 'Not open to you'
            : result.status === 'permission' ? 'Permission only'
                : seats.gone ? 'Gone' : seats.left <= 0 ? 'Full' : outcome ? sentenceCase(outcome)
                    : PRIORITY_STATUS_LABELS[result.status] ?? (result.status === 'round' ? 'Forecast unavailable' : 'Can I register?');
    const copy = courseVerdictCopy(result, slot, prediction);
    const caption = document.createDocumentFragment();
    if (copy.permissionNote) caption.append(copy.permissionNote);
    if (result.slot) {
        const when = new Date(slot.opensAt);
        const formatted = slotDate.format(when).replace(',', '');
        const time = element('time', formatted);
        time.dateTime = when.toISOString();
        const context = element('span', '', 'register-slot');
        context.append('At your slot, ', element('strong', result.label), ', ', time, copy.timeSuffix);
        caption.append(context);
    }
    const spread = copy.showForecast && outcome && prediction.count < prediction.total
        ? `${prediction.count} of ${prediction.total} sections ${outcome} at your slot.` : '';
    const context = [
        slot.opened ? `Your slot has opened. ${seats.left === 0 ? 'Full now. ' : ''}${result.slot.time === seats.openTime
            ? 'Open now.' : `Opened ${formatAstanaTime(result.slot.time, slot.now)}.`}` : '',
        spread, copy.fill ? `${sentenceCase(copy.fill)}.` : '',
        !result.status ? 'Set your year and major to see your slot.' : '',
        result.overridden ? 'Set by you.' : '',
    ].filter(Boolean).join(' ');
    if (context) caption.append(caption.childNodes.length ? ` ${context}` : context);

    const why = element('div');
    const matched = result.matchedText && !result.overridden ? `Why P${result.round}: ${result.matchedText}`
        : result.status === 'notListed' ? 'The registrar’s priority list has no slot for your profile.' : '';
    if (matched) why.append(element('p', matched));
    if (outcome && prediction && forecast) {
        const list = element('ul', '', 'reasons');
        for (const reason of reasons({ status: result.status, slot: result.label }, forecast.course,
            prediction.best.code, 3, { semester: forecast.data.semester, capacity: prediction.best.capacity })) {
            list.append(element('li', reason));
        }
        if (list.childElementCount) why.append(list);
    }
    const tiers = result.tiers.flatMap((tier, index) => tier ? [`P${index + 1} ${tier}`] : []);
    why.append(element('p', `Priorities as of ${priorityDate.format(toInstant(fetchedAt))}.${
        tiers.length ? ` Who registers when: ${tiers.join(', ')}.` : ''}`, 'meta'));

    const priorityList = grid?.rows.length && disclosure('Priority list', renderCoursePriorityGrid(code, grid, profile, fetchedAt));
    if (priorityList && !copy.permissionNote) why.append(priorityList);
    const details = copy.permissionNote ? [] : [{ label: 'Why', content: why }];
    if (forecast && copy.showForecast) {
        const share = new Intl.NumberFormat('en', { style: 'percent' });
        const cuts = [1, 2, 3].map(priority => {
            const [open, full] = forecast.data.thresholds[priority];
            return `Priority ${priority} uses ${share.format(open)} for Likely open${full === null ? '' : ` and ${share.format(full)} for Likely full`}.`;
        }).join(' ');
        const method = element('div');
        method.append(element('p', forecastTimestampText(forecast.data), 'meta'),
            element('p', 'Forecasts use past registration at the same slots, matched by professor, along with priority lists and class sizes.'),
            element('p', 'Likely open means the chance of filling before your slot is low. Risky means it could fill. Likely full means it usually fills before you can register. Priority 1 has no Likely full band.'),
            element('p', cuts, 'meta'));
        details.push({ label: 'How the forecast works', content: method });
    }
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
            const note = element('p', 'Set by you. ', 'meta');
            const reset = textButton('Reset');
            reset.dataset.reset = '';
            reset.addEventListener('click', () => setOverride(null));
            note.append(reset);
            overrides.append(note);
        }
        details.push({ label: 'Not right?', content: overrides });
    }

    const tone = slot.opened && seats.left > 0 && !seats.gone ? 'open' : verdictTone(label.toLowerCase());
    const block = renderVerdictBlock({ verdict: label, tone, caption: caption.childNodes.length ? caption : undefined, details });
    if (forecast?.course.tiersChanged && copy.showForecast) block.querySelector('.links').before(element('p',
        'The priority list was updated since this forecast.', 'meta'));
    if (copy.permissionNote && viewProfessors) {
        const links = block.querySelector('.links') ?? block.appendChild(element('div', '', 'cluster links'));
        const command = textButton('View professors', 'tbtn hit action');
        command.addEventListener('click', viewProfessors);
        links.prepend(command);
    }
    if (priorityList && copy.permissionNote) block.append(priorityList);
    block.id = 'course-register';
    block.setAttribute('aria-label', 'Registration verdict');
    if (!result.status) {
        const setup = textButton('Set your year and major');
        setup.addEventListener('click', () => openProfile(setup));
        block.querySelector('.links').prepend(setup);
    }
    const body = block.querySelector<HTMLElement>('.verdict-detail');
    for (const [index, button] of block.querySelectorAll<HTMLButtonElement>('.links [aria-expanded]').entries()) {
        const panel = details[index].label;
        if (panel === (focus ? 'Not right?' : openPanel)) button.click();
        if (focus && panel === 'Not right?') {
            const target = focus === 'reset' ? body.querySelector<HTMLButtonElement>('[data-reset]') : button;
            requestAnimationFrame(() => target?.focus({ preventScroll: true }));
        }
        button.addEventListener('click', event => {
            if (body.hidden) {
                for (const animation of body.getAnimations()) animation.cancel();
            } else revealOnPointer(body, event);
        });
    }
    return block;
}
