import { formatNumber, formatTime } from '../model/format.mjs';
import { indexedStepPath } from '../model/slotChart.mjs';
import { toInstant } from '../model/slots.mjs';
import { chevron, textButton } from './controls';

type Slot = { label: string; time: string; round?: string | null };
type Point = { taken: number; capacity: number };
type Observation = Point | null;
type ChartSeries = {
    label: string;
    current: readonly Observation[];
    prior: readonly Observation[];
    unavailable?: readonly boolean[];
};
type Options = {
    slots: readonly Slot[];
    views: readonly ChartSeries[];
    currentTerm: string;
    priorTerm?: string;
    currentSlot?: number;
    readerSlot?: number;
    ended?: boolean;
    annotatePrior?: boolean;
    caption?: string;
};

const SVG = 'http://www.w3.org/2000/svg';
const percent = new Intl.NumberFormat('en', { style: 'percent' });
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
    slots, views, currentTerm, priorTerm, currentSlot, readerSlot, ended, annotatePrior, caption,
}: Options) {
    const root = element('section', 'section');
    const head = element('div', 'shead');
    const heading = element('h2', '', 'Seats taken by slot');
    head.append(heading);
    root.append(head);
    const initial = views[0];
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
    panel.id = `slot-chart-${++chartCount}`;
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
    columnLabels.style.gridTemplateColumns = rowGroups.map(({ count }) => `${count}fr`).join(' ');
    for (const { label, time } of rowGroups) {
        const item = element('span', '', label);
        if (time) {
            const stamp = element('time', '', formatTime(toInstant(time)));
            stamp.dateTime = time;
            item.append(stamp);
        }
        columnLabels.append(item);
    }

    const width = slots.length * 100;
    const graphic = svg('svg', {
        viewBox: `0 0 ${width} 100`, preserveAspectRatio: 'none', tabindex: 0,
        role: 'group', 'aria-label': 'Seats taken by slot. Use the arrow keys to read each slot.',
    });
    const selection = svg('rect', {
        class: 'chart-selection', y: 0, width: 100, height: 100, visibility: 'hidden', 'aria-hidden': 'true',
    });
    const grid = svg('g', { 'aria-hidden': 'true' });
    for (const y of [0, 50, 100]) grid.append(svg('line', { class: 'chart-guide', x1: 0, x2: width, y1: y, y2: y }));
    for (const [index, slot] of slots.entries()) {
        const boundary = index > 0 && slot.round !== slots[index - 1].round;
        grid.append(svg('line', {
            class: boundary ? 'chart-guide major' : 'chart-guide',
            x1: index * 100, x2: index * 100, y1: 0, y2: 100,
        }));
    }
    const series = svg('g', { class: 'chart-series', 'aria-hidden': 'true' });
    const marks = svg('g', { 'aria-hidden': 'true' });
    graphic.append(marks, selection, grid, series);
    if (currentSlot !== undefined || ended) {
        const x = ended ? width : (currentSlot + 1) * 100;
        graphic.append(svg('line', { class: ended ? 'chart-end' : 'chart-now', x1: x, x2: x, y1: 0, y2: 100,
            'aria-hidden': 'true' }));
    }
    const points = element('div', 'chart-points');
    points.setAttribute('aria-hidden', 'true');
    plot.append(graphic, points);
    frame.append(axis, plot);
    const legend = element('figcaption', 'legend meta cluster chart-legend');
    figure.append(readout, frame, columnLabels, legend);

    const details = element('details', 'chart-data');
    const summary = element('summary', 'tbtn', 'Graph data');
    summary.append(chevron());
    const table = element('table', 'grid-table');
    table.createCaption().textContent = 'Seats taken and capacity at the end of each slot';
    table.caption.className = 'sr-only';
    const instruction = element('p', 'meta', 'Use the arrow keys to read each slot. A dash means no seat count is available.');
    details.append(summary, instruction, table);
    panel.append(figure, details);
    root.append(panel);

    let useSeats = false;
    let selected = -1;
    let pointer: number;
    function pointText(point: Observation) {
        if (!point || !point.capacity) return 'No seat count recorded';
        return `${formatNumber(point.taken)}/${formatNumber(point.capacity)} taken (${percent.format(point.taken / point.capacity)})`;
    }
    function show(index: number) {
        selected = index;
        selection.setAttribute('visibility', index < 0 ? 'hidden' : 'visible');
        if (index < 0) {
            readout.replaceChildren();
            return;
        }
        selection.setAttribute('x', String(index * 100));
        const slot = slots[index];
        const summary = element('span');
        summary.append(element('strong', '', slot.label), ` ${formatTime(toInstant(slot.time))}`);
        const current = view.current.length ? view.current[index] : view.prior[index];
        readout.replaceChildren(summary, ` · ${pointText(current)}`);
        if (priorTerm && view.current.length) readout.append(` · ${priorTerm}: ${pointText(view.prior[index])}`);
        if (view.unavailable?.[index]) readout.append(' · Registration unavailable.');
    }

    function draw() {
        const observations = view.current.length ? view.current : view.prior;
        const maximum = useSeats
            ? Math.max(100, Math.ceil(Math.max(...[...view.prior, ...view.current].map(p => p ? Math.max(p.capacity, p.taken) : 0)) / 100) * 100)
            : 1;
        const values = (data: readonly Observation[]) => data.map(point =>
            point && (useSeats || point.capacity) ? (useSeats ? point.taken : Math.min(1, point.taken / point.capacity)) : null);
        const prior = indexedStepPath(values(view.prior), maximum);
        const current = indexedStepPath(values(view.current), maximum);
        axis.replaceChildren(...[maximum, maximum / 2, 0].map(value =>
            element('span', '', useSeats ? formatNumber(value) : percent.format(value))));
        series.replaceChildren();
        legend.replaceChildren();
        points.replaceChildren();

        function line(className: string, d: string, label: string, keyClass = '') {
            if (!d) return;
            series.append(svg('path', { class: className, d }));
            const key = element('span');
            const sample = element('i', `key-line ${keyClass}`);
            sample.setAttribute('aria-hidden', 'true');
            key.append(sample, ` ${label}`);
            legend.append(key);
        }
        line(`prior-line${current ? ' replay' : ''}`, prior, priorTerm ?? 'Prior term', 'prior');
        line('current-line', current, currentTerm);
        if (useSeats) line('capacity-line', indexedStepPath(observations.map(point => point?.capacity ?? null), maximum),
            'Capacity', 'capacity');
        if (annotatePrior && !useSeats) {
            for (const [index, value] of values(view.prior).entries()) {
                if (value === null) continue;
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
            item.append(element('i', 'key-unavailable'), ' Registration unavailable: a required section type is full');
            legend.append(item);
        }
        const reader = slots[readerSlot];
        if (reader && !ended) {
            marks.append(svg('rect', { class: 'chart-band', 'data-you': '', x: readerSlot * 100, y: 0, width: 100, height: 100 }));
            legend.append(element('span', '', `Yellow band: your slot, ${reader.label}`));
        }
        if (currentSlot !== undefined && !ended) {
            const item = element('span');
            item.append(element('i', 'key-line now'), ' Now');
            legend.append(item);
        }

        share.setAttribute('aria-selected', String(!useSeats));
        seats.setAttribute('aria-selected', String(useSeats));
        share.tabIndex = useSeats ? -1 : 0;
        seats.tabIndex = useSeats ? 0 : -1;
        panel.setAttribute('aria-labelledby', useSeats ? seats.id : share.id);
        typeButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(view === views[index])));

        table.tHead?.remove();
        table.tBodies[0]?.remove();
        const header = table.createTHead().insertRow();
        for (const [index, title] of ['Slot', 'Time', 'Taken', 'Capacity', ...(view.current.length && priorTerm ? [priorTerm] : [])].entries()) {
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
            const point = observations[index];
            const counts = [point?.taken, point?.capacity, ...(header.cells.length === 5 ? [view.prior[index]?.taken] : [])];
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
        return Math.max(0, Math.min(slots.length - 1, Math.floor((event.clientX - rect.left) * slots.length / rect.width)));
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
    graphic.addEventListener('lostpointercapture', () => { pointer = undefined; show(-1); });
    graphic.addEventListener('blur', () => show(-1));
    graphic.addEventListener('keydown', event => {
        const last = slots.length - 1;
        const keys = {
            ArrowLeft: selected < 0 ? last : Math.max(0, selected - 1),
            ArrowRight: Math.min(last, selected + 1),
            Home: 0, End: last, Escape: -1,
        };
        if (!Object.hasOwn(keys, event.key)) return;
        event.preventDefault();
        show(keys[event.key as keyof typeof keys]);
    });
    draw();
    return root;
}
