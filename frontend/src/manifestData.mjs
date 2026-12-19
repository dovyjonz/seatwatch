import {
    FORECAST_SCHEMA_VERSION,
    LIVE_SCHEMA_VERSION,
    applyLiveForecast,
    validateForecast,
    validateLiveForecast,
} from './model/forecast.mjs';
import { PRIORITIES_SCHEMA_VERSION } from './model/priority.mjs';
import { handbookGroups, TAGS_SCHEMA_VERSION } from './model/handbookTags.mjs';
import { seatMovementKind } from './model/seatMovement.mjs';
import { recapMilestones, toInstant } from './model/slots.mjs';
import { seatFill } from './model/status.mjs';

const MANIFEST_VERSION = 3;
const DATA_MODEL_VERSION_V3 = 3;
const OPTIONAL_BLOB_KEYS = ['forecast', 'forecastLive', 'priorities', 'tags'];
const OPTIONAL_SCHEMA_VERSIONS = {
    forecast: FORECAST_SCHEMA_VERSION,
    forecastLive: LIVE_SCHEMA_VERSION,
    priorities: PRIORITIES_SCHEMA_VERSION,
    tags: TAGS_SCHEMA_VERSION,
};
const SUMMARY_SCHEMA_VERSION = 3;
const DEPARTMENT_SCHEMA_VERSION = 4;
const COURSE_INDEX_SCHEMA_VERSION = 2;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;
// Summary rows carry availability only for these. Keep in sync with static_manifest.py.
const SUMMARY_AVAILABILITY_STATUSES = new Set(['full', 'required-type-full', 'no-seats']);
const SEAT_COUNT_FIELDS = ['enrolled', 'capacity', 'sections', 'fullSections'];
const CHANGE_KINDS = new Set([
    'filled', 'capRaised', 'capCut', 'capReverted',
    'added', 'removed', 'moved', 'replaced', 'typeChanged',
    'profAssigned', 'profReplaced', 'profNowTBA', 'coTeacher',
]);
const CHANGE_FIELDS = new Set(['t', 'course', 'section', 'kind', 'value', 'over', 'related', 'old', 'new']);
const SUMMARY_FIELDS = new Set([
    'schemaVersion', 'kind', 'semester', 'lastReportTime', 'snapshotCount',
    'currentSnapshot', 'milestones', 'courses', 'asOf', 'openSlotIndex', 'termEnd',
    'sectionTypeNames', 'registrarFiles', 'totals', 'semesterHistory', 'slotRecap', 'dayWindow',
    'departments', 'timestamps', 'previousSeenAt', 'recentEvents', 'seatMovements',
]);
const RECAP_FIELDS = new Set(['slotIndex', 'taken', 'filled', 'seatsLeftDelta']);
// Wire order for summary.courses rows. Keep in sync with static_manifest.py.
const SUMMARY_COURSE_FIELDS = [
    'department', 'title', 'instructors', 'averageFill', 'isFilled',
    'sectionCount', 'fullSectionCount', 'enrolled', 'capacity', 'left',
    'limitingType', 'atSlotStart', 'fullBy', 'availability',
];

export class UnsupportedSchemaError extends Error {
    constructor(contract, version) {
        const renderedVersion = version === undefined
            ? 'missing'
            : JSON.stringify(version);
        super(`Unsupported ${contract} version: ${renderedVersion}`);
        this.name = 'UnsupportedSchemaError';
        this.contract = contract;
        this.version = version;
    }
}

export class IntegrityError extends Error {
    constructor(message) {
        super(message);
        this.name = 'IntegrityError';
    }
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireRecord(value, context) {
    if (!isRecord(value)) {
        throw new Error(`${context} must be an object`);
    }
    return value;
}

function requireString(value, context) {
    if (typeof value !== 'string' || value.length === 0) {
        throw new Error(`${context} must be a non-empty string`);
    }
    return value;
}

function requireText(value, context) {
    if (typeof value !== 'string') {
        throw new Error(`${context} must be a string`);
    }
    return value;
}

function requireFiniteNumber(value, context) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`${context} must be a finite number`);
    }
    return value;
}

function requireNonNegativeInteger(value, context) {
    if (!Number.isInteger(value) || value < 0) {
        throw new Error(`${context} must be a non-negative integer`);
    }
    return value;
}

function requireSupportedVersion(actual, expected, contract) {
    if (actual !== expected) {
        throw new UnsupportedSchemaError(contract, actual);
    }
}

function requireArray(value, context) {
    if (!Array.isArray(value)) {
        throw new Error(`${context} must be an array`);
    }
    return value;
}

function validateSnapshot(value, context) {
    if (value === null) return;
    const snapshot = requireRecord(value, context);
    const fields = ['id', 'observedAt', 'overallFill'];
    for (const field of fields) {
        const fieldValue = snapshot[field];
        if (field === 'id') {
            if (!Number.isInteger(fieldValue)) {
                throw new Error(`${context}.id must be an integer`);
            }
        } else if (field === 'observedAt') {
            requireString(fieldValue, `${context}.observedAt`);
        } else {
            requireFiniteNumber(fieldValue, `${context}.overallFill`);
        }
    }
}

