import type { PreviewState } from './model';

// This renderer deliberately consumes the dashboard's pure JavaScript chart contract.
// @ts-expect-error The shared browser module intentionally has no TypeScript declaration.
import { buildAverageChartPoints, buildChartPresentation, buildCourseChartDomain, buildSectionActivityTimeline, buildSectionChartPoints, getEnrollmentScaleMax, getSectionTypeName } from '../../../frontend/src/chartMapping.mjs';

type ChartPoint = {
  snapshotIdx: number;
  timestamp: number;
  enrollmentLevel?: number;
  capacityLevel?: number;
  fill?: number;
  capacityChanged?: boolean;
  capacity?: number;
  prevCapacity?: number;
  capacityChanges?: Array<{ sectionCode: string; previousCapacity: number; capacity: number }>;
};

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
  let points: ChartPoint[];
  let domain: ChartPoint[];
  let seriesLabel: string;
  let activeIntervals: Array<{ start: number; end: number }> = [];
  if (sectionEntries.length === 1) {
    const [sectionCode, section] = sectionEntries[0];
    points = buildSectionChartPoints(section, snapshots);
    domain = buildCourseChartDomain(course, snapshots);
    seriesLabel = `${section.t} section ${sectionCode}`;
    activeIntervals = buildSectionActivityTimeline(
      sectionCode, section, course.ev, snapshots, course,
    ).intervals;
  } else {
    points = buildAverageChartPoints(course, snapshots);
    domain = buildCourseChartDomain(course, snapshots);
    const types = [...new Set(sectionEntries.map(([, section]) => section.t))];
    const typeLabel = types.length === 1
      ? types[0]
      : `${types.slice(0, -1).join(', ')} and ${types.at(-1)}`;
    seriesLabel = sectionEntries.length > 1
      ? `${typeLabel}, ${sectionEntries.length} sections grouped`
      : 'Course average';
  }
  if (points.length < 2) return '';

  const visibleMilestones: Milestone[] = state.milestones ?? [];
  const presentation = buildChartPresentation({
    points,
    domain,
    // Preserve every observed capacity change, including observations outside milestones.
    milestones: [],
    phaseMilestones: state.milestones ?? [],
    mode: 'phased',
  });
  const visiblePoints: ChartPoint[] = presentation.visiblePoints;
  const mappedDomain = presentation.domainXValues.length > 0
    ? presentation.domainXValues
    : presentation.xValues;
  const mappedMilestones = visibleMilestones
    .map((milestone) => presentation.mapTime(Date.parse(milestone.time.replace(' ', 'T'))))
    .filter(Number.isFinite);
  const xDomain = [...mappedDomain, ...mappedMilestones, ...presentation.xValues];
  const xMin = Math.min(...xDomain);
  const xMax = Math.max(...xDomain);
  const xFor = (value: number) => 40 + ((value - xMin) / Math.max(xMax - xMin, 1)) * 1040;
  const yMax = getEnrollmentScaleMax([
    ...presentation.enrollmentValues,
    ...presentation.capacityValues,
  ]);
  const yFor = (value: number) => 190 - (value / yMax) * 150;
  const intervalIndices = (activeIntervals.length > 0 ? activeIntervals : [{
    start: Number.NEGATIVE_INFINITY,
    end: Number.POSITIVE_INFINITY,
  }]).map(({ start, end }) => presentation.visiblePoints.flatMap(
    (point: ChartPoint, index: number) => (
      point.snapshotIdx >= start && point.snapshotIdx < end ? [index] : []
    ),
  )).filter((indices: number[]) => indices.length > 0);
  const pathsFor = (values: number[], className: string) => intervalIndices.map(
    (indices: number[]) => `<path class="${className}" d="${stepPath(
      indices.map((index) => presentation.xValues[index]),
      indices.map((index) => values[index]),
      xFor,
      yFor,
    )}"/>`,
  ).join('');
  const enrollmentPaths = pathsFor(presentation.enrollmentValues, 'enrollment-series');
  const capacityPaths = pathsFor(presentation.capacityValues, 'capacity-series');

  const milestones = visibleMilestones.flatMap((milestone, index) => {
    const parsed = Date.parse(milestone.time.replace(' ', 'T'));
    if (!Number.isFinite(parsed)) return [];
    const x = xFor(presentation.mapTime(parsed));
    const previousPriority = index > 0 ? visibleMilestones[index - 1]?.priority : null;
    const label = milestone.priority && milestone.priority !== previousPriority
      ? `P${milestone.priority} · ${milestone.label}`
      : milestone.label;
    const textX = index === 0 ? x + 6 : index === visibleMilestones.length - 1 ? x - 6 : x;
    const anchor = index === 0 ? 'start' : index === visibleMilestones.length - 1 ? 'end' : 'middle';
    return `<g class="milestone"><line x1="${x.toFixed(1)}" y1="38" x2="${x.toFixed(1)}" y2="190"/><text x="${textX.toFixed(1)}" y="22" text-anchor="${anchor}">${escapeHtml(label)}</text></g>`;
  }).join('');
  const latestX = presentation.xValues.at(-1);
  const latestMarker = Number.isFinite(latestX)
    ? `<circle class="latest-marker" cx="${xFor(latestX).toFixed(1)}" cy="${yFor(presentation.enrollmentValues.at(-1) ?? 0).toFixed(1)}" r="6"><title>Latest observation</title></circle>`
    : '';
  const changes = visiblePoints.flatMap((point, index) => {
    if (!point.capacityChanged) return [];
    const evidence = point.capacityChanges ?? [{
      sectionCode: sectionEntries[0]?.[0] ?? '',
      previousCapacity: point.prevCapacity ?? 0,
      capacity: point.capacity ?? 0,
    }];
    return evidence.map(change => ({
      ...change,
      x: xFor(presentation.xValues[index]),
      y: yFor(presentation.capacityValues[index]),
      enrollmentY: yFor(presentation.enrollmentValues[index]),
    }));
  });
  const markers = changes.map(change => {
    const coincidesWithLatest = Number.isFinite(latestX)
      && Math.abs(change.x - xFor(latestX)) < 1
      && Math.abs(change.y - change.enrollmentY) < 1;
    return `<circle class="capacity-change-marker" cx="${change.x.toFixed(1)}" cy="${change.y.toFixed(1)}" r="${coincidesWithLatest ? 10 : 5}"${coincidesWithLatest ? ' fill="none" stroke="var(--down)"' : ''}><title>${escapeHtml(change.sectionCode)}: CAP ${change.previousCapacity}→${change.capacity}</title></circle>`;
  }).join('');
  const latestChange = changes.at(-1);
  let annotation = '';
  if (latestChange) {
    const label = `CAP ${latestChange.previousCapacity}→${latestChange.capacity}`;
    const width = label.length * 8 + 12;
    const preferredX = latestChange.x + 10 + width <= 1080
      ? latestChange.x + 10 : latestChange.x - width - 10;
    const x = Math.max(40, Math.min(1080 - width, preferredX));
    // Prefer the side away from enrollment; reserve the milestone label band.
    const preferredY = latestChange.enrollmentY >= latestChange.y
      ? latestChange.y - 30 : latestChange.y + 10;
    const y = Math.max(38, Math.min(166, preferredY));
    annotation = `<g><rect class="capacity-change-label" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width}" height="22"/><text class="capacity-change" x="${(x + 6).toFixed(1)}" y="${(y + 15).toFixed(1)}">${label}</text></g>`;
  }

  return `<svg class="graph" viewBox="0 0 1120 210" role="img" aria-label="Equally spaced milestone enrollment and capacity history" data-segments="${intervalIndices.length}"><line class="axis" x1="40" y1="190" x2="1080" y2="190"/>${milestones}${capacityPaths}${enrollmentPaths}${markers}${latestMarker}${annotation}<text class="series-label" x="40" y="207">${escapeHtml(seriesLabel)}, milestone view</text></svg>`;
}

