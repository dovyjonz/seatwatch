import { describe, expect, it } from 'vitest';

import { renderCard as render } from '../src/card';

// Times use no-break spaces so they never wrap.
const renderCard = (state: Parameters<typeof render>[0]) => render(state).replaceAll('\u00a0', ' ');

describe('preview card', () => {
  it('keeps full and over-capacity graph points in the rendered series', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      slug: 'ant-140',
      code: 'ANT 140',
      title: 'Introduction',
      timestamps: ['2026-08-01T09:00:00+05:00', '2026-08-02T09:00:00+05:00'],
      course: { averageHistory: [
        { timestampIdx: 0, fill: 1 },
        { timestampIdx: 1, fill: 1.1 },
      ], sections: {}, sectionHistory: {} },
    });

    expect(html).toContain('class="taken-series"');
    expect(html).toContain('class="capacity-series"');
    expect(html.match(/@font-face \{ font-family: "IBM Plex Sans"; font-weight: (?:400|600);/g)).toHaveLength(2);
    expect(html).toContain('url(data:font/woff2;base64,d09GMg');
    expect(html).not.toContain('spooktaken');
  });

  it('shows the removed status once as a prominent badge', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Spring 2026',
      semesterSlug: 'spring-2026',
      slug: 'ant-214',
      code: 'ANT 214',
      status: 'removed',
    });

    expect(html.match(/<p class="status muted">Gone<\/p>/g)).toHaveLength(1);
  });

  it('labels current and archived courses by registration state', () => {
    const current = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      status: 'current',
    });
    const archived = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'ubLD1OX2',
      semester: 'Spring 2026',
      semesterSlug: 'spring-2026',
      status: 'archived',
      archived: true,
    });

    expect(current).not.toContain('registration closed');
    expect(archived).toContain('Spring 2026, registration closed');
  });

  it('splits availability and priority into concise scan lines', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Spring 2026',
      semesterSlug: 'spring-2026',
      availability: {
        sentence: '6 registration places available. Limited by lab.',
        breakdown: 'Labs 1/2 open, Lecture 1/1 open.',
        available: 6,
        kind: 'registration-places',
        limitingTypes: ['Lab'],
        types: [
          { type: 'Lecture', enrollment: 50, capacity: 60, available: 10 },
          { type: 'Lab', enrollment: 44, capacity: 50, available: 6 },
        ],
      },
      priority: { compact: 'P3 · ALL', full: 'Priority 3 - All students' },
    });

    expect(html).toContain('<p class="status open">Open</p>');
    expect(html).toContain('6 places left, limited by lab.');
    expect(html).not.toContain('Lab + Lecture');
    expect(html).toContain('44/50');
    expect(html).toContain('P3 open now.');
    expect(html).not.toContain('6 registration places available');
  });

  it('names no type when every type has the same number of places left', () => {
    const types = [
      { type: 'Lecture', enrollment: 30, capacity: 60, available: 30 },
      { type: 'Recitation', enrollment: 10, capacity: 40, available: 30 },
    ];
    const base = { schemaVersion: 1, kind: 'course', hash: 'obLD1OX2', semester: 'Fall 2026', semesterSlug: 'fall-2026' } as const;
    const open = renderCard({
      ...base,
      availability: { sentence: '', breakdown: '', available: 30, kind: 'registration-places', limitingTypes: ['Lecture', 'Recitation'], types },
    });
    expect(open).toContain('30 places left.');
    expect(open).not.toContain('limited by');
    const full = renderCard({
      ...base,
      availability: {
        sentence: '', breakdown: '', available: 0, kind: 'registration-places', status: 'required-type-full',
        limitingTypes: ['Lecture', 'Recitation'], types: types.map(item => ({ ...item, available: 0 })),
      },
    });
    expect(full).toContain('No places left.');
    expect(full).not.toContain('every');
  });

  it('uses the readout width for the next milestone', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Summer 2026',
      semesterSlug: 'summer-2026',
      availability: {
        sentence: '16 seats open; 34/50 enrolled.',
        breakdown: 'Lecture 1/1 open.',
        available: 16,
        kind: 'seats',
        types: [{
          type: 'Lecture',
          enrollment: 34,
          capacity: 50,
          openSections: 1,
          sectionCount: 1,
        }],
      },
      priority: {
        compact: 'P1 · Y2',
        full: 'Priority 1 - Year 2',
        current: { label: 'Y2', priority: '1', compact: 'P1 · Y2', time: '2026-05-12T11:00:00+05:00' },
        next: { label: 'Y1', priority: '1', compact: 'P1 · Y1', time: '2026-05-12T13:00:00+05:00' },
      },
      course: {
        sections: { '1L': { type: 'L' } },
        sectionHistory: {},
      },
    });

    expect(html).toContain('P1 Y2 open now.');
    expect(html).toContain('Next: P1 Y1, Tue 12 May 13:00.');
  });

  it('makes required-type-full availability outrank ordinary availability', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      code: 'CS 101',
      availability: {
        sentence: 'No registration places - all Lab sections are full.',
        breakdown: 'Labs 0/1 open, Lectures 1/1 open.',
        available: 0,
        kind: 'registration-places',
        status: 'required-type-full',
        compact: 'LAB FULL',
        limitingTypes: ['Lab'],
        types: [],
      },
    });

    expect(html).toContain('every lab section is full');
    expect(html).toContain('No places left');
    expect(html).toContain('<p class="status full">Full</p>');
  });

  it('calls a course without seats neither full nor open', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Spring 2027',
      semesterSlug: 'spring-2027',
      code: 'KOR 101',
      availability: {
        sentence: 'No seats.', breakdown: '', available: 0, kind: 'seats', status: 'no-seats',
        compact: 'NO SEATS', limitingTypes: [], types: [],
      },
    });

    expect(html).toContain('<p class="status muted">No seats</p>');
    expect(html).toContain('The registrar lists this course without seats.');
    expect(html).not.toMatch(/>(Full|Open|Few left)</);
  });

  it('summarizes mixed open and full sections', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      availability: {
        sentence: '3 registration places available.',
        breakdown: 'Lectures 2/3 open, Labs 3/5 open.',
        available: 3,
        kind: 'registration-places',
        limitingTypes: ['Lecture'],
        types: [
          { type: 'Lecture', enrollment: 50, capacity: 60, available: 3, openSections: 2, sectionCount: 3 },
          { type: 'Lab', enrollment: 45, capacity: 50, available: 5, openSections: 3, sectionCount: 5 },
        ],
      },
      course: {
        sections: Object.fromEntries([
          ...[1, 2, 3].map((index) => [`${index}L`, { type: 'L' }]),
          ...[1, 2, 3, 4, 5].map((index) => [`${index}B`, { type: 'B' }]),
        ]),
        sectionHistory: {},
      },
    });

    expect(html).toContain('2 of 3 open');
    expect(html).toContain('50/60');
  });

  it('renders every historical milestone guide with equal spacing', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Summer 2026',
      semesterSlug: 'summer-2026',
      timestamps: [
        '2026-05-10T10:00:00+05:00',
        '2026-05-20T10:00:00+05:00',
      ],
      milestones: [
        { time: '2026-05-12T10:00:00+05:00', label: 'Y4+', color: '#FF1744', priority: '1' },
        { time: '2026-05-13T10:00:00+05:00', label: 'Y3', color: '#FF1744', priority: '1' },
        { time: '2026-05-14T10:00:00+05:00', label: 'Y2', color: '#FF1744', priority: '1' },
        { time: '2026-05-15T10:00:00+05:00', label: 'Y1', color: '#FF1744', priority: '1' },
        { time: '2026-05-16T10:00:00+05:00', label: 'Y2', color: '#00BCD4', priority: '2' },
        { time: '2026-05-17T10:00:00+05:00', label: 'ALL', color: '#D500F9', priority: '3' },
        { time: '2026-05-18T10:00:00+05:00', label: 'Drop', color: '#78909C' },
        { time: '2026-05-19T10:00:00+05:00', label: 'Close', color: '#78909C' },
      ],
      course: { averageHistory: [
        { timestampIdx: 0, fill: 0.2 },
        { timestampIdx: 1, fill: 0.8 },
      ], sections: {}, sectionHistory: {} },
    });

    expect(html).toContain('Seats taken and capacity by registration slot');
    for (const round of ['P1', 'P2', 'P3']) expect(html.split(`>${round}</text>`)).toHaveLength(2);
    expect(html).toContain('>Drop, Close</text>');
    const positions = [...html.matchAll(/class="guide(?: round)?" x1="([\d.]+)"/g)]
      .map((match) => Number(match[1]));
    expect(positions).toHaveLength(8);
    const gaps = positions.slice(1).map((position, index) => position - positions[index]);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.2);
    expect(html).toContain('class="guide round"');
    expect(html).not.toMatch(/#FF1744|#00BCD4|#D500F9|#78909C/);
  });

  it('ends the observed line before the next future milestone', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      timestamps: ['2026-08-13T09:00:00+05:00', '2026-08-13T10:55:00+05:00'],
      milestones: [
        { time: '2026-08-13T09:00:00+05:00', label: 'Y4+', color: '#00BCD4', priority: '2' },
        { time: '2026-08-13T11:00:00+05:00', label: 'Y3', color: '#00BCD4', priority: '2' },
        { time: '2026-08-13T13:00:00+05:00', label: 'Y2', color: '#00BCD4', priority: '2' },
      ],
      course: {
        averageHistory: [
          { timestampIdx: 0, fill: 0.5 },
          { timestampIdx: 1, fill: 0.75 },
        ],
        sections: {},
        sectionHistory: {},
      },
    });

    const path = html.match(/class="taken-series" d="([^"]+)"/)?.[1] ?? '';
    const lineEnd = Number([...path.matchAll(/H ([\d.]+)/g)].at(-1)?.[1]);
    const milestonePositions = [...html.matchAll(/class="guide(?: round)?" x1="([\d.]+)"/g)]
      .map((match) => Number(match[1]));
    expect(lineEnd).toBeLessThan(milestonePositions[1]);
  });

  it('names the latest capacity change', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      timestamps: ['2026-08-01T09:00:00+05:00', '2026-08-02T09:00:00+05:00'],
      course: {
        averageHistory: [
          { timestampIdx: 0, fill: 0.5 },
          { timestampIdx: 1, fill: 0.5 },
        ],
        sections: { '1L': { type: 'Lecture' } },
        sectionHistory: { '1L': [
          { timestampIdx: 0, fill: 0.5, enrollment: 10, capacity: 20 },
          { timestampIdx: 1, fill: 1, enrollment: 10, capacity: 10 },
        ] },
        events: [],
      },
    });

    expect(html).toContain('class="capacity-series"');
    expect(html).toContain('1L capacity 10, was 20');
    expect(html).toContain('Lecture section 1L');
  });

  it('ends a removed section segment and starts a new one after its return', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      timestamps: [0, 1, 2, 3].map((day) => `2026-08-0${day + 1}T09:00:00+05:00`),
      course: {
        averageHistory: [],
        sections: { '1L': { type: 'Lecture' } },
        sectionHistory: { '1L': [0, 1, 2, 3].map((timestampIdx) => ({
          timestampIdx,
          fill: 0.5,
          enrollment: 10,
          capacity: 20,
        })) },
        events: [
          { eventType: 'section_removed', sectionCode: '1L', timestampIdx: 2 },
          { eventType: 'section_added', sectionCode: '1L', timestampIdx: 3 },
        ],
      },
    });

    expect(html).toContain('data-segments="2"');
    expect(html.match(/class="taken-series"/g)).toHaveLength(2);
  });

  it('expands useful content instead of reserving an empty graph region', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      slug: 'wcs-210-asc-200',
      code: 'WCS 210 / ASC 200',
      title: 'Academic Writing, Science Communication, and Media Literacy',
      status: 'current',
      availability: {
        sentence: '2 seats open.',
        breakdown: 'Seminars 1/2 open.',
        available: 2,
        kind: 'seats',
        types: [{
          type: 'Seminar', enrollment: 58, capacity: 60, available: 2,
          openSections: 1, sectionCount: 2,
        }],
      },
      timestamps: ['2026-08-02T18:49:38+05:00'],
      course: {
        sections: { '1S': { type: 'S' }, '2S': { type: 'S' } },
        averageHistory: [{ timestampIdx: 0, fill: 0.97 }],
        sectionHistory: {},
      },
    });

    expect(html).not.toContain('<svg');
    expect(html).toContain('<p class="status risky">Few left</p>');
    expect(html).not.toContain('<svg');
    expect(html).toContain('1 of 2 open');
  });

  it('uses the published final timestamp on archived and removed cards', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'course',
      hash: 'obLD1OX2',
      semester: 'Spring 2026',
      semesterSlug: 'spring-2026',
      slug: 'ant-214',
      code: 'ANT 214 / SOC 214',
      title: 'Social Theory',
      status: 'removed',
      archived: true,
      lastChanged: '2026-01-31T22:36:19+05:00',
    });

    expect(html).toContain('Last update Sat 31 Jan 22:36.');
    expect(html).not.toContain('<svg');
  });

  it('fills semester cards with a larger count grid', () => {
    const html = renderCard({
      schemaVersion: 1,
      kind: 'semester',
      hash: 'obLD1OX2',
      semester: 'Fall 2026',
      semesterSlug: 'fall-2026',
      courseCount: 404,
      sectionCount: 884,
      fullSectionCount: 127,
      openSeats: 2318,
      updated: '2026-08-03T15:45:00+05:00',
      priority: {
        compact: 'P2 · Y3',
        full: 'Priority 2 - Year 3',
        eligible: ['Y4+', 'Y3'],
        next: { label: 'Y2', time: '2026-08-04T13:00:00+05:00' },
      },
    });

    expect(html).toContain('P2 Y3 open now');
    expect(html).toContain('font-variant-numeric: tabular-nums');
    expect(html).toContain('<th scope="row">Courses</th><td class="num">404</td>');
    expect(html).toContain('Open to Y4+, Y3.');
    expect(html).toContain('Next: Y2, Tue 4 Aug 13:00.');
  });
});