function validateMilestones(milestones, context) {
    let slotCount = 0;
    for (const [index, milestoneValue] of requireArray(milestones, context).entries()) {
        const field = `${context}[${index}]`;
        const milestone = requireRecord(milestoneValue, field);
        for (const key of ['time', 'label']) {
            requireText(milestone[key], `${field}.${key}`);
        }
        if (milestone.kind === 'slot') {
            requireText(milestone.round, `${field}.round`);
            requireText(milestone.group, `${field}.group`);
            slotCount += 1;
        } else if (milestone.kind !== 'deadline' || milestone.round !== null || milestone.group !== null) {
            throw new Error(`${field} must be a slot or a deadline with null round and group`);
        }
        if (milestone.fullSectionsAt !== null) {
            requireNonNegativeInteger(milestone.fullSectionsAt, `${field}.fullSectionsAt`);
        }
        if (milestone.totalsAt !== null) {
            validateCounts(milestone.totalsAt, `${field}.totalsAt`, ['enrolled', 'capacity']);
        }
    }
    return slotCount;
}

function validateBlobReference(
    reference,
    context,
    schemaVersion = DEPARTMENT_SCHEMA_VERSION,
) {
    const value = requireRecord(reference, context);
    requireSupportedVersion(
        value.schemaVersion,
        schemaVersion,
        `${context} schema`,
    );
    requireString(value.url, `${context}.url`);
    if (typeof value.sha256 !== 'string' || !SHA256_PATTERN.test(value.sha256)) {
        throw new Error(`${context}.sha256 must be a SHA-256 hex digest`);
    }
    if (value.bytes !== undefined) {
        requireNonNegativeInteger(value.bytes, `${context}.bytes`);
    }
    return value;
}

function validatePointer(pointer) {
    const value = requireRecord(pointer, 'manifest pointer');
    requireSupportedVersion(
        value.manifestVersion,
        MANIFEST_VERSION,
        'manifest pointer',
    );
    requireString(value.current, 'manifest pointer.current');
    if (value.previous !== null && value.previous !== undefined) {
        requireString(value.previous, 'manifest pointer.previous');
    }
    if (value.currentManifest !== null && value.currentManifest !== undefined) {
        requireRecord(value.currentManifest, 'manifest pointer.currentManifest');
    }
    return value;
}

export function validateManifest(manifest) {
    const value = requireRecord(manifest, 'immutable manifest');
    requireSupportedVersion(
        value.manifestVersion,
        MANIFEST_VERSION,
        'manifest',
    );
    requireSupportedVersion(
        value.dataModelVersion,
        DATA_MODEL_VERSION_V3,
        'data model',
    );
    requireString(value.buildId, 'manifest.buildId');
    requireString(value.semester, 'manifest.semester');
    requireString(value.generatedAt, 'manifest.generatedAt');
    validateSnapshot(
        value.currentSnapshot,
        'manifest.currentSnapshot',
    );
    validateBlobReference(
        value.summary,
        'manifest.summary',
        SUMMARY_SCHEMA_VERSION,
    );
    validateBlobReference(value.courseIndex, 'manifest.courseIndex', COURSE_INDEX_SCHEMA_VERSION);
    for (const key of OPTIONAL_BLOB_KEYS) {
        if (!Object.hasOwn(value, key)) continue;
        const context = `manifest.${key}`;
        const reference = requireRecord(value[key], context);
        const version = requireNonNegativeInteger(reference.schemaVersion, `${context}.schemaVersion`);
        if (version === 0) throw new Error(`${context}.schemaVersion must be positive`);
        validateBlobReference(reference, context, OPTIONAL_SCHEMA_VERSIONS[key]);
    }

    if (value.forecastLive && !value.forecast) throw new Error('manifest.forecastLive needs forecast');
    if (value.tags && !value.priorities) throw new Error('manifest.tags needs priorities');

    const departments = requireRecord(value.departments, 'manifest.departments');
    for (const [department, reference] of Object.entries(departments)) {
        requireString(department, 'manifest department name');
        validateBlobReference(
            reference,
            `manifest.departments.${department}`,
        );
    }
    return value;
}

function validateCounts(value, context, fields) {
    const record = requireRecord(value, context);
    for (const field of fields) {
        requireNonNegativeInteger(record[field], `${context}.${field}`);
    }
}

function openedMilestoneCount({ milestones, asOf }) {
    const observed = toInstant(asOf);
    return milestones.filter(milestone => toInstant(milestone.time) <= observed).length;
}

function validateSpark(value, context, sparkCount) {
    const spark = requireArray(value, context);
    if (spark.length !== sparkCount || !spark.every(point => Number.isInteger(point) && point >= 0)) {
        throw new Error(`${context} must contain one non-negative integer per opened milestone`);
    }
}

function validateDepartmentTotals(value, context, sparkCount) {
    const department = requireRecord(value, context);
    validateCounts(department, context, SEAT_COUNT_FIELDS);
    for (const field of ['atDayStart', 'atSlotStart']) {
        if (department[field] !== null) requireNonNegativeInteger(department[field], `${context}.${field}`);
    }
    validateSpark(department.spark, `${context}.spark`, sparkCount);
    validateSeatsLeftDelta(department.seatsLeftDelta, context);
}

function validateSeatsLeftDelta(value, context) {
    if (value !== undefined && value !== null && !Number.isInteger(value)) {
        throw new Error(`${context}.seatsLeftDelta must be an integer or null`);
    }
}

function validateRegistrarFiles(value) {
    if (value === undefined) return;
    const files = requireRecord(value, 'summary.registrarFiles');
    for (const field of ['sections', 'priorities']) requireText(files[field], `summary.registrarFiles.${field}`);
}

