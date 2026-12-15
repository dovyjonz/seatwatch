export function renderCourseTableRow(
    course: { code: string; title: string; href: string },
    cells: readonly { content: string | Node; numeric?: boolean; className?: string }[],
) {
    const row = document.createElement('tr');
    const header = document.createElement('th');
    header.scope = 'row';
    header.className = 'course-col';
    const link = document.createElement('a');
    link.href = course.href;
    link.className = 'course-link hit';
    const code = document.createElement('span');
    code.className = 'course-code';
    code.textContent = course.code;
    const title = document.createElement('span');
    title.className = 'course-name';
    title.textContent = course.title;
    link.append(code, title);
    header.append(link);
    row.append(header);
    for (const { content, numeric, className } of cells) {
        const cell = row.insertCell();
        if (className) cell.className = className;
        if (numeric) cell.classList.add('num');
        cell.append(content);
    }
    return row;
}
