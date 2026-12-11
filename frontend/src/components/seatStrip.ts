import '../ui/components.css';
import { formatNumber } from '../model/format.mjs';
import { compareSections, sectionTypeName, shortSectionType } from '../model/sectionTypes.mjs';

type Section = {
    code: string;
    type: string;
    enrolled: number;
    capacity: number;
};

function fillSeats(element: HTMLElement, enrolled: number, capacity: number) {
    const full = enrolled >= capacity;
    const percentage = full ? 100 : Math.round(100 * Math.max(0, enrolled) / capacity);
    element.classList.toggle('full', full);
    element.style.setProperty('--taken', `${percentage}%`);
}

function seatsText(enrolled: number, capacity: number) {
    return `${formatNumber(enrolled)} of ${formatNumber(capacity)} seats taken`;
}

export function renderSeatStrip(
    sections: readonly Section[],
    summary: { sectionTypeNames: Record<string, string> },
    variant: 'table' | 'side' | 'kpi' = 'table',
) {
    const groups = document.createElement('span');
    groups.className = `grps grps--${variant}`;
    const byType = new Map<string, Section[]>();
    for (const section of sections.toSorted((a, b) => compareSections(a.code, b.code, a.type, b.type))) {
        const type = sectionTypeName(summary, section.type);
        const group = byType.get(type);
        if (group) group.push(section);
        else byType.set(type, [section]);
    }

    for (const rows of byType.values()) {
        const group = document.createElement('span');
        group.className = 'grp';
        const label = document.createElement('span');
        label.className = 'tl';
        label.textContent = shortSectionType(summary, rows[0].type);
        const strip = document.createElement('span');
        strip.className = 'strip';
        strip.setAttribute('role', 'img');
        strip.setAttribute('aria-label', rows.map(section =>
            `${section.code}: ${seatsText(section.enrolled, section.capacity)}`).join('; '));

        for (const section of rows) {
            const cell = document.createElement('i');
            cell.title = `${section.code}: ${seatsText(section.enrolled, section.capacity)}`;
            fillSeats(cell, section.enrolled, section.capacity);
            strip.append(cell);
        }
        group.append(label, strip);
        groups.append(group);
    }
    return groups;
}

export function renderSeatBar(enrolled: number, capacity: number, variant: 'table' | 'nav' = 'table') {
    const bar = document.createElement('span');
    bar.className = `bar bar--${variant}`;
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', seatsText(enrolled, capacity));
    fillSeats(bar, enrolled, capacity);
    return bar;
}