function validateSummaryAggregates(summary, slotCount) {
    for (const field of ['asOf', 'termEnd']) {
        if (summary[field] !== null) requireText(summary[field], `summary.${field}`);
    }
    if (summary.openSlotIndex !== null && !isValidTimestampIndex(summary.openSlotIndex, slotCount)) {
        throw new Error('summary.openSlotIndex is outside the slot list');
    }
    for (const name of Object.values(requireRecord(summary.sectionTypeNames, 'summary.sectionTypeNames'))) {
        requireText(name, 'summary.sectionTypeNames value');
    }
    validateRegistrarFiles(summary.registrarFiles);
    validateCounts(summary.totals, 'summary.totals', [...SEAT_COUNT_FIELDS, 'courses', 'coursesWithSeats']);
    const day = requireRecord(summary.dayWindow, 'summary.dayWindow');
    for (const field of ['start', 'end']) {
        if (day[field] !== null) requireText(day[field], `summary.dayWindow.${field}`);
    }
    const history = requireRecord(summary.semesterHistory, 'summary.semesterHistory');
    const timestamps = requireArray(history.timestamps, 'summary.semesterHistory.timestamps');
    for (const time of timestamps) requireText(time, 'summary.semesterHistory timestamp');
    for (const run of requireArray(history.runs, 'summary.semesterHistory.runs')) {
        if (!Array.isArray(run) || run.length !== 3
            || !isValidTimestampIndex(run[0], timestamps.length)
            || !run.every(value => Number.isInteger(value) && value >= 0)) {
            throw new Error('summary.semesterHistory.runs must contain [timestamp index, enrolled, capacity]');
        }
    }
    const recapCount = recapMilestones(summary.milestones).length;
    for (const [index, value] of requireArray(summary.slotRecap, 'summary.slotRecap').entries()) {
        const context = `summary.slotRecap[${index}]`;
        const recap = requireRecord(value, context);
        if (!isValidTimestampIndex(recap.slotIndex, recapCount)) {
            throw new Error(`${context}.slotIndex is outside the recap milestone list`);
        }
        requireNonNegativeInteger(recap.filled, `${context}.filled`);
        if (!Number.isInteger(recap.taken) || Object.keys(recap).some(field => !RECAP_FIELDS.has(field))) {
            throw new Error(`${context} must contain slotIndex, taken and filled with optional seatsLeftDelta`);
        }
        validateSeatsLeftDelta(recap.seatsLeftDelta, context);
    }
    const sparkCount = openedMilestoneCount(summary);
    for (const [code, value] of Object.entries(requireRecord(summary.departments, 'summary.departments'))) {
        validateDepartmentTotals(value, `summary.departments.${code}`, sparkCount);
    }
}

function decodeSummaryCourse(code, value, slotCount) {
    const context = `summary.courses.${code}`;
    const row = requireArray(value, context);
    if (row.length !== SUMMARY_COURSE_FIELDS.length) {
        throw new Error(`${context} must contain ${SUMMARY_COURSE_FIELDS.length} fields`);
    }
    const course = Object.fromEntries(SUMMARY_COURSE_FIELDS.map((field, index) => [field, row[index]]));
    requireString(course.department, `${context}.department`);
    requireText(course.title, `${context}.title`);
    for (const name of requireArray(course.instructors, `${context}.instructors`)) {
        requireText(name, `${context}.instructors[]`);
    }
    requireFiniteNumber(course.averageFill, `${context}.averageFill`);
    if (typeof course.isFilled !== 'boolean') {
        throw new Error(`${context}.isFilled must be a boolean`);
    }
    validateCounts(course, context, ['sectionCount', 'fullSectionCount', 'enrolled', 'capacity', 'left']);
    if (course.atSlotStart !== null) requireNonNegativeInteger(course.atSlotStart, `${context}.atSlotStart`);
    if (course.limitingType !== null) requireText(course.limitingType, `${context}.limitingType`);
    if (course.fullBy !== -1 && !isValidTimestampIndex(course.fullBy, slotCount)) {
        throw new Error(`${context}.fullBy must be -1 or an index into the slot list`);
    }
    if (course.availability !== null) {
        const availability = requireRecord(course.availability, `${context}.availability`);
        if (!SUMMARY_AVAILABILITY_STATUSES.has(availability.status)) {
            throw new Error(`${context}.availability.status must describe a full course or no seats`);
        }
        requireText(availability.compact, `${context}.availability.compact`);
        requireText(availability.sentence, `${context}.availability.sentence`);
    }
    return { code, ...course };
}

