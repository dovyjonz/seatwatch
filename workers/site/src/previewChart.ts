import type { PreviewState } from './model';

// The frontend and preview reconstruct section activity from the same events.
// @ts-expect-error The shared JavaScript module has no TypeScript declaration.
import { buildSectionActivityTimeline as sectionActivity } from '../../../frontend/src/historicalComparison.mjs';

type Snapshot = { ts: string };
type HistoryPoint = { i: number; f: number };
type SectionPoint = HistoryPoint & { e: number; c: number };
type Section = { t?: string; h: SectionPoint[] };
type Course = {
  ah: HistoryPoint[];
  s: Record<string, Section>;
  ev?: NonNullable<NonNullable<PreviewState['course']>['events']>;
};
type Observation = { snapshotIdx: number; timestamp: number };
type CapacityChange = { sectionCode: string; previousCapacity: number; capacity: number };
type Activity = {
  intervals: Array<{ start: number; end: number }>;
  isActiveAt: (snapshotIdx: number) => boolean;
};
type ChartPoint = Observation & {
  enrollmentLevel: number;
  capacityLevel: number;
  capacityChanges: CapacityChange[];
};

export const buildSectionActivityTimeline: (
  sectionCode: string, section: Section, events: Course['ev'], snapshots: Snapshot[],
) => Activity = sectionActivity;

const SECTION_TYPE_NAMES: Partial<Record<string, string>> = {
  L: 'Lecture',
  S: 'Seminar',
  R: 'Recitation',
  D: 'Discussion',
  B: 'Lab',
  Lb: 'Lab',
  Int: 'Internship',
  P: 'Project',
  IS: 'Independent Study',
  T: 'Tutorial',
};

export function getSectionTypeName(value: string | undefined): string {
  const compact = value?.replace(/\s+/g, ' ').trim() || 'Other';
  return Object.hasOwn(SECTION_TYPE_NAMES, compact) ? SECTION_TYPE_NAMES[compact]! : compact;
}

export function getEnrollmentScaleMax(values: number[]): number {
  const maxValue = values
    .filter(Number.isFinite)
    .reduce((maximum, value) => Math.max(maximum, value), 0);
  return Math.max(105, Math.ceil((maxValue + 5) / 5) * 5);
}

function toTimestamp(snapshot?: Snapshot): number | null {
  const timestamp = Date.parse(snapshot?.ts ?? '');
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function buildCourseChartDomain(course: Course, snapshots: Snapshot[]): number[] {
  const indices = [course.ah, ...Object.values(course.s).map(section => section.h)]
    .flatMap(history => history.map(point => point.i))
    .filter(index => Number.isInteger(index) && toTimestamp(snapshots[index]) !== null);
  if (indices.length === 0) return [];

  // A complete snapshot still observes courses whose history did not change.
  return snapshots.slice(Math.min(...indices)).flatMap(snapshot => {
    const timestamp = toTimestamp(snapshot);
    return timestamp === null ? [] : [timestamp];
  });
}

function openingCapacity(section: Section): number {
  return section.h.find(point => Number.isFinite(point.c) && point.c > 0)?.c ?? 0;
}

/** Resolve the latest accepted point at or before a snapshot. */
function latestPointResolver(history: SectionPoint[], accept: (point: SectionPoint) => boolean) {
  const entries = history.filter(point => Number.isInteger(point.i) && accept(point));
  const ordered = entries.every((point, index) => index === 0 || entries[index - 1].i <= point.i);
  return (snapshotIdx: number): SectionPoint | undefined => {
    if (!ordered) return entries.findLast(point => point.i <= snapshotIdx);
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (entries[middle].i <= snapshotIdx) low = middle + 1;
      else high = middle;
    }
    return entries[low - 1];
  };
}

type SectionInfo = {
  sectionType: string;
  activity: Activity;
  openingCapacity: number;
  fillAt: (snapshotIdx: number) => SectionPoint | undefined;
  stateAt: (snapshotIdx: number) => SectionPoint | undefined;
};

function limitingTypeLevels(sections: SectionInfo[], snapshotIdx: number) {
  const totalsByType = new Map<string, {
    sectionType: string; enrollment: number; capacity: number; openingCapacity: number; available: number;
  }>();
  for (const section of sections) {
    if (!section.activity.isActiveAt(snapshotIdx)) continue;
    const state = section.stateAt(snapshotIdx);
    if (!state) continue;

    const sectionType = section.sectionType;
    const totals = totalsByType.get(sectionType) ?? {
      sectionType, enrollment: 0, capacity: 0, openingCapacity: 0, available: 0,
    };
    totals.available += Math.max(state.c - state.e, 0);
    totals.enrollment += state.e;
    totals.capacity += state.c;
    totals.openingCapacity += section.openingCapacity;
    totalsByType.set(sectionType, totals);
  }
  const [limitingType] = [...totalsByType.values()].sort((first, second) => (
    first.available - second.available || first.sectionType.localeCompare(second.sectionType)
  ));
  if (!limitingType) return null;
  const opening = limitingType.openingCapacity;
  return {
    enrollmentLevel: opening > 0 ? (limitingType.enrollment / opening) * 100 : 0,
    capacityLevel: opening > 0 ? (limitingType.capacity / opening) * 100 : 0,
  };
}