function formatUpdated(value: string | undefined): string {
  if (!value) return 'recently';
  const parsed = new Date(value.replace(' ', 'T'));
  if (!Number.isFinite(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Almaty',
  }).format(parsed).replace(',', '') + ' Astana time';
}

function formatNextMilestone(next: {
  label: string;
  time: string;
  priority?: string;
  compact?: string;
} | null | undefined): string {
  if (!next) return '';
  const parsed = new Date(String(next.time).replace(' ', 'T'));
  if (!Number.isFinite(parsed.getTime())) return '';
  const when = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Almaty',
  }).format(parsed).replace(',', '');
  const gate = next.compact || next.label;
  return `Next: ${gate} at ${when}`;
}

function formatCurrentMilestone(
  current: {
    label: string;
    time: string;
    priority?: string;
    compact?: string;
  } | null | undefined,
): string {
  if (!current?.label) return '';
  const gate = current.compact || current.label;
  return `Open now: ${gate}`;
}

function formatFinalState(value: string | undefined): string {
  if (!value) return 'Final state';
  return `Final: ${formatUpdated(value)}`;
}

function courseSectionSummary(state: PreviewState): string {
  const sectionEntries = Object.entries(state.course?.sections ?? {});
  if (sectionEntries.length === 0) return '';
  const types = [...new Set(sectionEntries.map(([, section]) => getSectionTypeName(section.type)))];
  const availabilityTypes = state.availability?.types ?? [];
  const sectionCount = availabilityTypes.reduce(
    (total, item) => total + (item.sectionCount ?? 0),
    0,
  ) || sectionEntries.length;
  const openSections = availabilityTypes.reduce(
    (total, item) => total + (item.openSections ?? 0),
    0,
  );
  const fullSections = Math.max(sectionCount - openSections, 0);
  if (sectionCount === 1) {
    const stateLabel = availabilityTypes.length > 0 ? `: ${openSections === 1 ? 'open' : 'full'}` : '';
    return `1 ${types[0]} section${stateLabel}`;
  }
  if (availabilityTypes.length > 0) {
    return `${sectionCount} sections: ${openSections} open, ${fullSections} full`;
  }
  return `${sectionCount} sections: ${types.join(' and ')}`;
}

