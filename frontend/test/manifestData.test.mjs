import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import test from 'node:test';

import {
    IntegrityError,
    UnsupportedSchemaError,
    loadCourseIndex,
    loadDepartmentPayload,
    loadForecast,
    loadHandbookTags,
    loadPriorities,
    loadSemesterManifest,
    validateManifest,
} from '../src/model/manifestData.mjs';
import { courseTagLabels, handbookScope } from '../src/model/handbookTags.mjs';

const SEMESTER = 'Summer 2026';
const textEncoder = new TextEncoder();

function jsonResponse(body, ok = true, status = 200) {
    return { ok, status, json: async () => body };
}

function bytesFor(body) {
    return typeof body === 'string'
        ? textEncoder.encode(body)
        : textEncoder.encode(JSON.stringify(body));
}

function bytesResponse(artifact, ok = true, status = 200) {
    return {
        ok,
        status,
        arrayBuffer: async () => artifact.bytes.slice().buffer,
    };
}

async function sha256Hex(bytes) {
    const digest = await webcrypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => (
        byte.toString(16).padStart(2, '0')
    )).join('');
}

async function artifact(body, url) {
    const bytes = bytesFor(body);
    return {
        body,
        bytes,
        reference: {
            url,
            sha256: await sha256Hex(bytes),
            bytes: bytes.byteLength,
        },
    };
}

function emptyV3Summary(semester = SEMESTER) {
    return {
        schemaVersion: 3,
        kind: 'semester-summary',
        semester,
        lastReportTime: null,
        snapshotCount: 0,
        currentSnapshot: null,
        asOf: null,
        openSlotIndex: null,
        termEnd: null,
        sectionTypeNames: { L: 'Lecture' },
        totals: { enrolled: 0, capacity: 0, sections: 0, fullSections: 0, courses: 0, coursesWithSeats: 0 },
        semesterHistory: { timestamps: [], runs: [] },
        slotRecap: [],
        dayWindow: { start: null, end: null },
        timestamps: [],
        previousSeenAt: [],
        recentEvents: [],
        departments: {},
        milestones: [],
        courses: {},
    };
}

function emptyV3Department(department, semester = SEMESTER) {
    return {
        schemaVersion: 4,
        kind: 'department-detail',
        semester,
        department,
        timestamps: [],
        previousSeenAt: [],
        extraChangeTimestamps: [],
        extraChangePreviousSeenAt: [],
        changes: [],
        courses: {},
    };
}

function v3Manifest(summaryArtifact, departmentArtifacts = {}, overrides = {}) {
    return {
        manifestVersion: 3,
        dataModelVersion: 3,
        buildId: 'v3-build',
        semester: SEMESTER,
        generatedAt: '2026-06-01T00:00:00+00:00',
        currentSnapshot: null,
        summary: { schemaVersion: 3, ...summaryArtifact.reference },
        courseIndex: { schemaVersion: 2, ...summaryArtifact.reference },
        departments: Object.fromEntries(
            Object.entries(departmentArtifacts).map(([department, value]) => [
                department,
                { schemaVersion: 4, ...value.reference },
            ]),
        ),
        ...overrides,
    };
}

function pointer(current = 'manifests/current.json', previous = null) {
    return { manifestVersion: 3, current, previous };
}

test('startup fetches pointer, current manifest, and verified summary only', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const manifest = v3Manifest(summaryArtifact);
    const requests = [];
    const fetchImpl = async (url, options = {}) => {
        requests.push({ url: String(url), cache: options.cache });
        if (String(url).endsWith('/manifest.json')) {
            return jsonResponse(pointer());
        }
        if (String(url).endsWith('/manifests/current.json')) {
            return jsonResponse(manifest);
        }
        if (String(url) === summaryArtifact.reference.url) {
            return bytesResponse(summaryArtifact);
        }
        throw new Error(`unexpected request ${url}`);
    };

    const loaded = await loadSemesterManifest(
        'https://example.test/data/summer-2026/manifest.json',
        { fetchImpl, cryptoImpl: webcrypto },
    );

    assert.equal(loaded.stale, false);
    assert.deepEqual(loaded.summary, { ...emptyV3Summary(), seatMovements: [] });
    assert.deepEqual(requests.map(item => item.url), [
        'https://example.test/data/summer-2026/manifest.json',
        'https://example.test/data/summer-2026/manifests/current.json',
        'https://example.test/data/blobs/summary.json',
    ]);
    assert.equal(requests[0].cache, 'no-cache');
    assert.equal(requests[1].cache, undefined);
    assert.equal(requests[2].cache, undefined);
});

test('inlined current manifest skips the manifest fetch and resolves blob URLs against the current file', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const manifest = v3Manifest(summaryArtifact, {}, {
        summary: {
            schemaVersion: 3,
            ...summaryArtifact.reference,
            url: '../../blobs/summary.json',
        },
    });
    const requests = [];
    const fetchImpl = async url => {
        requests.push(String(url));
        if (String(url).endsWith('/manifest.json')) {
            return jsonResponse({ ...pointer('manifests/v3-build.json'), currentManifest: manifest });
        }
        if (String(url) === summaryArtifact.reference.url) {
            return bytesResponse(summaryArtifact);
        }
        throw new Error(`unexpected request ${url}`);
    };

    const loaded = await loadSemesterManifest(
        'https://example.test/data/summer-2026/manifest.json',
        { fetchImpl, cryptoImpl: webcrypto },
    );

    assert.equal(loaded.stale, false);
    assert.equal(loaded.manifestUrl, 'https://example.test/data/summer-2026/manifests/v3-build.json');
    assert.deepEqual(requests, [
        'https://example.test/data/summer-2026/manifest.json',
        'https://example.test/data/blobs/summary.json',
    ]);
});

