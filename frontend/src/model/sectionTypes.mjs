function cleanType(value) {
    return String(value || 'Other').trim().replace(/\s+/g, ' ');
}

// Match Python's availability names without merging distinct required lab types.
const types = [
    ['L', 'Lecture', 'Lectures', 0],
    ['S', 'Seminar', 'Seminars', 1],
    ['R', 'Recitation', 'Recitations', 1],
    ['B LB PLB', 'Lab', 'Labs', 2],
    ['CHLB', 'Chemistry lab', 'Chemistry labs', 2],
    ['CLB', 'Computer lab', 'Computer labs', 2],
    ['D', 'Discussion', 'Discussions', 3],
    ['INT', 'Internship', 'Internships', 3],
    ['P', 'Project', 'Projects', 3],
    ['IS', 'Independent study', 'Independent studies', 3],
    ['T', 'Tutorial', 'Tutorials', 3],
    ['WSH', 'Workshop', 'Workshops', 3],
    ['CLINPRACT', 'Clinical practice', 'Clinical practice', 3],
    ['ACTLEARN', 'Active learning', 'Active learning', 3],
];
const byType = new Map(types.flatMap(([codes, name, plural, rank]) =>
    [...codes.split(' '), name.toUpperCase()].map(code => [code, { name, plural, rank }])));
const sectionNumberOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const lookup = type => byType.get(cleanType(type).toUpperCase());

/** Sort registrar section numbers, using the reported type when available. */
export function compareSections(a, b, aType = a.replace(/^\d+/, ''), bType = b.replace(/^\d+/, '')) {
    return (lookup(aType)?.rank ?? 3) - (lookup(bType)?.rank ?? 3) || sectionNumberOrder.compare(a, b);
}

export function sectionTypeName(summary, value) {
    const type = cleanType(value);
    return lookup(type)?.name ?? (Object.hasOwn(summary.sectionTypeNames, type) ? summary.sectionTypeNames[type] : type);
}

export function sectionGroupName(type) {
    return lookup(type)?.plural ?? type;
}

/**
 * Name the section type that limits a course, or '' when none does: with one type, or the same
 * number of seats left in every type, no type is the reason. Ties name the first type by name.
 * @param {{ sectionTypeNames: Record<string, string> }} summary
 * @param {Iterable<readonly [string, string, number, number]>} sections code, type, enrolled, capacity
 */
export function limitingTypeLabel(summary, sections) {
    const left = new Map();
    for (const [, type, enrolled, capacity] of sections) {
        if (capacity === 0) continue; // Sections without seats don't limit the course.
        const name = sectionTypeName(summary, type);
        left.set(name, (left.get(name) ?? 0) + Math.max(capacity - enrolled, 0));
    }
    const least = Math.min(...left.values());
    const limiting = [...left].filter(([, value]) => value === least).map(([name]) => name).sort();
    return left.size > 1 && limiting.length < left.size ? limiting[0] : '';
}