function limitingTotals(availability: NonNullable<PreviewState['availability']>) {
  if (availability.kind !== 'registration-places') return availability.types?.[0];
  return [...(availability.types ?? [])].sort((first, second) => (
    (first.available ?? Math.max(first.capacity - first.enrollment, 0))
      - (second.available ?? Math.max(second.capacity - second.enrollment, 0))
    || first.type.localeCompare(second.type)
  ))[0];
}

function courseTag(state: PreviewState): string {
  if (state.status === 'removed') return '<span class="tag gone">Gone</span>';
  const availability = state.availability;
  if (!availability || availability.status === 'empty') return '';
  if (availability.available <= 0) return '<span class="tag full">Full</span>';
  const capacity = limitingTotals(availability)?.capacity ?? 0;
  return availability.available <= Math.max(5, Math.ceil(capacity * 0.1))
    ? '<span class="tag few">Few left</span>'
    : '<span class="tag">Open</span>';
}

function seatStrip(state: PreviewState): string {
  if (state.status === 'removed') return '';
  const groups = new Map<string, string[]>();
  for (const [code, section] of Object.entries(state.course?.sections ?? {})) {
    // The preview carries the canonical current section alongside its graph history.
    const current: typeof section & { currentEnrollment?: number; currentCapacity?: number } = section;
    const { currentEnrollment: taken, currentCapacity: capacity } = current;
    if (typeof capacity !== 'number' || typeof taken !== 'number') continue;
    const type = getSectionTypeName(section.type);
    const fill = capacity > 0 ? Math.round(Math.max(0, Math.min(taken / capacity, 1)) * 100) : 0;
    const full = capacity > 0 && taken >= capacity;
    const cells = groups.get(type) ?? [];
    cells.push(`<span class="seat-cell${full ? ' full' : ''}" role="img" aria-label="${escapeHtml(code)}: ${taken} of ${capacity} seats taken" style="--taken:${fill}%"></span>`);
    groups.set(type, cells);
  }
  if (groups.size === 0) return '';
  return `<div class="seat-groups">${Array.from(groups, ([type, cells]) => (
    `<div class="seat-group"><span class="seat-type">${escapeHtml(type)}</span><div class="seat-strip">${cells.join('')}</div></div>`
  )).join('')}</div>`;
}

function courseReadout(state: PreviewState, includeBreakdown = false): Array<[string, string]> {
  const availability = state.availability;
  if (!availability) return [];
  if (availability.status === 'required-type-full') {
    return [
      ['Status', availability.compact || 'REGISTRATION UNAVAILABLE'],
      ['Availability', availability.sentence],
    ];
  }
  const label = availability.kind === 'registration-places' ? 'places' : 'seats';
  const lines: Array<[string, string]> = [
    ['Availability', `${availability.available} ${label} open`],
  ];
  if (includeBreakdown && (availability.types?.length ?? 0) > 1) {
    for (const item of availability.types ?? []) {
      const percent = item.capacity > 0
        ? `${Math.round((item.enrollment / item.capacity) * 100)}% full`
        : 'No capacity';
      const sectionState = Number.isInteger(item.openSections) && Number.isInteger(item.sectionCount)
        ? `, ${item.openSections}/${item.sectionCount} sections open`
        : '';
      lines.push([item.type, `${item.enrollment}/${item.capacity}, ${percent}${sectionState}`]);
    }
    return lines;
  }
  const totals = limitingTotals(availability);
  if (totals) {
    const percent = totals.capacity > 0 ? ` (${Math.round((totals.enrollment / totals.capacity) * 100)}% full)` : '';
    const enrollmentLabel = availability.kind === 'registration-places'
      ? `${totals.type} enrollment`
      : 'Enrollment';
    lines.push([enrollmentLabel, `${totals.enrollment}/${totals.capacity}${percent}`]);
  } else if (availability.breakdown) {
    lines.push(['Sections', availability.breakdown]);
  }
  return lines;
}