test('inlined manifest for a different build than current is ignored', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const manifest = v3Manifest(summaryArtifact, {}, {
        summary: {
            schemaVersion: 3,
            ...summaryArtifact.reference,
            url: '../../blobs/summary.json',
        },
    });
    const requests = [];
    const fetchImpl = async url => {
        requests.push(String(url));
        if (String(url).endsWith('/manifest.json')) {
            return jsonResponse({ ...pointer(), currentManifest: manifest });
        }
        if (String(url).endsWith('/manifests/current.json')) {
            return jsonResponse(manifest);
        }
        if (String(url) === summaryArtifact.reference.url) {
            return bytesResponse(summaryArtifact);
        }
        throw new Error(`unexpected request ${url}`);
    };

    const loaded = await loadSemesterManifest(
        'https://example.test/data/summer-2026/manifest.json',
        { fetchImpl, cryptoImpl: webcrypto },
    );

    assert.equal(loaded.stale, false);
    assert.equal(loaded.manifestUrl, 'https://example.test/data/summer-2026/manifests/current.json');
    assert.deepEqual(requests, [
        'https://example.test/data/summer-2026/manifest.json',
        'https://example.test/data/summer-2026/manifests/current.json',
        'https://example.test/data/blobs/summary.json',
    ]);
});

test('invalid inlined manifest falls back to fetching the current manifest', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const manifest = v3Manifest(summaryArtifact);
    const requests = [];
    const fetchImpl = async url => {
        requests.push(String(url));
        if (String(url).endsWith('/manifest.json')) {
            return jsonResponse({
                ...pointer(),
                currentManifest: { ...manifest, dataModelVersion: 4 },
            });
        }
        if (String(url).endsWith('/manifests/current.json')) return jsonResponse(manifest);
        return bytesResponse(summaryArtifact);
    };

    const loaded = await loadSemesterManifest(
        'https://example.test/data/summer-2026/manifest.json',
        { fetchImpl, cryptoImpl: webcrypto },
    );

    assert.equal(loaded.stale, false);
    assert.equal(requests.length, 3);
    assert.match(requests[1], /manifests\/current\.json$/);
});

test('inlined current manifest whose summary fails falls back to previous', async () => {
    const goodArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/previous-summary.json',
    );
    const brokenArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/broken-summary.json',
    );
    const fetchImpl = async url => {
        const value = String(url);
        if (value.endsWith('/manifest.json')) {
            return jsonResponse({
                ...pointer('manifests/current.json', 'manifests/previous.json'),
                currentManifest: v3Manifest(brokenArtifact),
            });
        }
        if (value.endsWith('/manifests/previous.json')) {
            return jsonResponse(v3Manifest(goodArtifact));
        }
        if (value === goodArtifact.reference.url) return bytesResponse(goodArtifact);
        return jsonResponse({}, false, 404);
    };

    const loaded = await loadSemesterManifest(
        'https://example.test/data/summer-2026/manifest.json',
        { fetchImpl, cryptoImpl: webcrypto },
    );

    assert.equal(loaded.stale, true);
    assert.match(loaded.manifestUrl, /previous\.json$/);
});

test('unsupported pointer versions are rejected before following references', async () => {
    let manifestFetches = 0;
    const fetchImpl = async url => {
        if (String(url).endsWith('/manifest.json')) {
            return jsonResponse({ ...pointer(), manifestVersion: 2 });
        }
        manifestFetches += 1;
        return jsonResponse({});
    };

    await assert.rejects(
        loadSemesterManifest(
            'https://example.test/data/summer-2026/manifest.json',
            { fetchImpl },
        ),
        error => error instanceof UnsupportedSchemaError,
    );
    assert.equal(manifestFetches, 0);
});

test('unsupported data model versions are rejected without loading blobs', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    let summaryFetches = 0;
    const fetchImpl = async url => {
        if (String(url).endsWith('/manifest.json')) return jsonResponse(pointer());
        if (String(url).endsWith('/manifests/current.json')) {
            return jsonResponse(v3Manifest(summaryArtifact, {}, { dataModelVersion: 4 }));
        }
        summaryFetches += 1;
        return bytesResponse(summaryArtifact);
    };

    await assert.rejects(
        loadSemesterManifest(
            'https://example.test/data/summer-2026/manifest.json',
            { fetchImpl, cryptoImpl: webcrypto },
        ),
        error => error instanceof UnsupportedSchemaError,
    );
    assert.equal(summaryFetches, 0);
});

