import { formatNumber, formatTime } from '../model/format.mjs';
import { observationAt, slotPosition, slotSample, stepPath } from '../model/slotChart.mjs';
import { toInstant } from '../model/slots.mjs';
import { sentences } from './courseMarkup';
import { chevron, textButton } from './controls';

type Slot = { label: string; time: string; round?: string | null };
/** One recorded count. `x` counts slot columns; a null `taken` is a gap in recording. */
export type Observation = { t: number; x: number; taken: number | null; capacity: number | null };
/** Every observation, plus where the line ends. */
export type Track = { points: readonly Observation[]; end: number };
type ChartSeries = {
    label: string;
    current: Track;
    prior: Track;
    unavailable?: readonly boolean[];
};
type Options = {
    slots: readonly Slot[];
    views: readonly ChartSeries[];
    defaultView?: string;
    currentTerm: string;
    priorTerm?: string;
    currentSlot?: number;
    readerSlot?: number;
    ended?: boolean;
    annotatePrior?: boolean;
    caption?: string;
    cutoff?: number;
    events?: readonly { t: number; label: string; count?: number; range?: string }[];
};

const SVG = 'http://www.w3.org/2000/svg';
const percent = new Intl.NumberFormat('en', { style: 'percent' });
const monthDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Almaty', day: 'numeric', month: 'short' });
let chartCount = 0;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, fields: Record<string, number | string>) {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(fields)) element.setAttribute(key, String(value));
    return element;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