function validateV3Summary(summary, semester) {
    requireSupportedVersion(
        summary.schemaVersion,
        SUMMARY_SCHEMA_VERSION,
        'summary',
    );
    if (summary.kind !== 'semester-summary') {
        throw new Error('summary.kind is unsupported');
    }
    if (summary.semester !== semester) {
        throw new Error('summary semester does not match the manifest');
    }
    if (Object.keys(summary).some(field => !SUMMARY_FIELDS.has(field))) {
        throw new Error('summary has unsupported fields');
    }
    if (summary.lastReportTime !== null) {
        requireText(summary.lastReportTime, 'summary.lastReportTime');
    }
    requireNonNegativeInteger(summary.snapshotCount, 'summary.snapshotCount');
    validateSnapshot(summary.currentSnapshot, 'summary.currentSnapshot');
    const slotCount = validateMilestones(summary.milestones, 'summary.milestones');
    validateSummaryAggregates(summary, slotCount);
    const recent = requireArray(summary.recentEvents, 'summary.recentEvents');
    if (recent.length > 150) throw new Error('summary.recentEvents exceeds the event limit');
    const timestamps = requireArray(summary.timestamps, 'summary.timestamps');
    for (const time of timestamps) requireText(time, 'summary.timestamps entry');
    validatePreviousSeen(summary.previousSeenAt, timestamps, 'summary.previousSeenAt');
    validateChanges(recent, timestamps.length, 'summary.recentEvents');
    const recapCount = recapMilestones(summary.milestones).length;
    const seatMovements = (Object.hasOwn(summary, 'seatMovements')
        ? requireArray(summary.seatMovements, 'summary.seatMovements') : []).map((value, index) => {
        const field = `summary.seatMovements[${index}]`;
        const row = requireArray(value, field);
        if (row.length !== 6) throw new Error(`${field} must be a six-field seat movement row`);
        const [t, slotIndex, course, section, seatsLeftDelta, left] = row;
        requireString(course, `${field}.course`);
        requireString(section, `${field}.section`);
        requireNonNegativeInteger(left, `${field}.left`);
        if (!isValidTimestampIndex(t, timestamps.length)
            || !Number.isInteger(slotIndex) || slotIndex < -1 || slotIndex >= recapCount
            || !Number.isInteger(seatsLeftDelta) || seatsLeftDelta === 0) {
            throw new Error(`${field} contains an invalid seat movement`);
        }
        return { t, slotIndex, course, section, seatsLeftDelta, left, kind: seatMovementKind(seatsLeftDelta, left) };
    });

    const courseRows = Object.entries(requireRecord(summary.courses, 'summary.courses'));
    const courses = Object.fromEntries(courseRows.map(([code, row]) => {
        requireString(code, 'summary course code');
        return [code, decodeSummaryCourse(code, row, slotCount)];
    }));
    return { ...summary, courses, seatMovements };
}

function validateTimestampIndex(value, timestampCount, context) {
    const index = requireNonNegativeInteger(value, `${context}.timestampIdx`);
    if (index >= timestampCount) {
        throw new Error(`${context}.timestampIdx is outside the timestamp table`);
    }
}

function isValidTimestampIndex(value, timestampCount) {
    return Number.isInteger(value) && value >= 0 && value < timestampCount;
}

function validateChanges(value, timestampCount, context) {
    for (const [index, entry] of requireArray(value, context).entries()) {
        const field = `${context}[${index}]`;
        const change = requireRecord(entry, field);
        if (Object.keys(change).some(key => !CHANGE_FIELDS.has(key))) {
            throw new Error(`${field} has unsupported fields`);
        }
        requireString(change.course, `${field}.course`);
        requireString(change.section, `${field}.section`);
        if (!CHANGE_KINDS.has(change.kind)) throw new Error(`${field}.kind is unsupported`);
        if (!isValidTimestampIndex(change.t, timestampCount)) {
            throw new Error(`${field}.t is outside the timestamp table`);
        }
        for (const key of ['value', 'over']) {
            if (Object.hasOwn(change, key) && !Number.isInteger(change[key])) {
                throw new Error(`${field}.${key} must be an integer`);
            }
        }
        if (Object.hasOwn(change, 'related')) requireText(change.related, `${field}.related`);
        for (const key of ['old', 'new']) {
            if (Object.hasOwn(change, key) && typeof change[key] !== 'string' && !Number.isInteger(change[key])) {
                throw new Error(`${field}.${key} must be a string or integer`);
            }
        }
    }
}

function decodeCourseIndex(payload, manifest, sparkCount) {
    const index = requireRecord(payload, 'course index');
    requireSupportedVersion(index.schemaVersion, COURSE_INDEX_SCHEMA_VERSION, 'course index');
    if (index.semester !== manifest.semester || index.generatedAt !== manifest.generatedAt) {
        throw new Error('course index does not match the manifest');
    }
    const timestamps = requireArray(index.timestamps, 'course index.timestamps');
    for (const timestamp of timestamps) {
        if (Number.isNaN(Date.parse(requireString(timestamp, 'course index timestamp')))) {
            throw new Error('course index timestamp must be a date');
        }
    }
    const courses = Object.fromEntries(
        Object.entries(requireRecord(index.courses, 'course index.courses')).map(([code, row]) => {
            const field = `course index.courses.${code}`;
            if (!code || ![5, 6].includes(requireArray(row, field).length)) {
                throw new Error(`${field} must be a five- or six-field course row`);
            }
            const [sections, spark, capDeltas, chips, level, seatsLeftDelta = null] = row;
            for (const section of requireArray(sections, `${field}.sections`)) {
                if (requireArray(section, `${field} section`).length !== 4) {
                    throw new Error(`${field} contains an invalid section row`);
                }
                const [sectionCode, type, enrolled, capacity] = section;
                requireString(sectionCode, `${field} section code`);
                requireText(type, `${field} section type`);
                requireNonNegativeInteger(enrolled, `${field} section enrollment`);
                requireNonNegativeInteger(capacity, `${field} section capacity`);
            }
            validateSpark(spark, `${field}.spark`, sparkCount);
            if (requireArray(capDeltas, `${field}.capDeltas`).some(delta => !Number.isInteger(delta) || delta === 0)) {
                throw new Error(`${field}.capDeltas must contain nonzero integers`);
            }
            validateChanges(chips, timestamps.length, `${field}.chips`);
            if (chips.length > 3 || chips.some(chip => chip.course !== code)) {
                throw new Error(`${field}.chips must contain at most three events for ${code}`);
            }
            requireNonNegativeInteger(level, `${field}.level`);
            if (level % 100 !== 0) throw new Error(`${field}.level must be a multiple of 100`);
            validateSeatsLeftDelta(seatsLeftDelta, field);
            return [code, { sections, spark, capDeltas, chips, level, seatsLeftDelta }];
        }),
    );
    return { ...index, courses };
}