test('summary hash success and schema validation are enforced', async () => {
    const summary = emptyV3Summary();
    summary.registrarFiles = { sections: 'https://registrar.test/s', priorities: 'https://registrar.test/p' };
    const time = '2026-05-12T10:00:00+05:00';
    summary.milestones = [
        { time, label: 'Y4+', kind: 'slot', round: 'P1', group: 'Y4+', fullSectionsAt: 0, totalsAt: { enrolled: 5, capacity: 10 } },
        { time: '2026-06-05T17:30:00+05:00', label: 'Close', kind: 'deadline', round: null, group: null, fullSectionsAt: null, totalsAt: null },
    ];
    summary.asOf = time;
    summary.openSlotIndex = 0;
    summary.termEnd = '2026-06-06T17:30:00+05:00';
    summary.slotRecap = [{ slotIndex: 0, taken: 0, filled: 0, seatsLeftDelta: 2 }];
    summary.semesterHistory = { timestamps: [time], runs: [[0, 5, 10]] };
    summary.timestamps = [time];
    summary.previousSeenAt = [null];
    summary.recentEvents = [{ t: 0, course: 'CSCI 101', section: '1L', kind: 'capRaised', value: 2 }];
    summary.seatMovements = [[0, 0, 'CSCI 101', '1L', 2, 5]];
    summary.departments.CSCI = {
        enrolled: 5, capacity: 10, sections: 1, fullSections: 0,
        atDayStart: null, atSlotStart: 5, spark: [50], seatsLeftDelta: 2,
    };
    summary.departments.MATH = { ...summary.departments.CSCI, spark: [50] };
    const availability = { status: 'full', compact: 'FULL', sentence: '0 seats open; 10/10 enrolled.' };
    const course = {
        code: 'CSCI 101',
        department: 'CSCI',
        title: 'Intro',
        instructors: ['Ada Lovelace'],
        averageFill: 1,
        isFilled: true,
        sectionCount: 1,
        fullSectionCount: 1,
        enrolled: 10,
        capacity: 10,
        left: 0,
        limitingType: 'Lecture',
        atSlotStart: 5,
        fullBy: -1,
        availability,
    };
    const courseRow = ['CSCI', 'Intro', ['Ada Lovelace'], 1, true, 1, 1, 10, 10, 0, 'Lecture', 5, -1, availability];
    summary.courses['CSCI 101'] = courseRow;
    const summaryArtifact = await artifact(
        summary,
        'https://example.test/data/blobs/summary.json',
    );
    const manifest = v3Manifest(summaryArtifact);
    const fetchImpl = async url => {
        if (String(url).endsWith('/manifest.json')) return jsonResponse(pointer());
        if (String(url).endsWith('/manifests/current.json')) return jsonResponse(manifest);
        return bytesResponse(summaryArtifact);
    };

    const loaded = await loadSemesterManifest(
        'https://example.test/data/summer-2026/manifest.json',
        { fetchImpl, cryptoImpl: webcrypto },
    );
    assert.deepEqual(loaded.summary, {
        ...summary, courses: { 'CSCI 101': course },
        seatMovements: [{ t: 0, slotIndex: 0, course: 'CSCI 101', section: '1L', kind: 'seatsReleased', seatsLeftDelta: 2, left: 5 }],
    });

    for (const [invalidFields, error] of [
        [{ courses: { 'CSCI 101': course } }, /must be an array/],
        [{ courses: { 'CSCI 101': courseRow.slice(0, -1) } }, /must contain 14 fields/],
        [{ courses: { 'CSCI 101': courseRow.with(6, null) } }, /fullSectionCount/],
        [{ slotRecap: [{ slotIndex: 0, takenRest: 0, takenFirst5m: 0, filled: 0 }] }, /slotIndex, taken and filled/],
        [{ slotRecap: [{ ...summary.slotRecap[0], seatsLeftDelta: '2' }] }, /seatsLeftDelta/],
        [{ seatMovements: [summary.seatMovements[0].with(4, 0)] }, /invalid seat movement/],
        [{ reopenSummary: { seats: 0, sections: 0 } }, /unsupported fields/],
        [{ registrarFiles: { sections: 'https://registrar.test/s' } }, /registrarFiles\.priorities/],
        [{ recentEvents: [{ ...summary.recentEvents[0], kind: 'reopened' }] }, /kind is unsupported/],
        [{ departments: { CSCI: { ...summary.departments.CSCI, spark: Array(24).fill(50) } } }, /per opened milestone/],
    ]) {
        const invalidArtifact = await artifact(
            { ...summary, ...invalidFields },
            'https://example.test/data/blobs/invalid-summary.json',
        );
        const invalidFetch = async url => {
            if (String(url).endsWith('/manifest.json')) return jsonResponse(pointer());
            if (String(url).endsWith('/manifests/current.json')) return jsonResponse(v3Manifest(invalidArtifact));
            return bytesResponse(invalidArtifact);
        };
        await assert.rejects(
            loadSemesterManifest(
                'https://example.test/data/summer-2026/manifest.json',
                { fetchImpl: invalidFetch, cryptoImpl: webcrypto },
            ),
            error,
        );
    }
});