/** The equal-width milestone chart shared by Overview and Course. */
export function renderSlotChart({
    slots, views, defaultView, currentTerm, priorTerm, currentSlot, readerSlot, ended, annotatePrior, caption, cutoff, events = [],
}: Options) {
    const root = element('section', 'section');
    const id = `slot-chart-${++chartCount}`;
    const head = element('div', 'shead');
    const heading = element('h2', '', 'Seats taken by slot');
    heading.id = `${id}-title`;
    root.setAttribute('aria-labelledby', heading.id);
    head.append(heading);
    root.append(head);
    const initial = views.find(view => view.label === defaultView) ?? views[0];
    if (!slots.length || !initial) {
        root.append(element('p', 'section-caption', 'No seat history recorded.'));
        return root;
    }

    const unitGroup = element('div', 'cluster');
    unitGroup.setAttribute('role', 'tablist');
    unitGroup.setAttribute('aria-label', 'Graph units');
    const share = textButton('Share', 'tab hit');
    const seats = textButton('Seats', 'tab hit');
    const panel = element('div', 'chart-panel');
    panel.id = id;
    panel.setAttribute('role', 'tabpanel');
    for (const [index, tab] of [share, seats].entries()) {
        tab.id = `${panel.id}-tab-${index}`;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-controls', panel.id);
    }
    unitGroup.append(share, seats);
    head.append(unitGroup);

    let view = initial;
    const types = element('div', 'cluster graph-types');
    types.setAttribute('role', 'group');
    types.setAttribute('aria-label', 'Section type');
    const typeButtons = views.map(candidate => {
        const button = textButton(candidate.label, 'tab hit');
        button.addEventListener('click', () => {
            view = candidate;
            draw();
        });
        return button;
    });
    if (typeButtons.length > 1) {
        types.append(...typeButtons);
        root.append(types);
    }
    if (caption) root.append(element('p', 'meta section-caption', caption));

    const figure = element('figure', 'chart');
    const plot = element('div', 'chart-plot');
    const frame = element('div', 'chart-frame');
    const axis = element('div', 'chart-axis');
    axis.setAttribute('aria-hidden', 'true');
    const readout = element('p', 'chart-readout meta');
    readout.setAttribute('aria-live', 'polite');
    readout.setAttribute('aria-atomic', 'true');
    const columnLabels = element('div', 'chart-rounds');
    columnLabels.setAttribute('aria-hidden', 'true');
    const rowGroups: { label: string; time?: string; count: number }[] = [];
    for (const slot of slots) {
        const previous = rowGroups.at(-1);
        if (slot.round && previous?.label === slot.round) previous.count++;
        else rowGroups.push({ label: slot.round ?? slot.label, time: slot.round ? undefined : slot.time, count: 1 });
    }
    columnLabels.style.gridTemplateColumns = rowGroups.map(({ count }) => `minmax(0, ${count}fr)`).join(' ');
    const dates = element('div', 'chart-dates');
    dates.style.setProperty('--chart-slot-width', `${100 / slots.length}%`);
    for (const { label, time } of rowGroups) {
        columnLabels.append(element('span', '', label));
        if (time) {
            const stamp = element('time', '', monthDay.format(toInstant(time)));
            stamp.dateTime = time;
            dates.append(stamp);
        }
    }
    if (dates.childElementCount) columnLabels.append(dates);

    const width = slots.length * 100;
    const graphic = svg('svg', {
        viewBox: `0 0 ${width} 100`, preserveAspectRatio: 'none', tabindex: 0,
        role: 'group', 'aria-label': 'Seats taken by slot. Use the arrow keys to read each check.',
    });
    const selection = svg('line', {
        class: 'chart-selection', y1: 0, y2: 100, visibility: 'hidden', 'aria-hidden': 'true',
    });
    const grid = svg('g', { 'aria-hidden': 'true' });
    for (const y of [0, 50, 100]) grid.append(svg('line', { class: 'chart-guide', 'data-decor': '', x1: 0, x2: width, y1: y, y2: y }));
    for (const [index, slot] of slots.entries()) {
        const boundary = index > 0 && (!slot.round || slot.round !== slots[index - 1].round);
        grid.append(svg('line', {
            class: boundary ? 'chart-guide major' : 'chart-guide', 'data-decor': '',
            x1: index * 100, x2: index * 100, y1: 0, y2: 100,
        }));
    }
    const series = svg('g', { class: 'chart-series', 'aria-hidden': 'true' });
    const marks = svg('g', { 'aria-hidden': 'true' });
    const eventLayer = svg('g', { class: 'chart-events' });
    graphic.append(marks, selection, grid, series, eventLayer);
    const times = slots.map(slot => toInstant(slot.time));
    const plotEnd = Math.max(
        times.at(-1) ?? 0,
        cutoff ?? 0,
        ...events.map(event => event.t),
        ...views.flatMap(seriesView => seriesView.current.points.map(point => point.t)),
    );
    function plotPosition(time: number) {
        return 100 * (slotPosition(times, plotEnd, time) ?? 0);
    }
    function drawEvents(pixelWidth: number) {
        eventLayer.replaceChildren();
        const placed: { x: number; label: string; count: number; ranges: Set<string> }[] = [];
        for (const event of events) {
            const x = plotPosition(event.t);
            const last = placed.at(-1);
            if (last && (x - last.x) * pixelWidth / width < 8) {
                if (event.range) last.ranges.add(event.range);
                last.count += event.count ?? 1;
                last.label = `${formatNumber(last.count)} changes`;
            } else placed.push({ x, label: event.label, count: event.count ?? 1, ranges: new Set(event.range ? [event.range] : []) });
        }
        for (const { x, label, ranges } of placed) {
            const line = svg('line', { x1: x, x2: x, y1: 0, y2: 100, class: 'chart-event' });
            const title = svg('title', {});
            title.textContent = [label, ...ranges].join(', ');
            line.append(title);
            eventLayer.append(line);
        }
    }
    if (events.length) {
        // Observe the plot so the merge distance follows its rendered width.
        const resize = new ResizeObserver(([entry]) => {
            if (graphic.isConnected) drawEvents(entry.contentRect.width);
            else resize.disconnect();
        });
        resize.observe(graphic);
    }
    if (currentSlot !== undefined || ended) {
        const x = cutoff !== undefined ? plotPosition(cutoff) : ended ? width : (currentSlot + 1) * 100;
        graphic.append(svg('line', { class: ended ? 'chart-end' : 'chart-now', ...(ended ? {} : { 'data-now': '' }), x1: x, x2: x, y1: 0, y2: 100,
            'aria-hidden': 'true' }));
    }
    const points = element('div', 'chart-points');
    points.setAttribute('aria-hidden', 'true');
    plot.append(graphic, points);
    frame.append(axis, plot);
    const legend = element('figcaption', 'legend meta cluster chart-legend');
    const legendSeries = element('span', 'legend-series cluster');
    figure.append(readout, frame, columnLabels, legend);

    const details = element('details', 'chart-data');
    const summary = element('summary', 'tbtn hit', 'Graph data');
    summary.append(chevron());
    const table = element('table', 'grid-table');
    table.createCaption().textContent = 'Seats taken and capacity at the end of each slot';
    table.caption.className = 'sr-only';
    const instruction = element('p', 'meta', 'A dash means no seat count is available.');
    const chartData = element('div');
    chartData.append(instruction, table);
    details.append(summary, chartData);
    panel.append(figure, details);
    root.append(panel);

    let useSeats = false;
    let selected = -1;
    let pointer: number;
    type Stop = { x: number; slot: number; point?: Observation };
    let stops: Stop[] = [];
    const primary = () => view.current.points.length ? view.current : view.prior;
    function pointText(point: Observation) {
        if (!point.capacity) return 'No seat count recorded';
        return `${formatNumber(point.taken)}/${formatNumber(point.capacity)} taken (${percent.format(point.taken / point.capacity)})`;
    }
    function change(now: Observation, before?: Observation) {
        if (!before) return [];
        const step = (word: string, amount: number) => amount === 0 ? undefined
            : `${word} ${amount > 0 ? 'up' : 'down'} ${formatNumber(Math.abs(amount))}`;
        const taken = now.taken - before.taken;
        const cap = now.capacity - before.capacity;
        return [taken === 0
            ? (cap === 0 ? 'No change since the last check' : 'Seats taken unchanged since the last check')
            : `${step('Taken', taken)} since the last check`,
        step('Capacity', cap)];
    }
    function stamp(time: number) {
        return `${monthDay.format(time)} ${formatTime(time)}`;
    }
    function show(index: number) {
        selected = index;
        selection.setAttribute('visibility', index < 0 ? 'hidden' : 'visible');
        if (index < 0) {
            readout.replaceChildren();
            return;
        }
        const { x, slot: position, point } = stops[index];
        selection.setAttribute('x1', String(x * 100));
        selection.setAttribute('x2', String(x * 100));
        const slot = slots[position];
        const summary = element('span');
        summary.append(element('strong', '', slot.label),
            ` ${point ? stamp(point.t) : `${slot.round ? '' : `${monthDay.format(toInstant(slot.time))} `}${formatTime(toInstant(slot.time))}`}`);
        const caption = point ? pointText(point)
            : !slot.round && !ended ? 'Scheduled' : ended ? 'No seat count recorded' : 'No seat count yet';
        readout.replaceChildren(summary, `. ${sentences(caption, ...(point ? change(point, stops[index - 1]?.point) : []))}`);
        if (priorTerm && view.prior.points.length) {
            const prior = view.current.points.length && x <= view.prior.end ? observationAt(view.prior.points, x) : undefined;
            if (!view.current.points.length) readout.append(` ${sentences(priorTerm)}`);
            else {
                const value = prior ? (useSeats ? formatNumber(prior.taken) : percent.format(prior.taken / prior.capacity)) : '';
                readout.append(` ${sentences(prior ? `${priorTerm} ${value}, ${stamp(prior.t)}` : `${priorTerm} no seat count recorded`)}`);
            }
        }
        if (view.unavailable?.[position]) readout.append(' A required section type is full.');
    }

    function draw() {
        const observations = primary();
        const maximum = useSeats
            ? Math.max(100, Math.ceil(Math.max(0, ...[...view.prior.points, ...view.current.points]
                .map(p => p.taken === null ? 0 : Math.max(p.capacity, p.taken))) / 100) * 100)
            : 1;
        const value = (point: Observation) => point.taken === null || !(useSeats || point.capacity) ? null
            : useSeats ? point.taken : Math.min(1, point.taken / point.capacity);
        const level = (read: (point: Observation) => number | null) => (point: Observation) => {
            const amount = read(point);
            return amount === null ? null : 100 * (1 - amount / maximum);
        };
        const prior = stepPath(view.prior.points, view.prior.end, level(value));
        const current = stepPath(view.current.points, view.current.end, level(value));
        stops = observations.points.some(point => point.taken !== null)
            ? observations.points.filter(point => point.taken !== null)
                .map(point => ({ x: point.x, slot: Math.min(slots.length - 1, Math.floor(point.x)), point }))
            : slots.map((_, index) => ({ x: index + 0.5, slot: index }));
        selected = Math.min(selected, stops.length - 1);
        axis.replaceChildren(...[maximum, maximum / 2, 0].map(value =>
            element('span', '', useSeats ? formatNumber(value) : percent.format(value))));
        series.replaceChildren();
        legendSeries.replaceChildren();
        legend.replaceChildren(legendSeries);
        points.replaceChildren();

        function line(className: string, d: string, label: string, keyClass = '') {
            if (!d) return;
            series.append(svg('path', { class: className, d }));
            const key = element('span');
            const sample = element('i', `key-line ${keyClass}`);
            sample.setAttribute('aria-hidden', 'true');
            key.append(sample, ` ${label}`);
            legendSeries.append(key);
        }
        line(`prior-line${current ? ' replay' : ''}`, prior, priorTerm ?? 'Prior term', 'prior');
        line('current-line', current, currentTerm);
        if (useSeats) line('capacity-line', stepPath(observations.points, observations.end, level(point => point.taken === null ? null : point.capacity)),
            'Capacity', 'capacity');
        if (annotatePrior && !useSeats) {
            for (const index of slots.keys()) {
                const sample = slotSample(view.prior, index);
                if (!sample?.capacity) continue;
                const value = Math.min(1, sample.taken / sample.capacity);
                const label = element('span', 'chart-point meta', percent.format(value));
                label.style.left = `${(index + 0.5) * 100 / slots.length}%`;
                label.style.top = `${(1 - value) * 100}%`;
                points.append(label);
            }
        }
        marks.replaceChildren();
        const blocked = view.unavailable ?? [];
        for (const [index, unavailable] of blocked.entries()) {
            if (!unavailable || blocked[index - 1]) continue;
            let end = index + 1;
            while (blocked[end]) end++;
            marks.append(svg('rect', { class: 'chart-unavailable', x: index * 100, y: 0, width: (end - index) * 100, height: 100 }));
        }
        if (marks.childElementCount) {
            const item = element('span', 'unavailable-key');
            item.append(element('i', 'key-unavailable'), ' Registration isn’t possible: a required section type is full');
            legend.append(item);
        }
        const reader = slots[readerSlot];
        const notes: string[] = [];
        if (reader && !ended) {
            marks.append(svg('rect', { class: 'chart-band', 'data-you': '', x: readerSlot * 100, y: 0, width: 100, height: 100 }));
            notes.push(`The yellow band marks your slot, ${reader.label}`);
        }
        if (currentSlot !== undefined && !ended) {
            const item = element('span');
            const key = element('i', 'key-line now');
            key.dataset.now = '';
            key.setAttribute('aria-hidden', 'true');
            item.append(key, ' Now');
            legend.append(item);
        }

        if (notes.length) legend.append(sentences(...notes));

        share.setAttribute('aria-selected', String(!useSeats));
        seats.setAttribute('aria-selected', String(useSeats));
        share.tabIndex = useSeats ? -1 : 0;
        seats.tabIndex = useSeats ? 0 : -1;
        panel.setAttribute('aria-labelledby', useSeats ? seats.id : share.id);
        typeButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(view === views[index])));

        table.tHead?.remove();
        table.tBodies[0]?.remove();
        const header = table.createTHead().insertRow();
        for (const [index, title] of ['Slot', 'Time', 'Taken', 'Capacity', ...(view.current.points.length && priorTerm && view.prior.points.length ? [priorTerm] : [])].entries()) {
            const cell = element('th', index >= 2 ? 'num' : '', title);
            cell.scope = 'col';
            header.append(cell);
        }
        const body = table.createTBody();
        for (const [index, slot] of slots.entries()) {
            const row = body.insertRow();
            const label = element('th', '', slot.label);
            label.scope = 'row';
            row.append(label);
            const point = slotSample(observations, index);
            const counts = [point?.taken, point?.capacity, ...(header.cells.length === 5 ? [slotSample(view.prior, index)?.taken] : [])];
            row.insertCell().textContent = formatTime(toInstant(slot.time));
            for (const value of counts) {
                const cell = row.insertCell();
                cell.className = 'num';
                cell.textContent = value === undefined ? '—' : formatNumber(value);
            }
        }
        show(selected);
    }

    share.addEventListener('click', () => { useSeats = false; draw(); });
    seats.addEventListener('click', () => { useSeats = true; draw(); });
    unitGroup.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const target = event.key === 'Home' ? share : event.key === 'End' ? seats : useSeats ? share : seats;
        target.click();
        target.focus();
    });
    function pointAt(event: PointerEvent) {
        const rect = graphic.getBoundingClientRect();
        const x = Math.max(0, Math.min(slots.length, (event.clientX - rect.left) * slots.length / rect.width));
        return stops.reduce((best, stop, index) => Math.abs(stop.x - x) < Math.abs(stops[best].x - x) ? index : best, 0);
    }
    graphic.addEventListener('pointerdown', event => {
        if (!event.isPrimary) return;
        if (event.pointerType !== 'mouse') {
            pointer = event.pointerId;
            graphic.setPointerCapture(pointer);
        }
        show(pointAt(event));
    });
    graphic.addEventListener('pointermove', event => {
        if (event.pointerType === 'mouse' || event.pointerId === pointer) show(pointAt(event));
    });
    graphic.addEventListener('pointerup', () => { pointer = undefined; });
    graphic.addEventListener('pointercancel', () => { pointer = undefined; show(-1); });
    graphic.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') show(-1); });
    graphic.addEventListener('lostpointercapture', () => { pointer = undefined; });
    graphic.addEventListener('blur', () => show(-1));
    graphic.addEventListener('keydown', event => {
        const last = stops.length - 1;
        const keys: Record<string, () => number> = {
            ArrowLeft: () => selected < 0 ? last : Math.max(0, selected - 1),
            ArrowUp: () => selected < 0 ? last : Math.max(0, selected - 1),
            ArrowRight: () => Math.min(last, selected + 1),
            ArrowDown: () => Math.min(last, selected + 1),
            Home: () => 0, End: () => last, Escape: () => -1,
        };
        if (!Object.hasOwn(keys, event.key)) return;
        event.preventDefault();
        show(keys[event.key]());
    });
    draw();
    return root;
}
