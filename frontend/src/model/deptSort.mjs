const byCode = new Intl.Collator('en', { numeric: true });

/**
 * @typedef {{ enrolled: number, capacity: number, atSlotStart: number | null }} DepartmentSeats
 * @typedef {'az' | 'fill' | 'since'} DepartmentSort
 */

/** @param {DepartmentSeats} department */
export function departmentFill({ enrolled, capacity }) {
    return capacity > 0 ? enrolled / capacity : 0;
}

/** @param {DepartmentSeats} department */
export function departmentGain({ enrolled, atSlotStart }) {
    return atSlotStart === null ? null : enrolled - atSlotStart;
}

/**
 * @param {Record<string, DepartmentSeats>} departments
 * @param {DepartmentSort} sort
 */
export function sortDepartments(departments, sort) {
    const codes = Object.keys(departments);
    return codes.sort((a, b) => {
        const alphabetical = byCode.compare(a, b);
        if (sort === 'fill') {
            return departmentFill(departments[b]) - departmentFill(departments[a]) || alphabetical;
        }
        if (sort === 'since') {
            const gainA = departmentGain(departments[a]) ?? -Infinity;
            const gainB = departmentGain(departments[b]) ?? -Infinity;
            return gainB - gainA || alphabetical;
        }
        return alphabetical;
    });
}