// Wire rows are [timestampIdx, fill] or [timestampIdx, enrollment, capacity, fill?].
function decodeHistoryRows(value, context, section) {
    return requireArray(value, context).map((row, index) => {
        if (!Array.isArray(row) || (section ? row.length !== 3 && row.length !== 4 : row.length !== 2)) {
            throw new Error(`${context}[${index}] has an invalid history row length`);
        }
        const [timestampIdx, enrollment, capacity, fill] = row;
        if (!section) return { timestampIdx, fill: enrollment };
        // Capacity 0 (no seats) implies fill 0.
        return { timestampIdx, enrollment, capacity, fill: row.length === 3 ? seatFill(enrollment, capacity) : fill };
    });
}

// Contexts are only built when a point is invalid: valid points take the
// allocation-free fast path and invalid ones re-run the strict checks below
// to raise the exact message.
function validateV3HistoryPoint(pointValue, timestampCount, arrayContext, index, section) {
    if (
        isRecord(pointValue)
        && isValidTimestampIndex(pointValue.timestampIdx, timestampCount)
        && typeof pointValue.fill === 'number' && Number.isFinite(pointValue.fill)
        && (!section || (
            Number.isInteger(pointValue.enrollment) && pointValue.enrollment >= 0
            && Number.isInteger(pointValue.capacity) && pointValue.capacity >= 0
        ))
    ) return;
    const context = `${arrayContext}[${index}]`;
    const point = requireRecord(pointValue, context);
    validateTimestampIndex(point.timestampIdx, timestampCount, context);
    requireFiniteNumber(point.fill, `${context}.fill`);
    if (section) {
        requireNonNegativeInteger(point.enrollment, `${context}.enrollment`);
        requireNonNegativeInteger(point.capacity, `${context}.capacity`);
    }
}

function validateV3DepartmentCourse(
    code,
    courseValue,
    department,
    timestampCount,
) {
    const context = `department ${department}.courses.${code}`;
    const course = requireRecord(courseValue, context);
    if (course.code !== code) throw new Error(`${context}.code does not match its course key`);
    if (course.department !== department) {
        throw new Error(`${context}.department does not match the department payload`);
    }
    requireText(course.title, `${context}.title`);
    requireFiniteNumber(course.averageFill, `${context}.averageFill`);
    if (typeof course.isFilled !== 'boolean') {
        throw new Error(`${context}.isFilled must be a boolean`);
    }

    const sections = requireRecord(course.sections, `${context}.sections`);
    for (const [sectionCode, sectionValue] of Object.entries(sections)) {
        const sectionContext = `${context}.sections.${sectionCode}`;
        const section = requireRecord(sectionValue, sectionContext);
        requireText(section.type, `${sectionContext}.type`);
        requireText(section.instructor, `${sectionContext}.instructor`);
        requireNonNegativeInteger(section.currentEnrollment, `${sectionContext}.currentEnrollment`);
        requireNonNegativeInteger(section.currentCapacity, `${sectionContext}.currentCapacity`);
        requireFiniteNumber(section.currentFill, `${sectionContext}.currentFill`);
    }

    const averageHistory = requireArray(course.averageHistory, `${context}.averageHistory`);
    const averageContext = `${context}.averageHistory`;
    for (let index = 0; index < averageHistory.length; index++) {
        validateV3HistoryPoint(averageHistory[index], timestampCount, averageContext, index, false);
    }
    const sectionHistory = requireRecord(course.sectionHistory, `${context}.sectionHistory`);
    for (const [sectionCode, pointsValue] of Object.entries(sectionHistory)) {
        const points = requireArray(
            pointsValue,
            `${context}.sectionHistory.${sectionCode}`,
        );
        const pointsContext = `${context}.sectionHistory.${sectionCode}`;
        for (let index = 0; index < points.length; index++) {
            validateV3HistoryPoint(points[index], timestampCount, pointsContext, index, true);
        }
    }
    const events = requireArray(course.events, `${context}.events`);
    for (let index = 0; index < events.length; index++) {
        const eventValue = events[index];
        if (
            isRecord(eventValue)
            && (!Object.hasOwn(eventValue, 'timestampIdx')
                || isValidTimestampIndex(eventValue.timestampIdx, timestampCount))
        ) continue;
        const eventContext = `${context}.events[${index}]`;
        const event = requireRecord(eventValue, eventContext);
        if (Object.hasOwn(event, 'timestampIdx')) {
            validateTimestampIndex(event.timestampIdx, timestampCount, eventContext);
        }
    }
}

function validatePreviousSeen(value, timestamps, field) {
    const checks = requireArray(value, field);
    if (checks.length !== timestamps.length || checks.some(time => (
        time !== null && (typeof time !== 'string' || !Number.isFinite(Date.parse(time)))
    ))) throw new Error(`${field} must align with its timestamps`);
}

