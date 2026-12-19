/**
 * @typedef {{ t: number, x: number, taken: number | null, capacity: number | null }} Observation
 * `x` is measured in slot columns: 2.25 is a quarter of the way through the third slot.
 * A null `taken` is a gap in recording and ends the line.
 */

/**
 * Place a time inside the equal-width slot columns, with time running linearly inside each one.
 * The final column ends at `end`. Returns null when the time falls outside every column.
 * @param {readonly number[]} starts slot opening times
 * @param {number} end when the final column ends
 * @param {number} time
 */
export function slotPosition(starts, end, time) {
    const index = starts.findLastIndex(start => start <= time);
    if (index < 0) return null;
    const close = starts[index + 1] ?? end;
    return index + (close > starts[index] ? Math.min(1, (time - starts[index]) / (close - starts[index])) : 0);
}

/**
 * One step per observation: the level holds until the next one, and the last holds to `endX`.
 * @param {readonly Observation[]} points
 * @param {number} endX
 * @param {(point: Observation) => number | null} level 0 is the top of the plot, 100 the bottom
 */
export function stepPath(points, endX, level) {
    const round = value => Number(value.toFixed(2));
    let connected = false;
    return points.map((point, index) => {
        const y = level(point);
        if (y === null) {
            connected = false;
            return '';
        }
        const end = points[index + 1]?.x ?? endX;
        const move = connected ? `V${round(y)}` : `M${round(point.x * 100)} ${round(y)}`;
        connected = true;
        return `${move} H${round(end * 100)}`;
    }).filter(Boolean).join(' ');
}

/** The last observation at or before a position, or undefined when it is a gap or none exists. */
export function observationAt(points, x) {
    const found = points.findLast(point => point.x <= x);
    return found?.taken === null ? undefined : found;
}

/**
 * The count a slot ended with, held from the last observation before its close.
 * Slots that opened after the track ended have none.
 * @param {{ points: readonly Observation[], end: number }} track
 * @param {number} index
 */
export function slotSample(track, index) {
    return index > track.end ? undefined : observationAt(track.points, index + 1);
}
