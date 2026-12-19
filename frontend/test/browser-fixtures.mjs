import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const siteDirectory = process.env.SEATWATCH_SITE_DIR || 'public';
export const { clocks, semester } = JSON.parse(
    readFileSync(new URL('../../output/generated-site-smoke/states.json', import.meta.url), 'utf8'),
);

export function readSiteJson(relativePath) {
    return JSON.parse(readFileSync(resolve(siteDirectory, relativePath), 'utf8'));
}

export async function routeFixtureBlob(page, reference, url, payload) {
    const body = JSON.stringify(payload);
    Object.assign(reference, { bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex') });
    await page.route(`**${url}`, route => route.fulfill({ body, contentType: 'application/json' }));
}

export const longInstructors = ['Saniya Barbolova', 'Zharaskhan Temirkhanov', 'Moldir Kaiynbayeva', 'Raola Yerbolat'];
export const longTitle = 'Fundamentals of Social and Cultural Data Science with Python';

export async function routeFixturePriorities(page, { forecast = false, full = false, live = false, tags = false, many = false, noSeats = false, older = false, term = semester } = {}) {
    const pointerPath = `/data/${term}/manifest.json`;
    const pointer = readSiteJson(pointerPath.slice(1));
    const manifest = pointer.currentManifest;
    const fetchedAt = '2026-08-01T09:00:00+05:00';
    const priorities = {
        schemaVersion: 1, semester: manifest.semester, fetchedAt,
        programs: { SCAI: ['Computer Science', 'Robotics Engineering'], SSH: ['Physics'] },
        rules: [
            { school: 'SCAI', major: 'Computer Science', year: 3, undeclared: false },
            { school: 'SSH', major: null, year: null, undeclared: false },
        ],
        courses: {
            'ECON 101': {
                permission: false, tiers: [[1], [], [], []], rawTiers: ['SSH', '', '', ''],
            },
            'MATH 161': {
                permission: false, tiers: older ? [[0], [], [], []] : [[], [0], [], []],
                rawTiers: older ? ['3 year UG SCAI Computer Science', '', '', ''] : ['', '3 year UG SCAI Computer Science', '', ''],
            },
            'KAZ 368': { permission: true, tiers: [[], [], [], []], rawTiers: ['Permission only', '', '', ''] },
            'ANT 101': { permission: false, tiers: [[1], [], [], []], rawTiers: ['SSH', '', '', ''] },
        },
    };
    if (many) {
        const programs = ['Anthropology', 'Biological Sciences', 'Chemistry', 'Economics', 'History', 'Mathematics',
            'Physics', 'Political Science and International Relations', 'Sociology', 'World Languages, Literature and Culture'];
        priorities.rules.push(...programs.map(major => ({ school: 'SSH', major, year: null, undeclared: false })));
        priorities.courses['MATH 161'].tiers[0].push(...programs.map((_, index) => index + 2));
    }
    const url = `/data/blobs/fixture-priorities-${term}.json`;
    manifest.priorities = { schemaVersion: 1, url };
    if (tags) {
        const tagsUrl = '/data/blobs/fixture-tags.json';
        manifest.tags = { schemaVersion: 2, url: tagsUrl };
        const technical = { id: 'Tech elective', label: 'Technical elective', group: 'elective' };
        await routeFixtureBlob(page, manifest.tags, tagsUrl, {
            schemaVersion: 2, semester: manifest.semester,
            profileMap: {
                2026: { SCAI: { 'Computer Science': 'Computer Science' } },
                2025: { SCAI: { 'Computer Science': 'Computer Science' }, SSH: { Physics: 'Physics' } },
            },
            programs: {
                2026: { 'Computer Science': {
                    tags: [technical, { id: 'Kazakh', label: 'Kazakh language', group: 'core' },
                        { id: 'Major req', label: 'Major requirements', group: 'major' }],
                    courses: { 'MATH 161': [0], 'PHYS 101': [2], 'KAZ 100': [1], 'KAZ 368': [1] },
                } },
                2025: {
                    'Computer Science': { tags: [technical], courses: { 'MATH 161': [0] } },
                    Physics: { tags: [{ id: 'NatSci elective', label: 'Natural Sciences elective', group: 'elective' }],
                        courses: { 'PHYS 101': [0] } },
                },
            },
        });
    }
    if (forecast || live) {
        const builtAt = '2026-08-01T10:00:00+05:00';
        priorities.courses['KAZ 100'] = priorities.courses['MATH 161'];
        const forecastUrl = '/data/blobs/fixture-forecast.json';
        manifest.forecast = { schemaVersion: 1, url: forecastUrl };
        const open = { p: Array(8).fill(0.1), reasons: [] };
        const likelyFull = {
            p: [0.1, 0.2, 0.3, 0.55, 0.8, 0.8, 0.85, 0.9],
            reasons: [{ code: 'history', term: 'Fall 2025', match: 'instructor', prof: 'Test Instructor', fullBy: 'P2 Y4+' }],
        };
        const record = sections => ({ permission: false, changed: false, p1: [10, 0, 0, 0], p2: [0, 0, 0, 0], sections });
        await routeFixtureBlob(page, manifest.forecast, forecastUrl, {
            schemaVersion: 1, semester: manifest.semester, builtAt, model: 'v8',
            thresholds: { 1: [0.15, null], 2: [0.2, 0.7], 3: [0.2, 0.7], fillsBy: 0.5 },
            slots: ['P1 Y3', 'P1 Y2', 'P1 Y1', 'P2 Y4+', 'P2 Y3', 'P2 Y2', 'P2 Y1', 'P3'], programs: {},
            courses: {
                'MATH 161': { ...record({ '1L': likelyFull, '1R': likelyFull, '3L': open }), tiersChanged: true },
                'KAZ 100': record({ '001': open }),
                'KAZ 368': { ...record({ '001': open }), permission: true },
                'ANT 101': record({ '001': likelyFull }),
                'ANT 233': record({ '001': likelyFull }),
            },
        });
        if (live) {
            const liveUrl = '/data/blobs/fixture-forecast-live.json';
            manifest.forecastLive = { schemaVersion: 1, url: liveUrl };
            await routeFixtureBlob(page, manifest.forecastLive, liveUrl, {
                schemaVersion: 1,
                semester: manifest.semester,
                forecastBuiltAt: builtAt,
                asOf: { slot: 'P1 Y4+', snapshotAt: '2026-08-05T09:30:00+05:00' },
                courses: {
                    'MATH 161': {
                        '1R': { fill: 0.47, sibFull: 0, siblings: 1, p: { 'P2 Y4+': 0.08, 'P2 Y3': 0.1 } },
                    },
                },
            });
        }
    }
    if (full || many || noSeats) await routeFixtureMathRows(page, pointerPath, pointer, { full, many, noSeats });
    await page.route(`**${pointerPath}`, route => route.fulfill({ json: pointer }));
    await routeFixtureBlob(page, manifest.priorities, url, priorities);
}


async function routeFixtureMathRows(page, pointerPath, pointer, { full, many, noSeats }) {
    const manifest = pointer.currentManifest;
    const manifestUrl = new URL(pointer.current, `http://seatwatch.test${pointerPath}`);
    const department = manifest.departments.MATH;
    const detailUrl = new URL(department.url, manifestUrl).pathname;
    const detail = readSiteJson(detailUrl.slice(1));
    const section = detail.courses['MATH 161'].sections['1R'];
    if (full) section.currentEnrollment = section.currentCapacity;
    if (many) {
        const course = detail.courses['MATH 161'];
        course.sections['3L'].instructor = longInstructors.join(', ');
        for (let number = 4; number <= 10; number++) {
            const code = `${number}L`;
            course.sections[code] = { ...course.sections['1L'] };
            course.sectionHistory[code] = course.sectionHistory['1L'];
        }
    }
    await routeFixtureBlob(page, department, detailUrl, detail);

    const summaryUrl = new URL(manifest.summary.url, manifestUrl).pathname;
    const summary = readSiteJson(summaryUrl.slice(1));
    const course = summary.courses['MATH 161'];
    // The published course row packs enrolled, capacity and left at indices 7–9.
    if (full) course.splice(7, 3, course[8], course[8], 0);
    if (many) {
        course[1] = longTitle;
        course[2] = longInstructors;
    }
    if (noSeats) {
        // Summary row: enrolled(7), capacity(8), left(9), limitingType(10), atSlotStart(11), fullBy(12), availability(13).
        course.splice(7, 3, 0, 0, 0);
        course[10] = null;
        course[12] = -1;
        course[13] = { status: 'no-seats', compact: 'No seats', sentence: 'The registrar lists this course without seats.' };
        const indexPath = new URL(manifest.courseIndex.url, manifestUrl).pathname;
        const index = readSiteJson(indexPath.slice(1));
        index.courses['MATH 161'][0] = index.courses['MATH 161'][0].map(([code, type]) => [code, type, 0, 0]);
        await routeFixtureBlob(page, manifest.courseIndex, indexPath, index);
    }
    await routeFixtureBlob(page, manifest.summary, summaryUrl, summary);
}
