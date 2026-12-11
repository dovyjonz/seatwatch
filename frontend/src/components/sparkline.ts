import '../ui/graph.css';

type SparklineOptions = {
    values: readonly number[];
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement<K extends keyof SVGElementTagNameMap>(
    tag: K, attributes: Record<string, string | number>,
) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    return node;
}

export function renderSparkline(el: HTMLElement, { values }: SparklineOptions) {
    if (!values.length) {
        el.replaceChildren();
        return;
    }
    const [width, height] = [96, 20];
    const svg = svgElement('svg', {
        width,
        height,
        viewBox: `0 0 ${width} ${height}`,
        preserveAspectRatio: 'none',
        'aria-hidden': 'true',
        class: 'graph-sparkline graph-sparkline-row',
    });
    const points = values.map((value, index) => [
        values.length === 1 ? width : index * width / (values.length - 1),
        height - 1 - Math.max(0, Math.min(value, 100)) / 100 * (height - 2),
    ]);
    if (points.length > 1 && width / (points.length - 1) >= 6) {
        for (const [x] of points) svg.append(svgElement('line', { x1: x, x2: x, y1: 0, y2: height, class: 'graph-sparkline-tick' }));
    }
    if (points.length > 1) {
        svg.append(svgElement('polyline', {
            points: points.map(point => point.join(',')).join(' '),
            class: 'graph-sparkline-line',
        }));
    }
    const [cx, cy] = points.at(-1);
    const css = values.at(-1) >= 100 ? 'graph-sparkline-full' : 'graph-sparkline-end';
    svg.append(svgElement('circle', { cx, cy, r: 2.25, class: css }));
    el.replaceChildren(svg);
}