test('hash mismatch and byte-length mismatch reject verified blobs', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const mismatchManifest = v3Manifest(summaryArtifact, {}, {
        summary: { schemaVersion: 3, ...summaryArtifact.reference, sha256: '0'.repeat(64) },
    });
    const mismatchFetch = async url => {
        if (String(url).endsWith('/manifest.json')) return jsonResponse(pointer());
        if (String(url).endsWith('/manifests/current.json')) return jsonResponse(mismatchManifest);
        return bytesResponse(summaryArtifact);
    };
    await assert.rejects(
        loadSemesterManifest(
            'https://example.test/data/summer-2026/manifest.json',
            { fetchImpl: mismatchFetch, cryptoImpl: webcrypto },
        ),
        error => error instanceof IntegrityError && /SHA-256 mismatch/.test(error.message),
    );

    const lengthManifest = v3Manifest(summaryArtifact, {}, {
        summary: { schemaVersion: 3, ...summaryArtifact.reference, bytes: summaryArtifact.reference.bytes + 1 },
    });
    const lengthFetch = async url => {
        if (String(url).endsWith('/manifest.json')) return jsonResponse(pointer());
        if (String(url).endsWith('/manifests/current.json')) return jsonResponse(lengthManifest);
        return bytesResponse(summaryArtifact);
    };
    await assert.rejects(
        loadSemesterManifest(
            'https://example.test/data/summer-2026/manifest.json',
            { fetchImpl: lengthFetch, cryptoImpl: webcrypto },
        ),
        error => error instanceof IntegrityError && /Byte length mismatch/.test(error.message),
    );
});

test('summary semester identity mismatch is rejected', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary('Fall 2026'),
        'https://example.test/data/blobs/summary.json',
    );
    const manifest = v3Manifest(summaryArtifact);
    const fetchImpl = async url => {
        if (String(url).endsWith('/manifest.json')) return jsonResponse(pointer());
        if (String(url).endsWith('/manifests/current.json')) return jsonResponse(manifest);
        return bytesResponse(summaryArtifact);
    };

    await assert.rejects(
        loadSemesterManifest(
            'https://example.test/data/summer-2026/manifest.json',
            { fetchImpl, cryptoImpl: webcrypto },
        ),
        /summary semester does not match/,
    );
});

test('current failure falls back to a validated v3 previous manifest', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/previous-summary.json',
    );
    const previousManifest = v3Manifest(summaryArtifact);
    const fetchImpl = async url => {
        const value = String(url);
        if (value.endsWith('/manifest.json')) {
            return jsonResponse(pointer('manifests/broken.json', 'manifests/previous.json'));
        }
        if (value.endsWith('/manifests/broken.json')) return jsonResponse({}, false, 503);
        if (value.endsWith('/manifests/previous.json')) return jsonResponse(previousManifest);
        return bytesResponse(summaryArtifact);
    };

    const loaded = await loadSemesterManifest(
        'https://example.test/data/summer-2026/manifest.json',
        { fetchImpl, cryptoImpl: webcrypto },
    );

    assert.equal(loaded.stale, true);
    assert.equal(loaded.manifest.dataModelVersion, 3);
    assert.match(loaded.manifestUrl, /previous\.json$/);
    assert.deepEqual(loaded.summary.courses, {});
});

test('v2 manifests are rejected without loading blobs', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    let summaryFetches = 0;
    const fetchImpl = async url => {
        if (String(url).endsWith('/manifest.json')) return jsonResponse(pointer());
        if (String(url).endsWith('/manifests/current.json')) {
            return jsonResponse(v3Manifest(summaryArtifact, {}, { dataModelVersion: 2 }));
        }
        summaryFetches += 1;
        return bytesResponse(summaryArtifact);
    };

    await assert.rejects(
        loadSemesterManifest(
            'https://example.test/data/summer-2026/manifest.json',
            { fetchImpl, cryptoImpl: webcrypto },
        ),
        error => error instanceof UnsupportedSchemaError,
    );
    assert.equal(summaryFetches, 0);
});

test('department payload is validated, promise-cached, and fetched once', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const departmentArtifact = await artifact(
        emptyV3Department('CSCI'),
        'https://example.test/data/blobs/csci.json',
    );
    const manifest = v3Manifest(summaryArtifact, { CSCI: departmentArtifact });
    let fetchCount = 0;
    const fetchImpl = async () => {
        fetchCount += 1;
        return bytesResponse(departmentArtifact);
    };
    const cache = new Map();
    const manifestUrl = 'https://example.test/data/summer-2026/manifests/current.json';

    const [first, second] = await Promise.all([
        loadDepartmentPayload('CSCI', manifest, manifestUrl, cache, {
            fetchImpl,
            cryptoImpl: webcrypto,
        }),
        loadDepartmentPayload('CSCI', manifest, manifestUrl, cache, {
            fetchImpl,
            cryptoImpl: webcrypto,
        }),
    ]);

    assert.equal(fetchCount, 1);
    assert.equal(first, second);
    assert.equal(first.department, 'CSCI');
});

