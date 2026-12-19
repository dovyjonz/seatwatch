export function buildRegistrationUnavailableIntervals(points, domainEnd) {
    const intervals = [];
    let start = null;
    let limitingTypes = new Set();
    for (const point of points || []) {
        if (!Number.isFinite(point?.x)) continue;
        if (point.registrationUnavailable) {
            if (start === null) start = point.x;
            for (const value of point.limitingTypes || []) limitingTypes.add(value);
            continue;
        }
        if (start !== null && point.x > start) {
            intervals.push({ xMin: start, xMax: point.x, limitingTypes: [...limitingTypes] });
        }
        start = null;
        limitingTypes = new Set();
    }
    if (start !== null && Number.isFinite(domainEnd) && domainEnd > start) {
        intervals.push({ xMin: start, xMax: domainEnd, limitingTypes: [...limitingTypes] });
    }
    return intervals;
}
