import assert from 'node:assert/strict';
import { test } from 'vitest';

import {
  buildAverageChartPoints,
  buildChartPresentation,
  buildCourseChartDomain,
  buildSectionChartPoints,
  getEnrollmentScaleMax,
  getSectionTypeName,
} from '../src/previewChart';

const snapshots = [
  { ts: '2026-01-01T10:00:00Z' },
  { ts: '2026-01-02T10:00:00Z' },
  { ts: '2026-01-20T10:00:00Z' },
  { ts: '2026-01-21T10:00:00Z' },
  { ts: '2026-01-22T10:00:00Z' },
];

const course = {
  ah: [
    { i: 0, f: 0.25 },
    { i: 3, f: 0.50 },
    { i: 4, f: 0.75 },
  ],
  s: {
    A: {
      h: [
        { i: 1, f: 0.20, e: 4, c: 20 },
        { i: 2, f: 0.45, e: 9, c: 20 },
        { i: 3, f: 0.60, e: 18, c: 30 },
      ],
    },
  },
};

test('full enrollment markers have headroom above the chart boundary', () => {
  assert.equal(getEnrollmentScaleMax([100]), 105);
  assert.equal(getEnrollmentScaleMax([132]), 140);
  assert.equal(getEnrollmentScaleMax([]), 105);
});

test('preview section types have readable names', () => {
  assert.equal(getSectionTypeName('  B  '), 'Lab');
  assert.equal(getSectionTypeName('PLB'), 'PLB');
  assert.equal(getSectionTypeName(''), 'Other');
});

test('course chart domain is the canonical snapshot range for all course histories', () => {
  const domain = buildCourseChartDomain(course, snapshots);

  assert.deepEqual(domain, snapshots.map(({ ts }) => Date.parse(ts)));
});

test('unchanged enrollment remains observed through the latest real snapshot', () => {
  const sparseCourse = {
    ah: [{ i: 1, f: 0.5 }],
    s: { A: { h: [{ i: 1, f: 0.5, e: 10, c: 20 }] } },
  };

  assert.deepEqual(
    buildCourseChartDomain(sparseCourse, snapshots),
    snapshots.slice(1).map(({ ts }) => Date.parse(ts)),
  );
});

test('phased mapping keeps edge observations in compact gutters', () => {
  const milestones = [100, 150, 200, 300].map((time, index) => ({
    time: new Date(time).toISOString(),
    label: `Milestone ${index + 1}`,
  }));
  const domain = [0, 100, 200, 300, 400];
  const mapper = buildChartPresentation([], domain, milestones);

  assert.equal(mapper.mapTime(100) - mapper.mapTime(0), 2);
  assert.equal(mapper.mapTime(150) - mapper.mapTime(100), 100);
  assert.equal(mapper.mapTime(200) - mapper.mapTime(150), 100);
  assert.equal(mapper.mapTime(300) - mapper.mapTime(200), 100);
  assert.equal(mapper.mapTime(400) - mapper.mapTime(300), 2);
});

test('phased mapping keeps an observation before its future milestone', () => {
  const latest = Date.parse('2026-08-13T10:55:00+05:00');
  const next = Date.parse('2026-08-13T11:00:00+05:00');
  const milestones = [
    '2026-08-13T09:00:00+05:00',
    '2026-08-13T11:00:00+05:00',
    '2026-08-13T13:00:00+05:00',
  ].map((time, index) => ({ time, label: `M${index + 1}` }));
  const points = [{ timestamp: latest, snapshotIdx: 0 }];
  const mapper = buildChartPresentation(points, [latest], milestones);

  assert.ok(mapper.mapTime(latest) < mapper.mapTime(next));
});

test('capacity changes move the capacity line without moving unchanged enrollment', () => {
  const points = buildSectionChartPoints('A', {
    h: [
      { i: 0, f: 0.5, e: 10, c: 20 },
      { i: 1, f: 1 / 3, e: 10, c: 30 },
    ],
  }, snapshots);

  assert.deepEqual(points.map(point => point.enrollmentLevel), [50, 50]);
  assert.deepEqual(points.map(point => point.capacityLevel), [100, 150]);
  assert.deepEqual(points[1].capacityChanges, [{ sectionCode: 'A', previousCapacity: 20, capacity: 30 }]);
});

test('removed sections do not dilute later course enrollment or capacity levels', () => {
  const courseWithRemovedSection = {
    ah: [{ i: 3, f: 1 }],
    ev: [{ eventType: 'section_removed', sectionCode: 'B', timestampIdx: 2 }],
    s: {
      A: {
        t: 'L',
        h: [
          { i: 0, f: 0.5, e: 50, c: 100 },
          { i: 3, f: 2, e: 100, c: 50 },
        ],
      },
      B: {
        t: 'Lb',
        h: [
          { i: 0, f: 0, e: 0, c: 100 },
          { i: 1, f: 0.1, e: 10, c: 100 },
        ],
      },
    },
  };

  const [point] = buildAverageChartPoints(courseWithRemovedSection, snapshots);

  assert.equal(point.enrollmentLevel, 100);
  assert.equal(point.capacityLevel, 50);
});

test('course levels weight active sections by their aggregate opening capacity', () => {
  const snapshots = [
    { ts: '2026-08-11T10:00:00Z' },
    { ts: '2026-08-17T10:00:00Z' },
    { ts: '2026-08-18T10:00:00Z' },
  ];
  const asc200 = {
    ah: [
      { i: 0, f: 0 },
      { i: 1, f: 33 / 32 },
      { i: 2, f: (33 / 32 + 1) / 2 },
    ],
    ev: [{ eventType: 'section_added', sectionCode: '2S', timestampIdx: 2 }],
    s: {
      '1S': {
        t: 'S',
        h: [
          { i: 0, f: 0, e: 0, c: 12 },
          { i: 1, f: 33 / 32, e: 33, c: 32 },
          { i: 2, f: 33 / 32, e: 33, c: 32 },
        ],
      },
      '2S': {
        t: 'S',
        h: [{ i: 2, f: 1, e: 36, c: 36 }],
      },
    },
  };

  const points = buildAverageChartPoints(asc200, snapshots);

  assert.equal(points[1].capacityLevel, (32 / 12) * 100);
  assert.equal(points[2].enrollmentLevel, (69 / 48) * 100);
  assert.equal(points[2].capacityLevel, (68 / 48) * 100);
});

test('average chart points surface section capacity changes at course level', () => {
  const courseWithStableAverage = {
    ah: [
      { i: 0, f: 0.50 },
      { i: 2, f: 0.50 },
    ],
    s: {
      A: {
        h: [
          { i: 0, f: 0.50, e: 10, c: 20 },
          { i: 1, f: 0.50, e: 15, c: 30 },
          { i: 2, f: 0.50, e: 15, c: 30 },
        ],
      },
    },
  };

  const points = buildAverageChartPoints(courseWithStableAverage, snapshots);

  assert.deepEqual(points.map(point => point.snapshotIdx), [0, 1, 2]);
  assert.deepEqual(points[1].capacityChanges, [{
    sectionCode: 'A',
    previousCapacity: 20,
    capacity: 30,
  }]);
});