function validateV3Department(payload, semester, department) {
    requireSupportedVersion(
        payload.schemaVersion,
        DEPARTMENT_SCHEMA_VERSION,
        'department',
    );
    if (payload.kind !== 'department-detail') {
        throw new Error('department.kind is unsupported');
    }
    if (payload.semester !== semester) {
        throw new Error('department semester does not match the manifest');
    }
    if (payload.department !== department) {
        throw new Error('department name does not match the requested department');
    }
    const timestamps = requireArray(payload.timestamps, 'department.timestamps');
    for (const [index, timestamp] of timestamps.entries()) {
        requireText(timestamp, `department.timestamps[${index}]`);
    }
    const extra = requireArray(payload.extraChangeTimestamps, 'department.extraChangeTimestamps');
    const existing = new Set(timestamps);
    for (const [index, timestamp] of extra.entries()) {
        requireText(timestamp, `department.extraChangeTimestamps[${index}]`);
        if (existing.has(timestamp) || (index && timestamp <= extra[index - 1])) {
            throw new Error('department.extraChangeTimestamps must be sorted and distinct');
        }
    }
    validatePreviousSeen(payload.previousSeenAt, timestamps, 'department.previousSeenAt');
    validatePreviousSeen(payload.extraChangePreviousSeenAt, extra, 'department.extraChangePreviousSeenAt');
    const changeTimestamps = timestamps.concat(extra);
    const changePreviousSeenAt = payload.previousSeenAt.concat(payload.extraChangePreviousSeenAt);
    validateChanges(payload.changes, changeTimestamps.length, 'department.changes');
    const courses = Object.entries(requireRecord(payload.courses, 'department.courses'));
    return {
        ...payload,
        changeTimestamps,
        changePreviousSeenAt,
        courses: Object.fromEntries(courses.map(([code, value]) => {
            const context = `department ${department}.courses.${code}`;
            const course = requireRecord(value, context);
            const sectionContext = `${context}.sectionHistory`;
            const expanded = {
                ...course,
                averageHistory: decodeHistoryRows(course.averageHistory, `${context}.averageHistory`, false),
                sectionHistory: Object.fromEntries(Object.entries(requireRecord(course.sectionHistory, sectionContext))
                    .map(([section, rows]) => [section, decodeHistoryRows(rows, `${sectionContext}.${section}`, true)])),
            };
            validateV3DepartmentCourse(code, expanded, department, timestamps.length);
            return [code, expanded];
        })),
    };
}

// Right after a publish, some servers still answer 404 for new files. Wait about a minute in all.
const RETRY_DELAYS = [500, 1000, 2000, 4000, 8000, 15000, 30000];

/** Retries a 404 past the browser cache, which may have kept that answer. */
async function fetchFile(url, { fetchImpl, signal, cache, retryDelays = RETRY_DELAYS }) {
    for (let attempt = 0; ; attempt += 1) {
        const requestOptions = { signal };
        if (attempt) requestOptions.cache = 'reload';
        else if (cache) requestOptions.cache = cache;
        const response = await fetchImpl(url, requestOptions);
        if (response.ok) return response;
        if (response.status !== 404 || attempt >= retryDelays.length) {
            throw new Error(`Failed to load ${url}: HTTP ${response.status}`);
        }
        await new Promise(resolve => { setTimeout(resolve, retryDelays[attempt]); });
    }
}

async function fetchJson(url, options) {
    return (await fetchFile(url, options)).json();
}

/** The pointer exists before and after a publish, so a 404 means the term is not published. */
async function fetchPointer(url, options) {
    return validatePointer(await fetchJson(url, { ...options, cache: 'no-cache', retryDelays: [] }));
}

async function fetchBytes(url, options) {
    return new Uint8Array(await (await fetchFile(url, options)).arrayBuffer());
}

async function sha256Hex(bytes, cryptoImpl = globalThis.crypto) {
    if (!cryptoImpl?.subtle?.digest) {
        throw new Error('Web Crypto SHA-256 is unavailable');
    }
    const digest = await cryptoImpl.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => (
        byte.toString(16).padStart(2, '0')
    )).join('');
}

async function fetchVerifiedJson(url, reference, options) {
    const bytes = await fetchBytes(url, options);
    if (reference.bytes !== undefined && bytes.byteLength !== reference.bytes) {
        throw new IntegrityError(
            `Byte length mismatch for ${url}: expected ${reference.bytes}, got ${bytes.byteLength}`,
        );
    }
    const actualHash = await sha256Hex(bytes, options.cryptoImpl);
    if (actualHash !== reference.sha256.toLowerCase()) {
        throw new IntegrityError(`SHA-256 mismatch for ${url}`);
    }
    let text;
    try {
        text = new TextDecoder().decode(bytes);
        return JSON.parse(text);
    } catch (error) {
        throw new Error(`Invalid JSON in ${url}: ${error.message}`, { cause: error });
    }
}

function adaptDepartmentCourses(value) {
    return {
        ...value,
        courses: Object.fromEntries(
            Object.entries(value.courses).map(([code, course]) => {
                const sections = Object.fromEntries(
                    Object.entries(course.sections).map(([sectionCode, section]) => [
                        sectionCode,
                        {
                            t: section.type,
                            in: section.instructor,
                            ce: section.currentEnrollment,
                            cc: section.currentCapacity,
                            h: (course.sectionHistory[sectionCode] || []).map(point => ({
                                i: point.timestampIdx, f: point.fill, e: point.enrollment, c: point.capacity,
                            })),
                        },
                    ]),
                );
                const events = course.events.map(event => ({
                    ...event,
                    et: event.eventType,
                    sc: event.sectionCode,
                    ov: event.oldValue,
                    nv: event.newValue,
                }));
                return [
                    code,
                    {
                        s: sections,
                        ev: events,
                    },
                ];
            }),
        ),
    };
}

