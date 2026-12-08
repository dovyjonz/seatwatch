const shortLabels = new Map([
    ['L', 'Lec'],
    ['S', 'Sem'],
    ['B', 'Lab'],
    ['LB', 'Lab'],
    ['R', 'Rec'],
    ['T', 'Tut'],
    ['INT', 'Int'],
    ['P', 'Prac'],
    ['IS', 'Ind'],
    ['CLINPRACT', 'Clin'],
    ['WSH', 'Wsh'],
    ['CP', 'CP'],
]);

function cleanType(value) {
    return String(value || 'Other').trim().replace(/\s+/g, ' ');
}

// Match availability.normalize_section_type for registrar codes and canonical names.
export function sectionTypeName(summary, value) {
    const type = cleanType(value);
    return (Object.hasOwn(summary.sectionTypeNames, type) ? summary.sectionTypeNames[type] : type) || 'Other';
}

export function shortSectionType(summary, value) {
    const type = cleanType(value) || 'Other';
    const direct = shortLabels.get(type.toUpperCase());
    if (direct) return direct;

    // The course index can carry codes or names. Limiting types are canonical names.
    for (const [code, name] of Object.entries(summary.sectionTypeNames)) {
        if (name !== type) continue;
        const label = shortLabels.get(code.toUpperCase());
        if (label) return label;
    }
    return type;
}

// The summary already picked the limiting type using Python's availability rules.
export function limitingTypeLabel(summary, { limitingType }) {
    if (!limitingType) return '';
    const name = sectionTypeName(summary, limitingType);
    return name === sectionTypeName(summary, 'L') ? '' : name;
}
