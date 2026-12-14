/**
 * Output one step per scheduled column. Null observations end a segment.
 * @param {readonly (number | null)[]} values
 * @param {number} maximum
 */
export function indexedStepPath(values, maximum) {
    return values.map((value, index) => {
        if (value === null || !Number.isFinite(value)) return '';
        const level = 100 * (1 - value / maximum);
        const connects = index > 0 && Number.isFinite(values[index - 1]);
        return `${connects ? 'V' : `M${index * 100} `}${level} H${(index + 1) * 100}`;
    }).filter(Boolean).join(' ');
}