export function buildAverageChartPoints(course: Course, snapshots: Snapshot[]): ChartPoint[] {
  const capacityChanges = new Map<number, CapacityChange[]>();
  const sections = Object.entries(course.s).map(([sectionCode, section]): SectionInfo => {
    const activity = buildSectionActivityTimeline(sectionCode, section, course.ev, snapshots);
    let previousCapacity: number | undefined;
    for (const point of section.h) {
      if (!Number.isInteger(point.i) || !Number.isFinite(point.c) || !activity.isActiveAt(point.i)) continue;
      if (previousCapacity !== undefined && point.c !== previousCapacity) {
        const changes = capacityChanges.get(point.i) ?? [];
        changes.push({ sectionCode, previousCapacity, capacity: point.c });
        capacityChanges.set(point.i, changes);
      }
      previousCapacity = point.c;
    }
    return {
      sectionType: getSectionTypeName(section.t),
      activity,
      openingCapacity: openingCapacity(section),
      fillAt: latestPointResolver(section.h, point => Number.isFinite(point.f)),
      stateAt: latestPointResolver(section.h, point => Number.isFinite(point.e) && Number.isFinite(point.c)),
    };
  });

  const fillsBySnapshot = new Map(
    course.ah.filter(point => Number.isInteger(point.i)).map(point => [point.i, point.f]),
  );
  for (const snapshotIdx of capacityChanges.keys()) {
    if (fillsBySnapshot.has(snapshotIdx)) continue;
    const fills = sections
      .filter(section => section.activity.isActiveAt(snapshotIdx))
      .flatMap(section => {
        const point = section.fillAt(snapshotIdx);
        return point ? [point.f] : [];
      });
    if (fills.length) fillsBySnapshot.set(snapshotIdx, fills.reduce((sum, fill) => sum + fill, 0) / fills.length);
  }

  return [...fillsBySnapshot.entries()]
    .sort(([first], [second]) => first - second)
    .flatMap(([snapshotIdx, fill]) => {
      const timestamp = toTimestamp(snapshots[snapshotIdx]);
      if (timestamp === null) return [];
      const levels = limitingTypeLevels(sections, snapshotIdx);
      return [{
        snapshotIdx,
        timestamp,
        enrollmentLevel: levels?.enrollmentLevel ?? Math.round(fill * 100),
        capacityLevel: levels?.capacityLevel ?? 100,
        capacityChanges: capacityChanges.get(snapshotIdx) ?? [],
      }];
    });
}

export function buildSectionChartPoints(sectionCode: string, section: Section, snapshots: Snapshot[]): ChartPoint[] {
  const opening = openingCapacity(section);
  let previousCapacity: number | undefined;
  return section.h.flatMap(point => {
    const timestamp = toTimestamp(snapshots[point.i]);
    if (timestamp === null) return [];
    const capacityChanges = previousCapacity !== undefined && point.c !== previousCapacity
      ? [{ sectionCode, previousCapacity, capacity: point.c }]
      : [];
    previousCapacity = point.c;
    return [{
      snapshotIdx: point.i,
      timestamp,
      enrollmentLevel: opening ? (point.e / opening) * 100 : Math.round(point.f * 100),
      capacityLevel: opening ? (point.c / opening) * 100 : 100,
      capacityChanges,
    }];
  });
}

function sortedUniqueTimes(values: number[]): number[] {
  return [...new Set(values.filter(Number.isFinite))].sort((a, b) => a - b);
}

function phasedTimeMapper(domainTimes: number[], milestoneTimes: number[]) {
  if (milestoneTimes.length < 2) return (time: number) => time;
  const source = [...milestoneTimes];
  const mapped = milestoneTimes.map((_, index) => index * 100);
  const first = domainTimes[0];
  if (first < source[0]) {
    source.unshift(first);
    mapped.unshift(-2);
  }
  const last = domainTimes[domainTimes.length - 1];
  if (last > source[source.length - 1]) {
    source.push(last);
    mapped.push(mapped[mapped.length - 1] + 2);
  }
  return (time: number) => {
    if (time <= source[0]) return mapped[0];
    for (let index = 0; index < source.length - 1; index++) {
      if (time > source[index + 1]) continue;
      const fraction = (time - source[index]) / (source[index + 1] - source[index]);
      return mapped[index] + fraction * (mapped[index + 1] - mapped[index]);
    }
    return mapped[mapped.length - 1];
  };
}

/** Give each milestone interval equal width and retain every observation. */
export function buildChartPresentation(
  points: Observation[],
  domain: number[],
  milestones: Array<{ time: string }>,
) {
  const timestamps = points.map(point => point.timestamp);
  const domainTimes = sortedUniqueTimes(domain.length > 0 ? domain : timestamps);
  const milestoneTimes = sortedUniqueTimes(milestones.map(milestone => Date.parse(milestone.time)));
  const mapTime = phasedTimeMapper(domainTimes, milestoneTimes);
  return { xValues: timestamps.map(mapTime), domainXValues: domainTimes.map(mapTime), mapTime };
}
