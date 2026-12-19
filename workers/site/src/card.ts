import { FONT_FACES } from './fonts';
import type { PreviewState } from './model';
import {
  buildAverageChartPoints,
  buildChartPresentation,
  buildCourseChartDomain,
  buildSectionActivityTimeline,
  buildSectionChartPoints,
  getEnrollmentScaleMax,
  getSectionTypeName,
} from './previewChart';

const GRAPH = { width: 560, height: 272, top: 8, bottom: 204 };

type Milestone = NonNullable<PreviewState['milestones']>[number];

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function compactCourse(state: PreviewState) {
  const source = state.course;
  if (!source) return null;
  const sectionCodes = [...new Set([
    ...Object.keys(source.sections ?? {}),
    ...Object.keys(source.sectionHistory ?? {}),
  ])].sort();
  return {
    ah: (source.averageHistory ?? []).map((point) => ({
      i: point.timestampIdx,
      f: point.fill,
    })),
    s: Object.fromEntries(sectionCodes.map((code) => {
      const section = source.sections?.[code];
      return [code, {
        t: getSectionTypeName(section?.type),
        h: (source.sectionHistory?.[code] ?? []).map((point) => ({
          i: point.timestampIdx,
          f: point.fill,
          e: point.enrollment,
          c: point.capacity,
        })),
      }];
    })),
    ev: source.events ?? [],
  };
}

function stepPath(
  xValues: number[],
  yValues: number[],
  xFor: (value: number) => number,
  yFor: (value: number) => number,
): string {
  const points = xValues.flatMap((x, index) => (
    Number.isFinite(x) && Number.isFinite(yValues[index])
      ? [{ x: xFor(x), y: yFor(yValues[index]) }]
      : []
  ));
  if (points.length === 0) return '';
  return points.slice(1).reduce(
    (path, point) => `${path} H ${point.x.toFixed(1)} V ${point.y.toFixed(1)}`,
    `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`,
  );
}

