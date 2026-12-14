/**
 * @param {readonly (number | null)[]} values percent taken, by milestone
 * @returns {{ segments: [number, number][][], ticks: number[] }}
 */
export function sparklineGeometry(values) {
    const segments = [];
    const ticks = [];
    let line = [];
    const step = values.length > 1 ? 58 / (values.length - 1) : 0;
    for (const [index, value] of values.entries()) {
        const x = values.length === 1 ? 61 : 3 + index * step;
        ticks.push(x);
        if (value === null || !Number.isFinite(value)) {
            if (line.length) segments.push(line);
            line = [];
            continue;
        }
        /** @type {[number, number]} */
        const point = [x, 13 - 10 * Math.max(0, Math.min(100, value)) / 100];
        line.push(point);
    }
    if (line.length) segments.push(line);
    return { segments, ticks };
}
