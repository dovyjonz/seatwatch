import '../ui/graph.css';

type SparklineOptions = {
    values: readonly number[];
    variant?: 'row' | 'tile';
    termState?: 'before' | 'live' | 'ended';
    dayWindow?: { start: number; end: number };
    slotStarts?: readonly number[];
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement<K extends keyof SVGElementTagNameMap>(
    tag: K, attributes: Record<string, string | number>,
) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    return node;
}

export function renderSparkline(el: HTMLElement, {
    values, variant = 'row', termState = 'live', dayWindow, slotStarts = [],
}: SparklineOptions) {
    const tile = variant === 'tile';
    const [width, height] = tile ? [120, 24] : [96, 20];
    const svg = svgElement('svg', {
        width: tile ? '100%' : width,
        height,
        viewBox: `0 0 ${width} ${height}`,
        preserveAspectRatio: 'none',
        'aria-hidden': 'true',
        class: `graph-sparkline graph-sparkline-${variant}`,
    });
    if (termState !== 'ended' && dayWindow && dayWindow.end > dayWindow.start) {
        for (const t of slotStarts) {
            if (t < dayWindow.start || t > dayWindow.end) continue;
            const x = (t - dayWindow.start) / (dayWindow.end - dayWindow.start) * width;
            svg.append(svgElement('line', { x1: x, x2: x, y1: 0, y2: height, class: 'graph-grid' }));
        }
    }

    const points = values.map((value, index) => [
        values.length === 1 ? width : index * width / (values.length - 1),
        height - 1 - Math.max(0, Math.min(value, 100)) / 100 * (height - 2),
    ]);
    if (points.length) {
        svg.append(svgElement('polyline', {
            points: points.map(point => point.join(',')).join(' '),
            class: 'graph-sparkline-line',
        }));
        if (!tile) {
            const [cx, cy] = points.at(-1);
            const css = values.at(-1) >= 100 ? 'graph-sparkline-full' : 'graph-sparkline-end';
            svg.append(svgElement('circle', { cx, cy, r: 2.25, class: css }));
        }
    }
    el.replaceChildren(svg);
}
