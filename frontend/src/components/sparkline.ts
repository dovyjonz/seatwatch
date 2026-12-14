import { sparklineGeometry } from '../model/sparkline.mjs';

type SparklineOptions = {
    values: readonly (number | null)[];
    selectedSlot?: number;
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement<K extends keyof SVGElementTagNameMap>(
    tag: K, attributes: Record<string, string | number>,
) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    return node;
}

export function renderSparkline(el: HTMLElement, { values, selectedSlot }: SparklineOptions) {
    const { segments, ticks } = sparklineGeometry(values);
    if (!segments.length) {
        el.replaceChildren();
        return;
    }
    const svg = svgElement('svg', {
        width: 64, height: 16, viewBox: '0 0 64 16',
        preserveAspectRatio: 'none',
        'aria-hidden': 'true',
        class: 'spark graph-sparkline graph-sparkline-row',
    });
    if (ticks.length > 1 && ticks[1] - ticks[0] >= 6) {
        for (const [index, x] of ticks.entries()) {
            if (index !== selectedSlot) svg.append(svgElement('line', {
                x1: x, x2: x, y1: 13, y2: 16, class: 'slot-tick graph-sparkline-tick',
            }));
        }
    }
    for (const segment of segments) {
        svg.append(svgElement('polyline', { points: segment.map(point => point.join(',')).join(' '), class: 'line' }));
    }
    const x = ticks[selectedSlot];
    if (x !== undefined) svg.append(svgElement('line', { x1: x, x2: x, y1: 0, y2: 16, class: 'tick' }));
    const [cx, cy] = segments.at(-1).at(-1);
    svg.append(svgElement('circle', { cx, cy, r: 2.5, class: 'end' }));
    el.replaceChildren(svg);
}
