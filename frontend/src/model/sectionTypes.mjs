function cleanType(value) {
    return String(value || 'Other').trim().replace(/\s+/g, ' ');
}

const sectionNumberOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function sectionTypeRank(type) {
    switch (cleanType(type).toUpperCase()) {
        case 'L':
        case 'LECTURE':
            return 0;
        case 'S':
        case 'R':
        case 'SEMINAR':
        case 'RECITATION':
            return 1;
        case 'B':
        case 'LB':
        case 'PLB':
        case 'CHLB':
        case 'CLB':
        case 'LAB':
            return 2;
        default:
            return 3;
    }
}

/** Sort registrar section numbers, using the reported type when available. */
export function compareSections(a, b, aType = a.replace(/^\d+/, ''), bType = b.replace(/^\d+/, '')) {
    return sectionTypeRank(aType) - sectionTypeRank(bType) || sectionNumberOrder.compare(a, b);
}

// Match availability.normalize_section_type for registrar codes and canonical names.
export function sectionTypeName(summary, value) {
    const type = cleanType(value);
    return (Object.hasOwn(summary.sectionTypeNames, type) ? summary.sectionTypeNames[type] : type) || 'Other';
}

export function sectionGroupName(type) {
    return {
        Lecture: 'Lectures', Recitation: 'Recitations', Seminar: 'Seminars', Lab: 'Labs', Laboratory: 'Labs',
        PLB: 'Labs', INT: 'Internships', Internship: 'Internships', Tutorial: 'Tutorials',
    }[type] ?? type;
}

export function shortSectionType(summary, value) {
    const name = sectionTypeName(summary, value);
    return Object.values(summary.sectionTypeNames).includes(name) ? name.slice(0, 3) : name;
}

// The summary already picked the limiting type using Python's availability rules.
export function limitingTypeLabel(summary, { limitingType }) {
    if (!limitingType) return '';
    const name = sectionTypeName(summary, limitingType);
    return name === sectionTypeName(summary, 'L') ? '' : shortSectionType(summary, limitingType);
}