export function renderCard(state: PreviewState): string {
  const course = state.kind === 'course';
  const status = state.status ?? 'current';
  const eyebrow = course
    ? status === 'removed'
      ? state.semester
      : `${state.semester}: REGISTRATION ${status === 'archived' ? 'CLOSED' : 'OPEN'}`
    : 'SeatWatch';
  const title = course ? state.code : state.semester;
  const subtitle = course ? state.title : `${state.courseCount} courses, ${state.sectionCount} sections`;
  const currentMilestone = formatCurrentMilestone(state.priority?.current);
  const priorityCopy = currentMilestone || state.priority?.compact || '';
  const priority = priorityCopy ? `<span class="priority">${escapeHtml(priorityCopy)}</span>` : '';
  const nextMilestone = formatNextMilestone(state.priority?.next);
  const context = nextMilestone || (status === 'archived' || status === 'removed'
    ? formatFinalState(state.lastChanged ?? state.updated)
    : '');
  const next = context ? `<span class="course-readout-context">${escapeHtml(context)}</span>` : '';
  const chart = graph(state);
  const sectionSummary = courseSectionSummary(state);
  const sections = sectionSummary ? `<span class="course-readout-sections">${escapeHtml(sectionSummary)}</span>` : '';
  const readout = courseReadout(state, !chart).map(([label, value]) => (
    `<span class="course-readout-line"><span class="course-readout-label">${escapeHtml(label)}</span><span class="course-readout-value">${escapeHtml(value)}</span></span>`
  )).join('');
  const courseReadoutMarkup = priority || next || sections || readout
    ? `<div class="course-readout"><div class="course-readout-header"><span class="course-readout-registration">${priority}${next}</span>${sections}</div><div class="course-readout-values">${readout}</div></div>`
    : '';
  const eligible = state.priority?.eligible?.length
    ? `<span class="semester-eligible">Eligible: ${escapeHtml(state.priority.eligible.join(', '))}</span>`
    : '';
  const semesterRegistration = priority || nextMilestone || eligible
    ? `<div class="semester-registration">${priority}${eligible}${next}</div>`
    : '';
  const details = course
    ? `<div class="subtitle">${escapeHtml(subtitle)}</div>${courseReadoutMarkup}${seatStrip(state)}`
    : `<div class="semester-stats">
        <div><strong>${state.courseCount ?? 0}</strong><span>courses</span></div>
        <div><strong>${state.sectionCount ?? 0}</strong><span>sections</span></div>
        <div><strong>${state.fullSectionCount ?? 0}</strong><span>full sections</span></div>
        <div><strong>${state.openSeats ?? 0}</strong><span>seats open</span></div>
      </div><div class="semester-update">${state.archived ? 'Registration closed: final update' : `Updated ${formatUpdated(state.updated)}`}</div>${semesterRegistration}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light"><style>
:root {
  color-scheme: light;
  --paper: #ffffff;
  --ink: #151515;
  --ink-2: #5f5f5f;
  --rule: #e6e6e3;
  --rule-strong: #c9c9c4;
  --tint: #efefec;
  --accent: #ffd60a;
  --down: #b43c1a;
  --sans: Arial, sans-serif;
  --condensed: "Arial Narrow", Arial, sans-serif;
  --serif: Georgia, serif;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  width: 1200px;
  height: 630px;
  overflow: hidden;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--sans);
  font-variant-numeric: tabular-nums;
}
.card { position: relative; width: 100%; height: 100%; padding: 40px 64px; }
.mark {
  position: absolute;
  top: 40px;
  right: 64px;
  width: 40px;
  height: 40px;
  background: var(--ink);
  color: var(--paper);
  text-align: center;
  font: 700 26px/40px var(--condensed);
}
.eyebrow {
  padding-right: 56px;
  color: var(--ink-2);
  font: 600 18px/1.2 var(--condensed);
  letter-spacing: .07em;
  text-transform: uppercase;
}
.title, .subtitle { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.title { margin: 12px 0 4px; font: 400 62px/1.05 var(--serif); }
.course-card .title { font: 600 62px/1 var(--condensed); }
.subtitle { font: 400 34px/1.15 var(--serif); }
.tag {
  display: inline-block;
  margin-left: 12px;
  padding: 4px 8px;
  border: 1.5px solid var(--ink);
  background: var(--paper);
  color: var(--ink);
  font: 600 15px/1 var(--condensed);
  letter-spacing: .07em;
  white-space: nowrap;
}
.tag.few { background: var(--accent); border-color: var(--accent); }
.tag.full { background: var(--down); border-color: var(--down); color: var(--paper); }
.tag.gone { border-color: var(--ink-2); color: var(--ink-2); }
.priority { padding: 3px 6px; background: var(--accent); font-weight: 700; }
.course-readout {
  width: 100%;
  margin-top: 16px;
  padding: 12px 0;
  border-top: 2px solid var(--ink);
  border-bottom: 1px solid var(--rule);
  font-size: 18px;
  line-height: 1.25;
}
.course-readout-header, .course-readout-registration, .course-readout-values {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 24px;
}
.course-readout-header { justify-content: space-between; }
.course-readout-context, .course-readout-sections, .course-readout-label { color: var(--ink-2); }
.course-readout-values:not(:empty) { margin-top: 6px; }
.course-readout-line { display: inline-flex; gap: 8px; }
.course-readout-value { font-weight: 600; }
.seat-groups { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 12px; }
.seat-group, .seat-strip { display: flex; align-items: center; }
.seat-group { gap: 6px; min-width: 0; }
.seat-strip { flex-wrap: wrap; gap: 2px; }
.seat-type { color: var(--ink-2); font: 600 12px/1.2 var(--condensed); text-transform: uppercase; }
.seat-cell {
  width: 9px;
  height: 28px;
  background: linear-gradient(to top, var(--ink) var(--taken), var(--tint) var(--taken));
}
.seat-cell.full { background: var(--down); }
.has-graph .graph { display: block; width: 100%; height: 222px; margin-top: 14px; }
.no-graph.course-card { display: flex; flex-direction: column; justify-content: center; }
.no-graph.course-card .title { font-size: 72px; }
.no-graph.course-card .course-readout { margin-top: 24px; font-size: 22px; }
.no-graph.course-card .course-readout-values { align-items: stretch; flex-direction: column; }
.no-graph.course-card .course-readout-line { justify-content: space-between; }
.no-graph.course-card .course-readout-value { text-align: right; }
.semester-card { padding-block: 62px; }
.semester-card .mark { top: 62px; }
.semester-card .title { margin-top: 26px; font-size: 88px; }
.semester-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  margin-top: 48px;
  border-top: 2px solid var(--ink);
  border-bottom: 1px solid var(--rule);
}
.semester-stats div { padding: 32px 24px; text-align: right; }
.semester-stats div + div { border-left: 1px solid var(--rule); }
.semester-stats strong, .semester-stats span { display: block; }
.semester-stats strong { font-size: 46px; font-weight: 500; line-height: 1.1; }
.semester-stats span {
  margin-top: 8px;
  color: var(--ink-2);
  font: 600 17px/1.2 var(--condensed);
  text-transform: uppercase;
  letter-spacing: .07em;
}
.semester-update { margin-top: 32px; font-size: 24px; line-height: 1.25; }
.semester-registration {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
  align-items: center;
  margin-top: 16px;
  font-size: 20px;
}
.graph .axis { stroke: var(--ink); }
.enrollment-series { fill: none; stroke: var(--ink); stroke-width: 2.5; stroke-linejoin: round; }
.capacity-series { fill: none; stroke: var(--down); stroke-width: 2; }
.milestone line { stroke: var(--rule-strong); }
.milestone text, .series-label, .capacity-change { font: 13px var(--sans); }
.milestone text { fill: var(--ink-2); font-weight: 600; }
.series-label { fill: var(--ink-2); }
.capacity-change-marker { stroke-width: 2; }
.capacity-change-marker:not([fill]) { fill: var(--down); stroke: var(--paper); }
.capacity-change-label { fill: var(--paper); stroke: var(--down); }
.capacity-change { fill: var(--down); }
.latest-marker { fill: var(--ink); stroke: var(--paper); stroke-width: 2; }
</style></head><body><main class="card ${course ? 'course-card' : 'semester-card'} ${chart ? 'has-graph' : 'no-graph'}"><span class="mark" aria-hidden="true">S</span><div class="eyebrow">${escapeHtml(eyebrow)}${course ? courseTag(state) : ''}</div><h1 class="title">${escapeHtml(title)}</h1>${details}${chart}</main></body></html>`;
}
