import { formatTime } from './format.mjs';
import { toInstant } from './slots.mjs';

const almaty = { timeZone: 'Asia/Almaty' };
const day = new Intl.DateTimeFormat('en-GB', { ...almaty, day: 'numeric', month: 'short', weekday: 'short' });
const calendar = new Intl.DateTimeFormat('en-GB', { ...almaty, year: 'numeric', month: 'short', day: 'numeric' });

export function changeDay(time) {
    return day.format(toInstant(time)).replace(',', '');
}

export function sameChangeDay(a, b) {
    return calendar.format(toInstant(a)) === calendar.format(toInstant(b));
}

export function changeRange(found, previous) {
    if (!previous || toInstant(found) - toInstant(previous) <= 3_600_000) return null;
    const parts = value => Object.fromEntries(calendar.formatToParts(toInstant(value)).map(({ type, value }) => [type, value]));
    const start = parts(previous);
    const end = parts(found);
    if (start.year === end.year && start.month === end.month) {
        if (start.day === end.day) return `${start.day} ${start.month}, ${formatTime(previous)}–${formatTime(found)}`;
        return `${start.day}–${end.day} ${end.month}`;
    }
    return `${start.day} ${start.month}–${end.day} ${end.month}`;
}

export function changeRangeCaption(found, previous) {
    return `Found ${changeDay(found)} ${formatTime(found)}. The previous recorded check was ${changeDay(previous)} ${formatTime(previous)}.`;
}
