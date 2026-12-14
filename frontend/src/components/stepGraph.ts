import {
    beforeLabelX,
    buildPreviousSeries,
    createTimeScale,
    createValueScale,
    formatGraphNumber,
    formatGraphReadout,
    formatGraphTime,
    formatSlotDate,
    GRAPH_FRAME,
    graphLabelAnchor,
    graphLabelOffsets,
    type graphSchedule,
    mergeGraphMarkers,
    milestoneName,
    valueAt,
} from '../model/graphScale.mjs';
import '../ui/graph.css';

const SVG_NS = 'http://www.w3.org/2000/svg';
const { height, axis, start, top, base } = GRAPH_FRAME;
const keyboardInstructions = 'Use the arrow keys to read each slot. Home and End go to the first and last slot. Escape clears the readout.';
const slotLabelInset = 8;
const slotDividerTop = 14;

type Point = readonly [t: number, value: number | null];
type GraphEvent = { t: number; colour: 'ink' | 'ink-3' | 'up' | 'down'; label?: string };
type GraphSchedule = ReturnType<typeof graphSchedule>;
type Series = { taken: readonly Point[]; capacity: readonly Point[] };
type PreviousSeries = Series & GraphSchedule;
type Box = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>;
type Stroke = (x1: number, x2: number, y1: number, y2: number) => void;

type GraphOptions = GraphSchedule & {
    // Epoch milliseconds, with milestones and series sorted by time. Event text and
    // colours come from the caller's eventText formatter.
    now: number; // Latest observation (asOf).
    termState: 'before' | 'live' | 'ended';
    series: Series & { prev?: PreviousSeries };
    bands?: { unavailable?: readonly (readonly [number, number])[] };
    events?: readonly GraphEvent[];
    ariaName: string;
    prevName?: string;
    limitingLeft?: number;
    caption?: HTMLElement;
};

const mounted = new WeakMap<HTMLElement, () => void>();

function svgElement<K extends keyof SVGElementTagNameMap>(
    tag: K, attributes: Record<string, string | number>, content?: string,
) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    if (content !== undefined) node.textContent = content;
    return node;
}

function stepPath(points: readonly Point[], end: number, yAt: (value: number) => number, area = false, stroke?: Stroke) {
    let path = '';
    let first: Point | undefined;
    let previous: Point | undefined;
    function finish(x: number) {
        if (!previous || !first) return;
        const y = yAt(previous[1]);
        stroke?.(previous[0], x, y, y);
        path += `H${x}`;
        if (area) path += `V${base}H${first[0]}Z`;
        first = previous = undefined;
    }
    for (const point of points) {
        const [x, value] = point;
        if (value == null) {
            finish(x);
        } else if (!previous) {
            path += `M${x},${yAt(value)}`;
            first = previous = point;
        } else if (value !== previous[1]) {
            const priorY = yAt(previous[1]);
            const y = yAt(value);
            stroke?.(previous[0], x, priorY, priorY);
            stroke?.(x, x, priorY, y);
            path += `H${x}V${y}`;
            previous = point;
        }
    }
    finish(end);
    return path;
}

function graphTable(options: GraphOptions) {
    const { milestones, now, ariaName, series } = options;
    const table = document.createElement('table');
    table.className = 'graph-visually-hidden';
    table.createCaption().textContent = `${ariaName} seats taken and capacity by milestone`;

    function header(row: HTMLTableRowElement, label: string, scope: 'col' | 'row') {
        const cell = document.createElement('th');
        cell.scope = scope;
        cell.textContent = label;
        row.append(cell);
    }

    const columns = table.createTHead().insertRow();
    for (const label of ['Time', 'Taken', 'Capacity']) header(columns, label, 'col');

    const body = table.createTBody();
    function addRow(label: string, t: number) {
        const row = body.insertRow();
        header(row, label, 'row');
        for (const points of [series.taken, series.capacity]) {
            row.insertCell().textContent = formatGraphNumber(t <= now ? valueAt(points, t) : null);
        }
    }
    for (const milestone of milestones) addRow(milestoneName(milestone), milestone.t);
    addRow(`As of ${formatSlotDate(now, undefined)}`, now);
    return table;
}

/** Name the lines beside the heading, so a term name never reads as a point on its line. */
export function fillGraphLegend(legend: HTMLElement, { taken, prevName }: { taken: boolean; prevName?: string }) {
    legend.classList.add('graph-legend');
    const items = [
        ...(taken ? [['Taken', 'taken']] : []), ['Capacity', 'capacity'], ...(prevName ? [[prevName, 'previous']] : []),
    ];
    legend.replaceChildren(...items.map(([label, line]) => {
        const item = document.createElement('span');
        item.className = `graph-legend-${line}`;
        item.textContent = label;
        return item;
    }));
}

