function cleanType(value) {
    return String(value || 'Other').trim().replace(/\s+/g, ' ');
}

// Match availability.normalize_section_type for registrar codes and canonical names.
export function sectionTypeName(summary, value) {
    const type = cleanType(value);
    return (Object.hasOwn(summary.sectionTypeNames, type) ? summary.sectionTypeNames[type] : type) || 'Other';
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