/**
 * The pointer inlines the current manifest to save a round trip. An inlined
 * manifest that fails validation is ignored so the fetched file decides.
 */
function inlineCurrentManifest(pointer) {
    if (!pointer.currentManifest) return null;
    try {
        const manifest = validateManifest(pointer.currentManifest);
        // Trust the copy only when it describes the build `current` names.
        const currentFile = pointer.current.split('/').at(-1);
        return currentFile === `${manifest.buildId}.json` ? manifest : null;
    } catch {
        return null;
    }
}

async function loadManifestVersion(reference, pointerUrl, options, inlined = null) {
    const manifestUrl = new URL(reference, pointerUrl).href;
    const manifest = inlined ?? validateManifest(await fetchJson(manifestUrl, options));
    const summaryUrl = new URL(manifest.summary.url, manifestUrl).href;
    const rawPayload = await fetchVerifiedJson(
        summaryUrl,
        manifest.summary,
        options,
    );
    const summary = validateV3Summary(requireRecord(rawPayload, 'summary'), manifest.semester);
    return { manifest, manifestUrl, summary };
}

/**
 * @param {string} pointerUrl
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, cryptoImpl?: Crypto }} [options]
 */
export async function loadSemesterManifest(
    pointerUrl,
    { fetchImpl = fetch, signal, cryptoImpl = globalThis.crypto } = {},
) {
    const baseUrl = globalThis.location?.href || 'http://localhost/';
    const absolutePointerUrl = new URL(pointerUrl, baseUrl).href;
    const options = { fetchImpl, signal, cryptoImpl };
    const pointer = await fetchPointer(absolutePointerUrl, options);

    try {
        return {
            ...(await loadManifestVersion(
                pointer.current,
                absolutePointerUrl,
                // The previous build is complete, so show it instead of waiting long for this one.
                pointer.previous ? { ...options, retryDelays: [500] } : options,
                inlineCurrentManifest(pointer),
            )),
            stale: false,
        };
    } catch (currentError) {
        if (!pointer.previous) throw currentError;
        return {
            ...(await loadManifestVersion(pointer.previous, absolutePointerUrl, options)),
            stale: true,
        };
    }
}

/**
 * @param {any} manifest Validated by loadSemesterManifest.
 * @param {string} manifestUrl
 * @param {{ milestones: any[], asOf: string | null }} summary Validated by loadSemesterManifest.
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, cryptoImpl?: Crypto }} [options]
 */
export async function loadCourseIndex(
    manifest,
    manifestUrl,
    summary,
    { fetchImpl = fetch, signal, cryptoImpl = globalThis.crypto } = {},
) {
    const reference = manifest.courseIndex;
    const url = new URL(reference.url, manifestUrl).href;
    const payload = await fetchVerifiedJson(url, reference, { fetchImpl, signal, cryptoImpl });
    return decodeCourseIndex(payload, manifest, openedMilestoneCount(summary));
}

/**
 * @param {any} manifest Validated by loadSemesterManifest.
 * @param {string} manifestUrl
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, cryptoImpl?: Crypto }} [options]
 */
export async function loadForecast(
    manifest,
    manifestUrl,
    { fetchImpl = fetch, signal, cryptoImpl = globalThis.crypto } = {},
) {
    const reference = manifest.forecast;
    if (!reference) return null;
    const load = blob => fetchVerifiedJson(
        new URL(blob.url, manifestUrl).href, blob, { fetchImpl, signal, cryptoImpl },
    );
    const liveLoad = manifest.forecastLive
        ? load(manifest.forecastLive)
            .then(live => validateLiveForecast(live, manifest.semester))
            .catch(error => {
                if (signal?.aborted) throw error;
                return null; // a broken live update falls back to the frozen forecast
            })
        : null;
    const [payload, live] = await Promise.all([load(reference), liveLoad]);
    return applyLiveForecast(validateForecast(payload, manifest.semester), live);

}

/**
 * Load the compact publication and expand its shared rule indices.
 * @param {any} manifest
 * @param {string} manifestUrl
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, cryptoImpl?: Crypto }} [options]
 */
export async function loadPriorities(manifest, manifestUrl, { fetchImpl = fetch, signal, cryptoImpl = globalThis.crypto } = {}) {
    const reference = manifest.priorities;
    if (!reference) return null;
    const url = new URL(reference.url, manifestUrl).href;
    const payload = requireRecord(await fetchVerifiedJson(url, reference, { fetchImpl, signal, cryptoImpl }), 'priorities');
    requireSupportedVersion(payload.schemaVersion, PRIORITIES_SCHEMA_VERSION, 'priorities');
    if (payload.semester !== manifest.semester || (payload.fetchedAt !== null && !Number.isFinite(toInstant(payload.fetchedAt)))) {
        throw new Error('Priorities must name the semester and when they were fetched');
    }
    const programs = requireRecord(payload.programs, 'priorities.programs');
    for (const names of Object.values(programs)) {
        if (!Array.isArray(names) || names.some(name => typeof name !== 'string')) {
            throw new Error('Priorities programs must list major names by school');
        }
    }
    const rules = requireArray(payload.rules, 'priorities.rules');
    const courses = Object.fromEntries(Object.entries(requireRecord(payload.courses, 'priorities.courses')).map(
        ([code, value]) => {
            const entry = requireRecord(value, `priorities.courses.${code}`);
            const tiers = requireArray(entry.tiers, 'priority tiers');
            const rawTiers = requireArray(entry.rawTiers, 'priority tier text');
            if (tiers.length !== 4 || rawTiers.length !== 4 || rawTiers.some(item => typeof item !== 'string')
                || typeof entry.permission !== 'boolean') throw new Error(`Invalid priority tiers for ${code}`);
            return [code, { ...entry, tiers: tiers.map(tier => requireArray(tier, 'priority tier').map(index => {
                if (!isValidTimestampIndex(index, rules.length)) throw new Error(`Invalid priority rule for ${code}`);
                return rules[index];
            })) }];
        },
    ));
    return { ...payload, courses, programs };
}