function defaultCaption(el: HTMLElement) {
    const heading = el.previousElementSibling;
    return heading?.matches('.h2')
        ? heading.querySelector<HTMLElement>('[data-graph-caption]') ?? heading.querySelector<HTMLElement>(':scope > .lab')
        : null;
}

export function renderStepGraph(el: HTMLElement, options: GraphOptions) {
    mounted.get(el)?.();
    const {
        milestones, now, termState, series, bands, events = [],
        ariaName, prevName, limitingLeft, termEnd, caption = defaultCaption(el),
    } = options;
    const slots = milestones.filter(({ kind }) => kind === 'slot');
    if (!slots.length) return () => {};

    const unavailable = bands?.unavailable ?? [];
    const visibleEvents = events.filter(event => event.t <= now);
    const before = Math.min(now, series.taken[0]?.[0] ?? now, series.capacity[0]?.[0] ?? now,
        ...visibleEvents.map(({ t }) => t), ...unavailable.map(([t]) => t));
    const takenNow = valueAt(series.taken, now);
    const capacityNow = valueAt(series.capacity, now);
    const hasPrevious = termState !== 'before' && capacityNow !== null && series.prev?.milestones.length > 0
        && series.prev.taken.length > 0 && series.prev.capacity.some(([, value]) => value > 0);
    const nowText = formatGraphTime(now);
    const name = `${ariaName}: ${formatGraphNumber(takenNow)} of ${formatGraphNumber(capacityNow)} seats taken`
        + (termState === 'ended' ? ' by the end' : ` by ${nowText}`)
        + (hasPrevious && prevName ? `; ${prevName} shown for comparison` : '');
    const announcement = document.createElement('span');
    announcement.className = 'graph-visually-hidden';
    announcement.setAttribute('role', 'status');
    const readout = document.createElement('span');
    readout.className = caption ? 'step-graph-readout' : 'step-graph-readout step-graph-readout-inline';
    readout.hidden = true;
    const svg = svgElement('svg', {
        class: 'step-graph-surface',
        height,
        role: 'img',
        'aria-label': name,
        'aria-description': keyboardInstructions,
        tabindex: 0,
    });
    const crosshair = svgElement('line', { y1: top, y2: base, class: 'graph-scrub' });
    let peak = 0;
    for (const points of [series.taken, series.capacity]) {
        for (const [t, value] of points) {
            if (t > now) break;
            peak = Math.max(peak, value ?? 0);
        }
    }

    el.classList.add('step-graph');
    el.replaceChildren(svg, announcement, graphTable(options));
    const captionBox = caption && document.createElement('div');
    if (captionBox) {
        captionBox.className = 'step-graph-caption';
        caption.before(captionBox);
        captionBox.append(caption, readout);
    } else el.append(readout);

    let width = 0;
    let scale: ReturnType<typeof createTimeScale>;
    let previous: ReturnType<typeof buildPreviousSeries> | undefined;
    let selected: number | null = null;
    let pointer: PointerEvent | null = null;
    let frame = 0;
    let fontRedrawQueued = false;

    function clearReadout() {
        selected = null;
        pointer = null;
        cancelAnimationFrame(frame);
        frame = 0;
        crosshair.remove();
        readout.hidden = true;
        caption?.removeAttribute('data-graph-scrubbing');
        announcement.textContent = '';
    }

    function showReadout(t: number, x: number, keyboard: boolean) {
        const observed = t <= now || termState === 'ended';
        const sample = Math.min(t, now);
        const text = formatGraphReadout({
            t, now, termState, slots,
            taken: observed ? valueAt(series.taken, sample) : null,
            capacity: observed ? valueAt(series.capacity, sample) : null,
            prevName,
            prevTaken: previous?.takenAt(t),
        });
        crosshair.setAttribute('x1', String(x));
        crosshair.setAttribute('x2', String(x));
        if (!crosshair.parentNode) svg.append(crosshair);
        if (readout.textContent !== text) readout.textContent = text;
        readout.hidden = false;
        caption?.setAttribute('data-graph-scrubbing', '');
        if (keyboard) announcement.textContent = text;
    }

    function draw(renderedWidth: number, force = false) {
        if (renderedWidth <= start + GRAPH_FRAME.right || (!force && renderedWidth === width)) return;
        width = renderedWidth;
        scale = createTimeScale(milestones, width, { before, termEnd });
        const { xAt, columnX, plotEnd, columnWidth } = scale;
        const cutoff = termState === 'ended' ? scale.end : now;
        const nowX = xAt(cutoff);
        const current = scale.milestoneIndex(now);
        const openSlot = termState === 'live' ? slots.findLast(({ t }) => t <= now) : undefined;
        const open = milestones.indexOf(openSlot);
        previous = hasPrevious ? buildPreviousSeries(milestones, scale, series.prev, capacityNow) : undefined;
        let highest = peak;
        for (const segment of previous?.segments ?? []) {
            for (const [, value] of segment) highest = Math.max(highest, value);
        }
        const { ticks, yAt } = createValueScale(highest);
        const marks = document.createDocumentFragment();
        const strokes: (Box & { fullHeightRule: boolean })[] = [];

        function reserveStroke(x1: number, x2: number, y1: number, y2: number, fullHeightRule = false) {
            // Include the stroke, including the 3px gap marker on the now line.
            strokes.push({
                x: Math.min(x1, x2) - 1.5,
                y: Math.min(y1, y2) - 1.5,
                width: Math.abs(x2 - x1) + 3,
                height: Math.abs(y2 - y1) + 3,
                fullHeightRule,
            });
        }

        function line(x1: number, x2: number, y1: number, y2: number, css: string) {
            if (x1 === x2 && Math.min(y1, y2) < base) {
                reserveStroke(x1, x2, y1, y2, Math.min(y1, y2) <= top && Math.max(y1, y2) >= base);
            }
            marks.append(svgElement('line', { x1, x2, y1, y2, class: css }));
        }
        function text(x: number, y: number, label: string, css = '', anchor = 'start') {
            const node = svgElement('text', { x, y, class: css, 'text-anchor': anchor }, label);
            marks.append(node);
            return node;
        }
        function band(left: number, right: number, css: string) {
            if (right > left) {
                marks.append(svgElement('rect', { x: left, y: top, width: right - left, height: base - top, class: css }));
            }
        }
        function path(d: string, css: string) {
            if (d) marks.append(svgElement('path', { d, class: css }));
        }

        marks.append(svgElement('rect', {
            x: axis, y: top, width: plotEnd - axis, height: base - top, fill: 'transparent',
        }));
        band(nowX, plotEnd, 'graph-future');
        if (open >= 0) band(columnX(open), columnX(open + 1), 'graph-open');
        for (const [from, to] of unavailable) band(xAt(from), xAt(Math.min(to, cutoff)), 'graph-unavailable');

        for (const tick of ticks) {
            const y = yAt(tick);
            if (tick) line(axis, plotEnd, y, y, 'graph-grid');
            text(axis - 4, y + 4, formatGraphNumber(tick), 'graph-muted', 'end');
        }
        const inset = Math.min(slotLabelInset, columnWidth / 4);
        const dates = milestones.map((milestone, index) => {
            const x = columnX(index);
            const slot = milestone.kind === 'slot';
            const roundBoundary = slot && index > 0 && milestone.round !== milestones[index - 1].round;
            line(x, x, slotDividerTop, base, `graph-milestone-rule ${roundBoundary ? 'graph-axis' : 'graph-divider'}`);
            const header = text(x + inset, 26, slot ? `${milestone.group} ` : milestone.label,
                'graph-emphasis graph-milestone-label');
            if (slot) header.append(svgElement('tspan', { class: 'graph-muted graph-regular' }, milestone.round));
            const previous = milestones[index - 1]?.t;
            const label = text(x + inset, 39, formatSlotDate(milestone.t, previous), 'graph-muted graph-milestone-time');
            for (const fraction of [0.2, 0.5]) {
                const tickX = x + columnWidth * fraction;
                line(tickX, tickX, base, base + 5, 'graph-tick');
            }
            return { t: milestone.t, previous, label, header };
        });
        line(plotEnd, plotEnd, slotDividerTop, base, 'graph-divider');
        line(axis, plotEnd, base, base, 'graph-axis');
        const beforeLabel = text(axis, base + 17, 'before', 'graph-muted');
        const fiveMinuteLabel = text(start + columnWidth * 0.2, base + 17, '+5m', 'graph-muted', 'middle');
        text(start + columnWidth * 0.5, base + 17, '+30m', 'graph-muted', 'middle');

        const taken = series.taken.filter(([t]) => t <= now).map(([t, value]) => [xAt(t), value] as const);
        const capacity = series.capacity.filter(([t]) => t <= now).map(([t, value]) => [xAt(t), value] as const);
        for (const segment of previous?.segments ?? []) {
            path(stepPath(segment, segment.at(-1)[0], yAt, false, reserveStroke), 'graph-previous');
        }
        if (termState !== 'before') path(stepPath(taken, nowX, yAt, true), 'graph-area');
        if (termState !== 'before') path(stepPath(taken, nowX, yAt, false, reserveStroke), 'graph-taken');
        path(stepPath(capacity, nowX, yAt, false, reserveStroke), 'graph-capacity');

        const nowLabels: SVGTextElement[] = [];
        if (open >= 0) nowLabels.push(text(nowX, 57, 'Open now', 'graph-emphasis graph-open-label'));
        const markers = mergeGraphMarkers(visibleEvents.map(event => ({ ...event, x: xAt(event.t) })), plotEnd - axis);
        const eventLabels: SVGTextElement[] = [];
        for (const marker of markers) {
            const colour = `graph-colour-${marker.colour}`;
            line(marker.x, marker.x, marker.y - 12, base, `graph-event-line ${colour}`);
            const offset = marker.anchor === 'end' ? -5 : 5;
            if (marker.label) {
                eventLabels.push(text(marker.x + offset, marker.y, marker.label,
                    `graph-event-label graph-emphasis ${colour}`, marker.anchor));
            }
        }

        line(nowX, nowX, top, base, 'graph-now');
        const capY = capacityNow == null ? base : yAt(capacityNow);
        if (capacityNow != null) {
            const capLabel = termState !== 'before' && capacityNow === takenNow
                ? `${formatGraphNumber(capacityNow)} seats, all taken`
                : `Capacity ${formatGraphNumber(capacityNow)}`;
            nowLabels.push(text(nowX, capY - 6, capLabel, 'graph-capacity-label'));
        }
        if (termState === 'before') {
            nowLabels.push(text(nowX, base - 25, 'No seats taken yet', 'graph-muted'));
        } else if (takenNow != null && capacityNow != null && capacityNow !== takenNow) {
            const takenY = yAt(takenNow);
            const left = limitingLeft ?? capacityNow - takenNow;
            line(nowX, nowX, capY, takenY, 'graph-gap');
            nowLabels.push(
                text(nowX, (capY + takenY) / 2 + 5, `${formatGraphNumber(left)} left`, 'graph-left graph-emphasis'),
                text(nowX, takenY + (takenY + 16 > base - 18 ? -6 : 16),
                    `Taken ${formatGraphNumber(takenNow)}`, 'graph-taken-label'),
            );
        }
        nowLabels.push(text(nowX, base - 6, termState === 'ended' ? 'End' : nowText, 'graph-emphasis graph-now-label'));
        const note = 'Equal width per milestone, first minutes stretched'
            + (markers.length ? ', dashed: section changes' : '');
        text(plotEnd, base + 34, note, 'graph-muted', 'end');

        svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
        svg.replaceChildren(marks);

        // Measure the actual SVG font and anchors together before updating the labels.
        const maxWidth = columnWidth - 2 * inset;
        for (const { t, previous, label, header } of dates) {
            const fitted = formatSlotDate(t, previous, { labelWidth: label.getComputedTextLength(), maxWidth });
            if (label.textContent !== fitted) label.textContent = fitted;
            for (const item of [label, header]) {
                if (item.getComputedTextLength() > maxWidth) {
                    item.setAttribute('textLength', String(maxWidth));
                    item.setAttribute('lengthAdjust', 'spacingAndGlyphs');
                }
            }
        }
        const obstacles = dates.flatMap(({ header, label }) => [header.getBBox(), label.getBBox()]);
        const beforeX = beforeLabelX(beforeLabel.getBBox(), fiveMinuteLabel.getBBox());
        function measure(label: SVGTextElement) {
            return { label, box: label.getBBox(), advance: label.getComputedTextLength() };
        }
        function position(measurement: ReturnType<typeof measure>, placement: ReturnType<typeof graphLabelAnchor>) {
            const { label, box, advance } = measurement;
            const { x, anchor } = placement;
            const left = box.x + x - Number(label.getAttribute('x')) - (anchor === 'end' ? advance : 0);
            return { label, x, anchor, box: { x: left, y: box.y, width: box.width, height: box.height } };
        }

        const rules = milestones.map((_, index) => columnX(index));
        const nearDeadline = milestones[current]?.kind === 'deadline' || milestones[current + 1]?.kind === 'deadline';
        const labelWidth = columnWidth - 10;
        if (nearDeadline && labelWidth >= 56) {
            for (const label of nowLabels) {
                if (label.getComputedTextLength() > labelWidth) {
                    label.setAttribute('textLength', String(labelWidth));
                    label.setAttribute('lengthAdjust', 'spacingAndGlyphs');
                }
            }
        }
        const nowMeasurements = nowLabels.map(label => {
            const measured = measure(label);
            const fitted = label.getAttribute('textLength');
            return fitted ? { ...measured, advance: Number(fitted) } : measured;
        });
        const widest = Math.max(...nowMeasurements.map(({ box, advance }) => Math.max(box.width, advance)));
        const nowPlacement = graphLabelAnchor(nowX, widest, plotEnd, rules, nearDeadline ? 'end' : 'start');
        const positions = eventLabels.map<{ label: SVGTextElement; box: Box; x: number; anchor: string }>(label => ({
            label, box: label.getBBox(), x: Number(label.getAttribute('x')), anchor: label.getAttribute('text-anchor'),
        }));
        positions.push(...nowMeasurements.map(label => position(label, nowPlacement)));
        const offsets = graphLabelOffsets(positions.map(({ box }) => box), obstacles, strokes, plotEnd);
        if (beforeX !== axis) beforeLabel.setAttribute('x', String(beforeX));
        positions.forEach(({ label, x, anchor }, index) => {
            const offset = offsets[index];
            label.setAttribute('x', String(x + offset.x));
            label.setAttribute('text-anchor', anchor);
            if (offset.y) label.setAttribute('y', String(Number(label.getAttribute('y')) + offset.y));
        });

        if (pointer) {
            cancelAnimationFrame(frame);
            scrub();
        } else if (selected !== null) showReadout(slots[selected].t, xAt(slots[selected].t), true);

        if (!fontRedrawQueued && document.fonts.status === 'loading') {
            fontRedrawQueued = true;
            void document.fonts.ready.then(() => {
                if (mounted.get(el) === dispose && svg.getClientRects().length) draw(width, true);
            });
        }
    }

    function scrub() {
        frame = 0;
        if (!pointer || !scale) return;
        const bounds = svg.getBoundingClientRect();
        const x = pointer.clientX - bounds.left;
        const y = pointer.clientY - bounds.top;
        if (x < axis || x > scale.plotEnd || y < top || y > base) {
            clearReadout();
            return;
        }
        selected = null;
        showReadout(scale.tAt(x), x, false);
    }

    function queueScrub(event: PointerEvent) {
        if (!event.isPrimary || (event.pointerType === 'touch' && !event.buttons)) return;
        pointer = event;
        if (!frame) frame = requestAnimationFrame(scrub);
    }

    svg.addEventListener('pointermove', queueScrub, { passive: true });
    svg.addEventListener('pointerleave', clearReadout);
    svg.addEventListener('pointercancel', clearReadout);
    svg.addEventListener('pointerup', event => {
        if (event.pointerType === 'touch') clearReadout();
    });
    svg.addEventListener('blur', clearReadout);
    svg.addEventListener('keydown', event => {
        if (!scale || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const last = slots.length - 1;
        let index: number;
        switch (event.key) {
            case 'ArrowLeft': index = selected === null ? 0 : Math.max(0, selected - 1); break;
            case 'ArrowRight': index = selected === null ? 0 : Math.min(last, selected + 1); break;
            case 'Home': index = 0; break;
            case 'End': index = last; break;
            case 'Escape': clearReadout(); return;
            default: return;
        }
        event.preventDefault();
        cancelAnimationFrame(frame);
        frame = 0;
        pointer = null;
        selected = index;
        showReadout(slots[index].t, scale.xAt(slots[index].t), true);
    });

    const observer = new ResizeObserver(([entry]) => {
        if (entry.contentRect.width === 0) clearReadout();
        else draw(entry.contentRect.width);
    });
    observer.observe(svg);

    function dispose() {
        observer.disconnect();
        clearReadout();
        readout.remove();
        if (captionBox) captionBox.replaceWith(caption);
        el.replaceChildren();
        el.classList.remove('step-graph');
        mounted.delete(el);
    }
    mounted.set(el, dispose);
    draw(svg.getBoundingClientRect().width);
    return dispose;
}
