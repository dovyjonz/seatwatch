// Match availability.normalize_section_type for registrar codes and canonical names.
export function sectionTypeName(summary, value) {
    const type = String(value || 'Other').trim().replace(/\s+/g, ' ');
    return (Object.hasOwn(summary.sectionTypeNames, type) ? summary.sectionTypeNames[type] : type) || 'Other';
}

// The summary already picked the limiting type using Python's availability rules.
export function limitingTypeLabel(summary, { limitingType }) {
    if (!limitingType) return '';
    const name = sectionTypeName(summary, limitingType);
    return name === sectionTypeName(summary, 'L') ? '' : name;
}