test('department v4 accepts fills and capacity raises with separate change timestamps', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const department = emptyV3Department('CSCI');
    const first = '2026-06-01T00:00:00+00:00';
    const second = '2026-06-02T00:00:00+00:00';
    const between = '2026-06-01T09:00:00+00:00';
    department.timestamps = [first, second];
    department.extraChangeTimestamps = [between];
    department.previousSeenAt = [null, between];
    department.extraChangePreviousSeenAt = [first];
    department.changes = [
        { t: 2, course: 'CSCI 101', section: '1L', kind: 'capRaised', value: 5 },
        { t: 1, course: 'CSCI 101', section: '2L', kind: 'filled' },
    ];
    department.courses['CSCI 101'] = {
        code: 'CSCI 101',
        department: 'CSCI',
        title: 'Intro',
        averageFill: 0.5,
        isFilled: false,
        sections: {
            '1L': {
                sectionId: 10,
                type: 'L',
                instructor: '',
                currentEnrollment: 5,
                currentCapacity: 10,
                currentFill: 0.5,
            },
        },
        averageHistory: [[0, 0.5], [1, 0.1234567890123456]],
        sectionHistory: {
            '1L': [[0, 5, 10], [1, 5, 10, 0.1234567890123456]],
        },
        events: [{
            timestampIdx: 0,
            eventType: 'capacity_changed',
            sectionCode: '1L',
            oldValue: '8',
            newValue: '10',
        }],
    };
    const departmentArtifact = await artifact(
        department,
        'https://example.test/data/blobs/csci.json',
    );
    const manifest = v3Manifest(summaryArtifact, { CSCI: departmentArtifact });

    const loaded = await loadDepartmentPayload(
        'CSCI',
        manifest,
        'https://example.test/data/summer-2026/manifests/current.json',
        new Map(),
        {
            fetchImpl: async () => bytesResponse(departmentArtifact),
            cryptoImpl: webcrypto,
        },
    );

    assert.deepEqual(loaded.timestamps, [first, second]);
    assert.deepEqual(loaded.changeTimestamps, [first, second, between]);
    assert.deepEqual(loaded.changes, department.changes);
    assert.deepEqual(loaded.courses['CSCI 101'], {
        s: {
            '1L': {
                t: 'L',
                in: '',
                ce: 5,
                cc: 10,
                h: [{ i: 0, f: 0.5, e: 5, c: 10 }, { i: 1, f: 0.1234567890123456, e: 5, c: 10 }],
            },
        },
        ev: [{
            timestampIdx: 0,
            eventType: 'capacity_changed',
            sectionCode: '1L',
            oldValue: '8',
            newValue: '10',
            et: 'capacity_changed',
            sc: '1L',
            ov: '8',
            nv: '10',
        }],
    });
});

test('department identity mismatch rejects and failed requests are removed for retry', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const wrongDepartmentArtifact = await artifact(
        emptyV3Department('MATH'),
        'https://example.test/data/blobs/csci-wrong.json',
    );
    const manifest = v3Manifest(summaryArtifact, { CSCI: wrongDepartmentArtifact });
    const fetchImpl = async () => bytesResponse(wrongDepartmentArtifact);
    await assert.rejects(
        loadDepartmentPayload(
            'CSCI',
            manifest,
            'https://example.test/data/summer-2026/manifests/current.json',
            new Map(),
            { fetchImpl, cryptoImpl: webcrypto },
        ),
        /department name does not match/,
    );

    const validDepartmentArtifact = await artifact(
        emptyV3Department('CSCI'),
        'https://example.test/data/blobs/csci.json',
    );
    const retryManifest = v3Manifest(summaryArtifact, { CSCI: validDepartmentArtifact });
    const cache = new Map();
    let attempts = 0;
    const retryFetch = async () => {
        attempts += 1;
        if (attempts === 1) return bytesResponse(validDepartmentArtifact, false, 503);
        return bytesResponse(validDepartmentArtifact);
    };
    const options = { fetchImpl: retryFetch, cryptoImpl: webcrypto };
    const args = [
        'CSCI',
        retryManifest,
        'https://example.test/data/summer-2026/manifests/current.json',
        cache,
        options,
    ];
    await assert.rejects(loadDepartmentPayload(...args), /HTTP 503/);
    assert.equal(cache.has('CSCI'), false);
    const retried = await loadDepartmentPayload(...args);
    assert.equal(retried.department, 'CSCI');
    assert.equal(attempts, 2);
});

test('a 404 right after a publish is retried past the browser cache', async () => {
    const summaryArtifact = await artifact(emptyV3Summary(), 'https://example.test/data/blobs/summary.json');
    const departmentArtifact = await artifact(emptyV3Department('CSCI'), 'https://example.test/data/blobs/csci.json');
    const caches = [];
    const loaded = await loadDepartmentPayload(
        'CSCI',
        v3Manifest(summaryArtifact, { CSCI: departmentArtifact }),
        'https://example.test/data/summer-2026/manifests/current.json',
        new Map(),
        {
            cryptoImpl: webcrypto,
            fetchImpl: async (_url, { cache }) => {
                caches.push(cache);
                return caches.length === 1 ? jsonResponse({}, false, 404) : bytesResponse(departmentArtifact);
            },
        },
    );
    assert.equal(loaded.department, 'CSCI');
    assert.deepEqual(caches, [undefined, 'reload']);
});