/**
 * Find a published priorities reference without loading the semester summary.
 * @param {string} pointerUrl
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, cryptoImpl?: Crypto }} [options]
 */
export async function loadPrioritiesForTerm(pointerUrl, { fetchImpl = fetch, signal, cryptoImpl = globalThis.crypto } = {}) {
    const options = { fetchImpl, signal, cryptoImpl };
    const url = new URL(pointerUrl, globalThis.location.href).href;
    const pointer = await fetchPointer(url, options);
    const manifestUrl = new URL(pointer.current, url).href;
    const manifest = inlineCurrentManifest(pointer) ?? validateManifest(await fetchJson(manifestUrl, options));
    return loadPriorities(manifest, manifestUrl, options);
}

/**
 * @param {any} manifest
 * @param {string} manifestUrl
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, cryptoImpl?: Crypto }} [options]
 * @returns {Promise<import('./model/handbookTags.mjs').HandbookTags | null>}
 */
export async function loadHandbookTags(manifest, manifestUrl, { fetchImpl = fetch, signal, cryptoImpl = globalThis.crypto } = {}) {
    const reference = manifest.tags;
    if (!reference) return null;
    const url = new URL(reference.url, manifestUrl).href;
    const payload = requireRecord(await fetchVerifiedJson(url, reference, { fetchImpl, signal, cryptoImpl }), 'tags');
    requireSupportedVersion(payload.schemaVersion, TAGS_SCHEMA_VERSION, 'tags');
    if (payload.semester !== manifest.semester) throw new Error('Tags must match the semester');
    const programs = requireRecord(payload.programs, 'tags.programs');
    const profileMap = requireRecord(payload.profileMap, 'tags.profileMap');
    for (const [year, value] of Object.entries(programs)) {
        const programsForYear = requireRecord(value, 'handbook programs');
        const schools = requireRecord(profileMap[year], 'handbook schools');
        if (!/^\d{4}$/.test(year)) throw new Error('Invalid handbook year');
        for (const majors of Object.values(schools)) {
            if (Object.values(requireRecord(majors, 'handbook majors')).some(program =>
                typeof program !== 'string' || !Object.hasOwn(programsForYear, program))) {
                throw new Error('Invalid handbook program mapping');
            }
        }
        for (const value of Object.values(programsForYear)) {
            validateHandbookProgram(value);
        }
    }
    return { profileMap, programs };
}

function validateHandbookProgram(value) {
    const entry = requireRecord(value, 'handbook program');
    const tags = requireArray(entry.tags, 'handbook tags');
    const ids = new Set();
    for (const value of tags) {
        const tag = requireRecord(value, 'handbook tag');
        if (typeof tag.id !== 'string' || !tag.id || ids.has(tag.id)
            || typeof tag.label !== 'string' || !tag.label || !Object.hasOwn(handbookGroups, tag.group)) {
            throw new Error('Invalid handbook tag');
        }
        ids.add(tag.id);
    }
    for (const indices of Object.values(requireRecord(entry.courses, 'tagged courses'))) {
        if (!Array.isArray(indices) || indices.some(index => !isValidTimestampIndex(index, tags.length))) {
            throw new Error('Invalid handbook tag index');
        }
    }
}

/**
 * Load one department payload, sharing in-flight and completed requests through
 * `cache`. `manifest` must come from `loadSemesterManifest`, which has already
 * validated it. A failed or aborted request is evicted so a later call refetches,
 * and a caller whose own signal is still live retries once when it joined a
 * request that another caller's signal aborted.
 *
 * @param {string} department
 * @param {any} manifest
 * @param {string} manifestUrl
 * @param {Map<string, any>} cache
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, cryptoImpl?: Crypto }} [options]
 */
export async function loadDepartmentPayload(
    department,
    manifest,
    manifestUrl,
    cache,
    { fetchImpl = fetch, signal, cryptoImpl = globalThis.crypto } = {},
) {
    for (let attempt = 0; ; attempt++) {
        let request = cache.get(department);
        if (!request) {
            request = Promise.resolve().then(async () => {
                const reference = manifest.departments?.[department];
                if (!reference) {
                    throw new Error(`No static payload for department ${department}`);
                }
                const url = new URL(reference.url, manifestUrl).href;
                const rawPayload = await fetchVerifiedJson(url, reference, {
                    fetchImpl,
                    signal,
                    cryptoImpl,
                });
                return adaptDepartmentCourses(validateV3Department(rawPayload, manifest.semester, department));
            });
            const started = request;
            cache.set(department, started);
            started.catch(() => {
                if (cache.get(department) === started) cache.delete(department);
            });
        }
        try {
            return await request;
        } catch (error) {
            const abortedByOtherCaller = error?.name === 'AbortError' && !signal?.aborted;
            if (!abortedByOtherCaller || attempt > 0) throw error;
        }
    }
}