function graph(state: PreviewState): string {
  const course = compactCourse(state);
  const snapshots = (state.timestamps ?? []).map((ts) => ({ ts }));
  if (!course || snapshots.length === 0) return '';

  const sectionEntries = Object.entries(course.s);
  let points: ReturnType<typeof buildAverageChartPoints>;
  let seriesLabel: string;
  let activeIntervals: Array<{ start: number; end: number }> = [];
  if (sectionEntries.length === 1) {
    const [sectionCode, section] = sectionEntries[0];
    points = buildSectionChartPoints(sectionCode, section, snapshots);
    seriesLabel = `${section.t} section ${sectionCode}`;
    activeIntervals = buildSectionActivityTimeline(
      sectionCode, section, course.ev, snapshots,
    ).intervals;
  } else {
    points = buildAverageChartPoints(course, snapshots);
    const types = [...new Set(sectionEntries.map(([, section]) => section.t))];
    const typeLabel = types.length === 1
      ? types[0]
      : `${types.slice(0, -1).join(', ')} and ${types.at(-1)}`;
    seriesLabel = sectionEntries.length > 1
      ? `${typeLabel}, ${sectionEntries.length} sections together`
      : 'All sections together';
  }
  if (points.length < 2) return '';

  const milestones: Milestone[] = state.milestones ?? [];
  const presentation = buildChartPresentation(points, buildCourseChartDomain(course, snapshots), milestones);
  const taken = points.map(point => point.enrollmentLevel);
  const capacity = points.map(point => point.capacityLevel);
  const slots = milestones.flatMap(milestone => {
    const x = presentation.mapTime(Date.parse(milestone.time.replace(' ', 'T')));
    return Number.isFinite(x) ? [{ ...milestone, x }] : [];
  });
  const xDomain = [...presentation.domainXValues, ...slots.map(slot => slot.x), ...presentation.xValues];
  const xMin = Math.min(...xDomain);
  const xMax = Math.max(...xDomain);
  const yMax = getEnrollmentScaleMax([...taken, ...capacity]);
  const xFor = (value: number) => 1 + ((value - xMin) / Math.max(xMax - xMin, 1)) * (GRAPH.width - 2);
  const yFor = (value: number) => GRAPH.bottom - (value / yMax) * (GRAPH.bottom - GRAPH.top);

  const segments = (activeIntervals.length ? activeIntervals : [{ start: -Infinity, end: Infinity }])
    .map(({ start, end }) => points.flatMap((point, index) => (
      point.snapshotIdx >= start && point.snapshotIdx < end ? [index] : []
    ))).filter(indices => indices.length > 0);
  const lines = (values: number[], className: string) => segments.map(indices => `<path class="${className}" d="${stepPath(
    indices.map(index => presentation.xValues[index]), indices.map(index => values[index]), xFor, yFor,
  )}"/>`).join('');

  // As on the site, every slot has a guide and each round is named once, under its slots.
  // Deadlines sit close together, so they share one label on a second line.
  const groups: Array<{ label: string; start: number; end: number; deadline: boolean }> = [];
  slots.forEach((slot, index) => {
    const label = slot.priority ? `P${slot.priority}` : slot.label;
    const end = xFor(slots[index + 1]?.x ?? xMax);
    const last = groups.at(-1);
    if (last && !slot.priority && !slots[index - 1].priority) Object.assign(last, { label: `${last.label}, ${label}`, end });
    else if (last?.label === label) last.end = end;
    else groups.push({ label, start: xFor(slot.x), end, deadline: !slot.priority });
  });
  const guides = slots.map(({ x, priority }, index) => (
    `<line class="guide${index && priority === slots[index - 1].priority ? '' : ' round'}" x1="${xFor(x).toFixed(1)}" y1="${GRAPH.top}" x2="${xFor(x).toFixed(1)}" y2="${GRAPH.bottom}"/>`
  )).join('');
  const labels = groups.map(({ label, start, end, deadline }) => {
    const middle = deadline ? GRAPH.width : (start + end) / 2;
    const anchor = middle < 30 ? 'start' : middle > GRAPH.width - 30 ? 'end' : 'middle';
    return `<text x="${middle.toFixed(1)}" y="${GRAPH.bottom + (deadline ? 58 : 28)}" text-anchor="${anchor}">${escapeHtml(label)}</text>`;
  }).join('');

  const latestX = xFor(presentation.xValues.at(-1) ?? xMax);
  const now = state.status === 'current'
    ? `<line class="now" x1="${latestX.toFixed(1)}" y1="${GRAPH.top}" x2="${latestX.toFixed(1)}" y2="${GRAPH.bottom}"/>` : '';
  const change = points.flatMap(point => point.capacityChanges).at(-1);
  const key = [
    '<span class="key taken">Seats taken</span>', '<span class="key capacity">Capacity</span>',
    now && '<span class="key current">Now</span>',
    change && `<span>${escapeHtml(change.sectionCode)} capacity ${change.capacity}, was ${change.previousCapacity}</span>`,
  ].filter(Boolean).join('');
  return `<figure><figcaption>${escapeHtml(seriesLabel)}</figcaption><svg class="graph" viewBox="0 0 ${GRAPH.width} ${GRAPH.height}" role="img" aria-label="Seats taken and capacity by registration slot" data-segments="${segments.length}">${guides}<line class="axis" x1="0" y1="${GRAPH.bottom}" x2="${GRAPH.width}" y2="${GRAPH.bottom}"/>${lines(capacity, 'capacity-series')}${lines(taken, 'taken-series')}${now}${labels}</svg><div class="legend">${key}</div></figure>`;
}

const astana = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Almaty',
});

function formatTime(value: string | undefined): string {
  const parsed = new Date(String(value).replace(' ', 'T'));
  return Number.isFinite(parsed.getTime()) ? astana.format(parsed).replaceAll(',', '').replaceAll(' ', '\u00a0') : '';
}

type Slot = { label: string; time: string; priority?: string; compact?: string };

function slotName({ label, priority }: Slot): string {
  if (!priority) return label;
  return label === 'ALL' ? `P${priority}` : `P${priority} ${label}`;
}

/** The open slot, or the published label when the slot itself is missing. */
function currentName({ priority }: PreviewState): string {
  if (priority?.current) return slotName(priority.current);
  return (priority?.compact ?? '').replace(' · ', ' ').replace(/ ALL$/, '');
}

function nextText(next: Slot | null | undefined): string {
  const time = formatTime(next?.time);
  return next && time ? `Next: ${slotName(next)}, ${time}.` : '';
}

function finalText(state: PreviewState): string {
  const time = formatTime(state.lastChanged ?? state.updated);
  return time ? `Last update ${time}.` : '';
}

/** The slot that opens registration, when nothing has opened yet. */
function firstSlot(state: PreviewState): Slot | null {
  const { current, next } = state.priority ?? {};
  return state.status === 'current' && !current && next?.priority ? next : null;
}

type Tone = 'open' | 'risky' | 'full' | 'muted' | '';

function limitingTotals(availability: NonNullable<PreviewState['availability']>) {
  const left = (item: { available?: number; capacity: number; enrollment: number }) => (
    item.available ?? Math.max(item.capacity - item.enrollment, 0)
  );
  return [...(availability.types ?? [])].sort((a, b) => left(a) - left(b) || a.type.localeCompare(b.type))[0];
}