test('department hash success is accepted and a hash mismatch is rejected', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const departmentArtifact = await artifact(
        emptyV3Department('CSCI'),
        'https://example.test/data/blobs/csci.json',
    );
    const manifest = v3Manifest(summaryArtifact, { CSCI: departmentArtifact });
    const manifestUrl = 'https://example.test/data/summer-2026/manifests/current.json';

    const loaded = await loadDepartmentPayload(
        'CSCI',
        manifest,
        manifestUrl,
        new Map(),
        {
            fetchImpl: async () => bytesResponse(departmentArtifact),
            cryptoImpl: webcrypto,
        },
    );
    assert.equal(loaded.department, 'CSCI');

    const mismatchManifest = v3Manifest(summaryArtifact, {
        CSCI: {
            ...departmentArtifact,
            reference: {
                ...departmentArtifact.reference,
                sha256: '0'.repeat(64),
            },
        },
    });
    await assert.rejects(
        loadDepartmentPayload(
            'CSCI',
            mismatchManifest,
            manifestUrl,
            new Map(),
            {
                fetchImpl: async () => bytesResponse(departmentArtifact),
                cryptoImpl: webcrypto,
            },
        ),
        error => error instanceof IntegrityError && /SHA-256 mismatch/.test(error.message),
    );
});

test('summary version 2 is rejected in both the manifest and the blob', async t => {
    for (const [name, referenceVersion, summaryVersion] of [
        ['reference', 2, 3],
        ['blob', 3, 2],
    ]) {
        await t.test(name, async () => {
            const summaryArtifact = await artifact(
                { ...emptyV3Summary(), schemaVersion: summaryVersion },
                'https://example.test/data/blobs/summary.json',
            );
            const manifest = v3Manifest(summaryArtifact, {}, {
                summary: { schemaVersion: referenceVersion, ...summaryArtifact.reference },
            });
            const fetchImpl = async url => {
                if (String(url).endsWith('/manifest.json')) return jsonResponse(pointer());
                if (String(url).endsWith('/manifests/current.json')) return jsonResponse(manifest);
                return bytesResponse(summaryArtifact);
            };
            await assert.rejects(
                loadSemesterManifest(
                    'https://example.test/data/summer-2026/manifest.json',
                    { fetchImpl, cryptoImpl: webcrypto },
                ),
                error => error instanceof UnsupportedSchemaError && error.version === 2,
            );
        });
    }
});

test('department version 3 is rejected in both the manifest and the blob', async () => {
    const summary = await artifact(emptyV3Summary(), 'https://example.test/data/blobs/summary.json');
    const department = await artifact(
        { ...emptyV3Department('CSCI'), schemaVersion: 3 },
        'https://example.test/data/blobs/csci.json',
    );
    const manifest = v3Manifest(summary, { CSCI: department });
    const invalidReference = {
        ...manifest,
        departments: { CSCI: { ...manifest.departments.CSCI, schemaVersion: 3 } },
    };
    const isVersionThree = error => error instanceof UnsupportedSchemaError && error.version === 3;
    assert.throws(() => validateManifest(invalidReference), isVersionThree);
    await assert.rejects(
        loadDepartmentPayload('CSCI', manifest, 'https://example.test/data/manifests/current.json', new Map(), {
            fetchImpl: async () => bytesResponse(department),
            cryptoImpl: webcrypto,
        }),
        isVersionThree,
    );
});

test('a caller joining a request aborted by another caller retries instead of failing', async () => {
    const summaryArtifact = await artifact(
        emptyV3Summary(),
        'https://example.test/data/blobs/summary.json',
    );
    const departmentArtifact = await artifact(
        emptyV3Department('CSCI'),
        'https://example.test/data/blobs/csci.json',
    );
    const manifest = v3Manifest(summaryArtifact, { CSCI: departmentArtifact });
    const manifestUrl = 'https://example.test/data/summer-2026/manifests/current.json';
    const cache = new Map();
    let fetchCount = 0;
    const fetchImpl = (url, { signal } = {}) => {
        fetchCount += 1;
        if (!signal) return Promise.resolve(bytesResponse(departmentArtifact));
        return new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => {
                reject(new DOMException('aborted', 'AbortError'));
            });
        });
    };

    const controller = new AbortController();
    const first = loadDepartmentPayload('CSCI', manifest, manifestUrl, cache, {
        fetchImpl,
        signal: controller.signal,
        cryptoImpl: webcrypto,
    });
    const second = loadDepartmentPayload('CSCI', manifest, manifestUrl, cache, {
        fetchImpl,
        cryptoImpl: webcrypto,
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    controller.abort();

    await assert.rejects(first, { name: 'AbortError' });
    assert.equal((await second).department, 'CSCI');
    assert.equal(fetchCount, 2);
    assert.equal(cache.has('CSCI'), true);
});

test('manifest v2 and missing course index references are rejected', async () => {
    const manifest = v3Manifest(await artifact(emptyV3Summary(), '/summary.json'));
    assert.throws(
        () => validateManifest({ ...manifest, manifestVersion: 2 }),
        UnsupportedSchemaError,
    );
    assert.throws(
        () => validateManifest({ ...manifest, courseIndex: undefined }),
        /manifest.courseIndex must be an object/,
    );
});

