import { renderStepGraph } from '../src/components/stepGraph.ts';
import { renderSparkline } from '../src/components/sparkline.ts';
import { createTimeScale } from '../src/model/graphScale.mjs';
// The series and reference SVGs come from the design evidence artboards.
import home from './SysHome.json';
import course from './SysCourse.json';

const mode = new URLSearchParams(location.search).get('variant');
const times = (date, times) => times.map(time => Date.parse(`${date}T${time}:00+05:00`));
const t1 = [
    ...times('2025-12-17', ['09:00', '11:00', '13:00', '15:00']),
    ...times('2025-12-18', ['09:00', '11:00', '13:00', '15:00']),
    ...times('2025-12-19', ['09:00']),
];
const t0 = [
    ...times('2025-08-06', ['09:00', '11:00', '13:00']),
    ...times('2025-08-13', ['09:00']),
    ...times('2025-08-14', ['09:00', '11:00', '13:00', '15:00']),
    ...times('2025-08-15', ['09:00']),
];
const slotsFor = ts => ts.map((t, i) => ({
    t, round: `P${Math.floor(i / 4) + 1}`, group: i < 8
        ? ['Y4+', 'Y3', 'Y2', 'Y1'][i % 4] : 'ALL',
}));
const slots = slotsFor(t1);
const prevSlots = slotsFor(t0);
const now = times('2025-12-17', ['13:30'])[0];
const minute = 60_000;

function fromArtboard(data, seriesSlots) {
    const scale = createTimeScale(seriesSlots, 1200, { before: seriesSlots[0].t - 60 * minute });
    const timed = data.map(([x, ...values]) => {
        // Use the artboard's known 08:44 mark (x = -0.032) to calibrate its before gutter.
        const t = x < 0 ? Math.round(seriesSlots[0].t + (x / 0.032) * 16 * minute)
            : scale.tAt(scale.columnX(x));
        return [t, ...values];
    });
    return {
        taken: timed.map(([t, taken]) => [t, taken]),
        capacity: timed.map(([t, , capacity]) => [t, capacity]),
    };
}

for (const [fixture, title, cls] of [[home, 'SysHome', 'home'], [course, 'SysCourse', 'course']]) {
    const section = document.createElement('section');
    section.className = cls;
    const label = document.createElement('h2');
    label.textContent = title;
    section.append(label);
    document.getElementById('fixtures').append(section);
    if (mode !== 'artboard') {
        const heading = document.createElement('div');
        heading.className = 'h2';
        const graphTitle = document.createElement('h3');
        graphTitle.textContent = 'Seats taken by slot';
        const caption = document.createElement('span');
        caption.textContent = fixture.name;
        caption.dataset.graphCaption = '';
        heading.append(graphTitle, caption);
        const graph = document.createElement('div');
        const spark = document.createElement('div');
        section.append(heading, graph, spark);
        renderStepGraph(graph, {
            slots, now, termState: 'live', ariaName: fixture.name, prevName: 'Fall 2025',
            series: { ...fromArtboard(fixture.runs, slots), prev: { slots: prevSlots, ...fromArtboard(fixture.prev, prevSlots) } },
            events: fixture.events.map((event, i) => ({
                t: times('2025-12-17', [i ? '10:42' : '08:44'])[0],
                label: event.text,
                colour: i ? 'ink' : 'down',
            })),
        });
        const values = fixture.runs.map(([, taken, cap]) => taken / cap * 100);
        renderSparkline(spark, { values, dayWindow: { start: t1[0] - 60 * minute, end: now }, slotStarts: t1 });
    }
    if (mode !== 'fixture') {
        const original = document.createElement('div');
        original.className = 'original';
        const svg = fixture.svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
        original.append(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement);
        section.append(original);
    }
}
