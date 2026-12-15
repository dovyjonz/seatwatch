const quantities = new Intl.NumberFormat('en-US');

function dateFormats(timeZone) {
    return {
        clock: new Intl.DateTimeFormat('en-GB', {
            timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }),
        weekday: new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short' }),
        day: new Intl.DateTimeFormat('en-GB', {
            timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        }),
    };
}

const astana = dateFormats('Asia/Almaty');
const wallClock = dateFormats('UTC');
const localTimestamp = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?$/;

function astanaDate(value) {
    // Stored snapshots without offsets are already in the registrar's local time.
    if (typeof value === 'string' && localTimestamp.test(value)) {
        return { date: new Date(`${value.replace(' ', 'T')}Z`), formats: wallClock };
    }
    return { date: new Date(value), formats: astana };
}

export function formatNumber(number) {
    return quantities.format(number).replace('-', '−');
}

export function compareSemesters(first, second) {
    const seasons = ['Spring', 'Summer', 'Fall'];
    const [firstSeason, firstYear] = first.trim().split(/\s+/);
    const [secondSeason, secondYear] = second.trim().split(/\s+/);
    return Number(firstYear) - Number(secondYear) || seasons.indexOf(firstSeason) - seasons.indexOf(secondSeason);
}

export function formatDelta(delta) {
    if (delta === 0) return '';
    return delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta);
}

/** @param {readonly number[]} deltas */
export function formatCapacityDeltas(deltas) {
    let added = 0;
    let cut = 0;
    for (const delta of deltas) {
        if (delta > 0) added += delta;
        else cut += delta;
    }
    return [formatDelta(added), formatDelta(cut)].filter(Boolean).join(' ');
}

export function formatTime(value) {
    const { date, formats } = astanaDate(value);
    return formats.clock.format(date);
}

export function formatAstanaTime(value, now = Date.now()) {
    const { date, formats } = astanaDate(value);
    const today = astanaDate(now);
    const time = formats.clock.format(date);
    return formats.day.format(date) === today.formats.day.format(today.date)
        ? time
        : `${formats.weekday.format(date)} ${time}`;
}

export function formatCountdown(milliseconds) {
    const minutes = Math.max(0, Math.ceil(milliseconds / 60_000));
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    const units = days ? [`${formatNumber(days)}d`, hours % 24 && `${hours % 24}h`]
        : hours ? [`${hours}h`, minutes % 60 && `${minutes % 60}m`] : [`${minutes}m`];
    return `in ${units.filter(Boolean).join(' ')}`;
}

export function formatDuration(minutes) {
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
    const days = Math.floor(hours / 24);
    return hours % 24 ? `${formatNumber(days)} d ${hours % 24} h` : `${formatNumber(days)} d`;
}