test('the lazy course index loader verifies and decodes positional course rows', async () => {
    const manifestUrl = 'https://example.test/data/summer-2026/manifests/build.json';
    const change = { t: 0, course: 'CSCI 101', section: '1L', kind: 'capRaised', value: 5, old: 20, new: 25 };
    const sections = [['1L', 'L', 10, 25]];
    const spark = [30, 40];
    const capDeltas = [5];
    const chips = [change];
    const payload = {
        schemaVersion: 2,
        semester: SEMESTER,
        generatedAt: '2026-06-01T00:00:00+00:00',
        timestamps: ['2026-06-01T00:00:00+00:00'],
        courses: { 'CSCI 101': [sections, spark, capDeltas, chips, 100, -3] },
    };
    const term = {
        asOf: '2026-06-01T00:00:00+00:00',
        milestones: [{ time: '2026-05-28T09:00:00+05:00' }, { time: '2026-06-01T00:00:00+00:00' }],
    };
    const summary = await artifact(emptyV3Summary(), '/summary.json');
    const blob = await artifact(payload, '../../blobs/course-index.json');
    const manifest = v3Manifest(summary, {}, {
        courseIndex: { schemaVersion: 2, ...blob.reference },
    });
    const options = {
        cryptoImpl: webcrypto,
        fetchImpl: async url => {
            assert.equal(url, 'https://example.test/data/blobs/course-index.json');
            return bytesResponse(blob);
        },
    };
    assert.deepEqual(await loadCourseIndex(manifest, manifestUrl, term, options), {
        ...payload,
        courses: { 'CSCI 101': { sections, spark, capDeltas, chips, level: 100, seatsLeftDelta: -3 } },
    });
    const oldPayload = await artifact({
        ...payload,
        courses: { 'CSCI 101': [sections, spark, capDeltas, chips, 100] },
    }, blob.reference.url);
    const oldIndex = await loadCourseIndex(
        { ...manifest, courseIndex: { schemaVersion: 2, ...oldPayload.reference } },
        manifestUrl,
        term,
        { ...options, fetchImpl: async () => bytesResponse(oldPayload) },
    );
    assert.equal(oldIndex.courses['CSCI 101'].seatsLeftDelta, null);
    await assert.rejects(
        loadCourseIndex(manifest, manifestUrl, { ...term, asOf: null }, options),
        /per opened milestone/,
    );

    const invalid = await artifact({
        ...payload,
        courses: { 'CSCI 101': [sections, spark, capDeltas, Array(4).fill(change), 100] },
    }, blob.reference.url);
    await assert.rejects(
        loadCourseIndex(manifest, manifestUrl, term, { ...options, fetchImpl: async () => bytesResponse(invalid) }),
        IntegrityError,
    );
    await assert.rejects(
        loadCourseIndex(
            { ...manifest, courseIndex: { schemaVersion: 2, ...invalid.reference } },
            manifestUrl,
            term,
            { ...options, fetchImpl: async () => bytesResponse(invalid) },
        ),
        /at most three events/,
    );
});

test('forecast is optional and fetched as a verified v1 blob', async () => {
    const url = 'https://example.test/data/summer-2026/manifests/current.json';
    const summary = await artifact(emptyV3Summary(), 'https://example.test/data/blobs/summary.json');
    const body = {
        schemaVersion: 1, semester: SEMESTER, model: 'v8', builtAt: '2026-06-01T00:00:00+00:00',
        thresholds: { 1: [0.15, null], 2: [0.2, 0.7], 3: [0.2, 0.7], fillsBy: 0.5 },
        slots: ['P1 Y3', 'P1 Y2', 'P1 Y1', 'P2 Y4+', 'P2 Y3', 'P2 Y2', 'P2 Y1', 'P3'],
        programs: {}, courses: {},
    };
    const blob = await artifact(body, '../../blobs/forecast.json');
    const manifest = validateManifest(v3Manifest(summary));
    const fetches = [];
    const fetchImpl = async resource => {
        fetches.push(resource);
        return bytesResponse(blob);
    };
    assert.equal(await loadForecast(manifest, url, { fetchImpl }), null);
    assert.deepEqual(fetches, []);

    const forecast = { schemaVersion: 1, ...blob.reference };
    const withForecast = validateManifest({ ...manifest, forecast });
    assert.deepEqual(await loadForecast(withForecast, url, { fetchImpl, cryptoImpl: webcrypto }), body);
    assert.deepEqual(fetches, ['https://example.test/data/blobs/forecast.json']);
    await assert.rejects(
        loadForecast({ ...withForecast, semester: 'Spring 2027' }, url, { fetchImpl, cryptoImpl: webcrypto }),
        /semester does not match/,
    );
    assert.throws(
        () => validateManifest({ ...manifest, forecast: { ...forecast, schemaVersion: 2 } }),
        UnsupportedSchemaError,
    );
    validateManifest({ ...manifest, forecast, forecastLive: forecast, priorities: forecast, tags: { ...forecast, schemaVersion: 2 } });
    assert.throws(() => validateManifest({ ...manifest, forecastLive: {} }), /schemaVersion/);
});