function seatsStatus(availability: NonNullable<PreviewState['availability']>): [string, Tone] {
  // Listed without seats: neither full nor open.
  if (availability.status === 'no-seats') return ['No seats', 'muted'];
  if (availability.available <= 0) return ['Full', 'full'];
  const capacity = limitingTotals(availability)?.capacity ?? 0;
  return availability.available <= Math.max(5, Math.ceil(capacity * 0.1)) ? ['Few left', 'risky'] : ['Open', 'open'];
}

const listFormat = new Intl.ListFormat('en-GB');

function seatsText(availability: NonNullable<PreviewState['availability']>, closed: boolean): string {
  const close = closed ? ' at close' : '';
  const { available, kind, status, types = [], limitingTypes = [] } = availability;
  // A type limits the course only when another type has more seats left.
  const everyType = types.length > 1 && limitingTypes.length === types.length;
  const limits = everyType ? '' : listFormat.format(limitingTypes.map(type => type.toLowerCase()));
  if (status === 'no-seats') return 'The registrar lists this course without seats.';
  if (status === 'required-type-full') return limits ? `No places left: every ${limits} section is full.` : 'No places left.';
  const places = kind === 'registration-places';
  const noun = `${places ? 'place' : 'seat'}${available === 1 ? '' : 's'}`;
  if (places) return `${available} ${noun} left${close}${limits ? `, limited by ${limits}` : ''}.`;
  const capacity = types.reduce((sum, item) => sum + item.capacity, 0);
  return capacity ? `${available} of ${capacity} seats left${close}.` : `${available} ${noun} left${close}.`;
}

