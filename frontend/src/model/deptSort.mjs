const byCode = new Intl.Collator('en', { numeric: true });

/**
 * @typedef {{ enrolled: number, capacity: number, atDayStart: number | null }} DepartmentSeats
 * @typedef {'az' | 'fill' | 'trend' | 'full' | 'since'} DepartmentSort
 */

/** @param {DepartmentSeats} department */
export function departmentFill({ enrolled, capacity }) {
    return capacity > 0 ? enrolled / capacity : 0;
}

/** @param {DepartmentSeats} department */
export function departmentGain({ enrolled, atDayStart }) {
    return atDayStart === null ? null : enrolled - atDayStart;
}

/**
 * @param {Record<string, DepartmentSeats & { spark: number[], fullSections: number }>} departments
 * @param {DepartmentSort} sort
 */
export function sortDepartments(departments, sort) {
    function value(department) {
        if (sort === 'fill') return departmentFill(department);
        if (sort === 'trend') return department.spark.at(-1) ?? -Infinity;
        if (sort === 'full') return department.fullSections;
        if (sort === 'since') return departmentGain(department) ?? -Infinity;
        return 0;
    }
    return Object.keys(departments).sort((a, b) =>
        value(departments[b]) - value(departments[a]) || byCode.compare(a, b));
}