test('loads and verifies the live forecast alongside its frozen forecast', async () => {
    const url = 'https://example.test/data/summer-2026/manifests/current.json';
    const summary = await artifact(emptyV3Summary(), 'https://example.test/data/blobs/summary.json');
    const builtAt = '2026-06-01T00:00:00+05:00';
    const section = { p: Array(8).fill(0.1), reasons: [] };
    const course = { permission: false, changed: false, p1: [0, 0, 0, 0], p2: [0, 0, 0, 0], sections: { '1L': section } };
    const frozen = await artifact({
        schemaVersion: 1, semester: SEMESTER, model: 'v8', builtAt,
        thresholds: { 1: [0.15, null], 2: [0.2, 0.7], 3: [0.2, 0.7], fillsBy: 0.5 },
        slots: ['P1 Y3', 'P1 Y2', 'P1 Y1', 'P2 Y4+', 'P2 Y3', 'P2 Y2', 'P2 Y1', 'P3'],
        programs: {}, courses: { CSCI: course },
    }, '../../blobs/frozen.json');
    const update = { p: { 'P1 Y3': 0.6 }, fill: 0.85, sibFull: 0, siblings: 1 };
    const live = await artifact({
        schemaVersion: 1, semester: SEMESTER, forecastBuiltAt: builtAt,
        asOf: { slot: 'P1 Y4+', snapshotAt: '2026-06-02T09:28:00+05:00' },
        courses: { CSCI: { '1L': update } },
    }, '../../blobs/live.json');
    const forecast = { schemaVersion: 1, ...frozen.reference };
    const forecastLive = { schemaVersion: 1, ...live.reference };
    const manifest = validateManifest(v3Manifest(summary, {}, { forecast, forecastLive }));
    const options = {
        fetchImpl: async resource => bytesResponse(resource.endsWith('/live.json') ? live : frozen),
        cryptoImpl: webcrypto,
    };
    const loaded = await loadForecast(manifest, url, options);
    assert.deepEqual(loaded.courses.CSCI.sections['1L'].live, update);
    assert.throws(() => validateManifest({ ...manifest, forecastLive: { ...forecastLive, schemaVersion: 2 } }),
        UnsupportedSchemaError);
    assert.throws(() => validateManifest(v3Manifest(summary, {}, { forecastLive })), /needs forecast/);
    const corrupt = { ...forecastLive, sha256: '0'.repeat(64) };
    const fallback = await loadForecast({ ...manifest, forecastLive: corrupt }, url, options);
    assert.equal(fallback.courses.CSCI.sections['1L'].live, undefined);
    assert.deepEqual(fallback.courses.CSCI.sections['1L'].p, section.p);
});

test('the optional priorities blob verifies the digest and expands shared tier rules', async () => {
    const manifestUrl = 'https://example.test/data/summer-2026/manifests/build.json';
    const rule = { school: 'SCAI', major: 'Computer Science', year: 3, undeclared: false };
    const course = { permission: false, tiers: [[], [0], [], []], rawTiers: ['', '3 year UG SCAI Computer Science', '', ''] };
    const payload = {
        schemaVersion: 1, semester: SEMESTER, fetchedAt: '2026-06-01T00:00:00+00:00',
        programs: { SCAI: ['Computer Science'] }, rules: [rule], courses: { 'CSCI 101': course },
    };
    const manifest = v3Manifest(await artifact(emptyV3Summary(), '/summary.json'));
    assert.equal(await loadPriorities(manifest, manifestUrl), null);
    const blob = await artifact(payload, '../../blobs/priorities.json');
    manifest.priorities = { schemaVersion: 1, ...blob.reference };
    validateManifest(manifest);
    const options = {
        cryptoImpl: webcrypto,
        fetchImpl: async url => {
            assert.equal(url, 'https://example.test/data/blobs/priorities.json');
            return bytesResponse(blob);
        },
    };
    const result = await loadPriorities(manifest, manifestUrl, options);
    assert.deepEqual(result.programs, payload.programs);
    assert.deepEqual(result.courses['CSCI 101'], { ...course, tiers: [[], [rule], [], []] });
    assert.throws(
        () => validateManifest({ ...manifest, priorities: { ...manifest.priorities, schemaVersion: 2 } }),
        UnsupportedSchemaError,
    );
    await assert.rejects(loadPriorities({
        ...manifest, priorities: { ...manifest.priorities, sha256: '0'.repeat(64) },
    }, manifestUrl, options), IntegrityError);
});

test('the verified handbook blob supplies course labels for the selected profile', async () => {
    const manifestUrl = 'https://example.test/data/fall-2026/manifests/build.json';
    const payload = {
        schemaVersion: 2, semester: 'Fall 2026',
        profileMap: { 2026: { SCAI: { 'Computer Science': 'CS' } }, 2023: { SCAI: { 'Computer Science': 'CS' } } },
        programs: {
            2026: { CS: { tags: [{ id: 'Tech elective', label: 'Technical elective', group: 'elective' }], courses: { 'CSCI 305': [0] } } },
            2023: { CS: { tags: [{ id: 'Major req', label: 'Major requirements', group: 'major' }], courses: { 'CSCI 305': [0] } } },
        },
    };
    const blob = await artifact(payload, '../../blobs/tags.json');
    const manifest = { semester: payload.semester, tags: { schemaVersion: 2, ...blob.reference } };
    const result = await loadHandbookTags(manifest, manifestUrl, {
        fetchImpl: async () => bytesResponse(blob), cryptoImpl: webcrypto,
    });
    const profile = { school: 'SCAI', major: 'Computer Science', undeclared: false };
    const labels = selected => courseTagLabels(handbookScope(result, selected, manifest.semester)?.tags ?? null, 'CSCI 305');
    assert.deepEqual(labels({ ...profile, year: 1 }), ['Technical elective']);
    assert.deepEqual(labels({ ...profile, year: 4 }), ['Major requirements']);
    assert.deepEqual(labels({ ...profile, year: 2 }), []);
    assert.deepEqual(labels({ ...profile, year: 5 }), []);
    assert.deepEqual(labels(null), []);
});