function typeTable(state: PreviewState): string {
  const rows = (state.availability?.types ?? []).map(({ type, enrollment, capacity, openSections, sectionCount }) => {
    const share = capacity > 0 ? Math.min(enrollment / capacity, 1) * 100 : 0;
    const open = sectionCount === undefined || openSections === undefined ? ''
      : sectionCount === 1 ? (openSections ? 'Open' : 'Full') : `${openSections} of ${sectionCount} open`;
    return `<tr><th scope="row">${escapeHtml(type)}</th><td>${open}</td><td class="seats"><span class="bar"><i style="inline-size:${share.toFixed(0)}%"></i></span>${enrollment}/${capacity}</td></tr>`;
  });
  return rows.length ? `<table${rows.length > 2 ? ' class="dense"' : ''}><thead><tr><th scope="col">Type</th><th scope="col">Sections</th><th scope="col" class="seats">Seats taken</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : '';
}

function status(text: string, tone: Tone): string {
  return `<p class="status${tone ? ` ${tone}` : ''}">${escapeHtml(text)}</p>`;
}

function sentences(...values: string[]): string {
  return values.filter(Boolean).map(value => `<p>${escapeHtml(value)}</p>`).join('');
}

function courseBody(state: PreviewState): string {
  const { availability, priority } = state;
  const heading = `<h1><b>${escapeHtml(state.code)}</b> ${escapeHtml(state.title)}</h1>`;
  if (state.status === 'removed') {
    return `${heading}<div class="columns"><div class="answer">${status('Gone', 'muted')}${sentences('No longer in the registrar’s schedule.', finalText(state))}</div></div>`;
  }
  const seats = availability && availability.status !== 'empty' ? availability : null;
  const first = firstSlot(state);
  const [text, tone]: [string, Tone] = first ? [`Opens ${formatTime(first.time)}`, '']
    : seats ? seatsStatus(seats) : ['No seats listed', 'muted'];
  const closed = state.status === 'archived';
  const timing = closed ? [finalText(state)]
    : first ? [`${slotName(first)} registers first.`]
      : [currentName(state) ? `${currentName(state)} open now.` : '', nextText(priority?.next)];
  return `${heading}<div class="columns"><div class="answer">${status(text, tone)}${sentences(seats ? seatsText(seats, closed) : '', ...timing)}${typeTable(state)}</div>${graph(state)}</div>`;
}

function semesterBody(state: PreviewState): string {
  const { priority } = state;
  const number = (value: number | undefined) => new Intl.NumberFormat('en-US').format(value ?? 0);
  const first = firstSlot(state);
  const current = currentName(state);
  const text = state.archived ? 'Registration closed' : first ? `Opens ${formatTime(first.time)}`
    : current ? `${current} open now` : 'Registration';
  const eligible = priority?.eligible ?? [];
  const who = state.archived || first ? '' : eligible.includes('ALL') ? 'Open to all students.'
    : eligible.length ? `Open to ${eligible.join(', ')}.` : '';
  const timing = state.archived ? '' : first ? `${slotName(first)} registers first.` : [who, nextText(priority?.next)].filter(Boolean).join(' ');
  const updated = formatTime(state.updated);
  const rows = [
    ['Courses', number(state.courseCount)],
    ['Sections', number(state.sectionCount)],
    ['Full sections', number(state.fullSectionCount)],
    ['Seats left', number(state.openSeats)],
  ].map(([label, value]) => `<tr><th scope="row">${label}</th><td class="num">${value}</td></tr>`).join('');
  return `<h1><b>${escapeHtml(state.semester)}</b></h1><div class="answer">${status(text, '')}${sentences(timing)}</div><table>${rows}</table><p class="updated">${
    state.archived ? 'Last update' : 'Updated'} ${updated ? updated : 'recently'}</p>`;
}

export function renderCard(state: PreviewState): string {
  const course = state.kind === 'course';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light"><style>
${FONT_FACES}
/* sRGB values of the light tokens in frontend/src/ui/tokens.css. Chats show cards at about
   a third of this size, so text is at least 24px. */
:root {
  color-scheme: light;
  --paper: #ffffff;
  --ink: #151515;
  --muted: #65645d;
  --rule: #e2e2de;
  --bar-fill: #515151;
  --bar-track: #dfdfdf;
  --hl-mark: #a08318;
  --open: #257134;
  --risky: #885109;
  --full: #b2261d;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  display: flex;
  flex-direction: column;
  width: 1200px;
  height: 630px;
  padding: 44px 60px;
  overflow: hidden;
  background: var(--paper);
  color: var(--ink);
  font: 400 26px/36px "IBM Plex Sans", sans-serif;
  font-variant-numeric: tabular-nums;
}
b, th[scope=row] { font-weight: 600; }
header { display: flex; justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--ink); }
header span { color: var(--muted); }
h1 { margin-top: 24px; color: var(--muted); font: 400 48px/56px "IBM Plex Sans", sans-serif; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
h1 b { color: var(--ink); }
.columns { display: flex; flex: 1; gap: 56px; min-height: 0; margin-top: 20px; }
.answer { flex: 1; min-width: 0; }
.status { font-size: 48px; font-weight: 600; line-height: 60px; }
.status.open { color: var(--open); }
.status.risky { color: var(--risky); }
.status.full { color: var(--full); }
.status.muted { color: var(--muted); }
table { width: 100%; margin-top: 16px; border-collapse: collapse; }
th, td { height: 50px; border-bottom: 1px solid var(--rule); text-align: left; font-weight: 400; white-space: nowrap; }
thead th { height: 40px; color: var(--muted); font-size: 24px; }
.dense th, .dense td { height: 42px; }
.dense thead th { height: 36px; }
.dense td.seats { padding-top: 2px; }
:has(.dense) > h1 { -webkit-line-clamp: 1; }
.num, .seats { text-align: right; }
.bar { display: block; height: 5px; margin-left: auto; width: 120px; background: var(--bar-track); }
.bar i { display: block; height: 100%; background: var(--bar-fill); }
td.seats { padding-top: 7px; line-height: 30px; }
figure { display: flex; flex-direction: column; width: 560px; }
figcaption, .legend, .updated { color: var(--muted); font-size: 24px; }
.graph { display: block; width: 560px; height: ${GRAPH.height}px; margin-top: 8px; }
.graph text { fill: var(--muted); font-size: 24px; }
.graph line { stroke: var(--rule); stroke-width: 1; }
.graph .round { stroke: var(--muted); }
.graph .axis { stroke: var(--ink); }
.graph .now { stroke: var(--hl-mark); stroke-width: 4; }
.taken-series, .capacity-series { fill: none; stroke: var(--ink); stroke-width: 4; stroke-linejoin: round; }
.capacity-series { stroke: var(--muted); stroke-width: 2; }
.legend { display: flex; flex-wrap: wrap; gap: 0 20px; }
.key::before { content: ""; display: inline-block; width: 28px; margin-right: 8px; border-top: 4px solid var(--ink); vertical-align: middle; }
.key.capacity::before { border-top: 2px solid var(--muted); }
.key.current::before { border-color: var(--hl-mark); }
.semester h1 { font-size: 64px; line-height: 76px; }
.semester .answer { flex: none; margin-top: 8px; }
.semester table { margin-top: 20px; }
.semester th, .semester td { height: 44px; }
.semester th[scope=row] { font-weight: 400; }
.updated { margin-top: auto; }
</style></head><body class="${course ? 'course' : 'semester'}"><header><b>SeatWatch</b>${course ? `<span>${escapeHtml(state.semester)}${state.status === 'archived' ? ', registration closed' : ''}</span>` : ''}</header>${course ? courseBody(state) : semesterBody(state)}</body></html>`;
}
