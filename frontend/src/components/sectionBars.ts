import { formatNumber } from '../model/format.mjs';
import { compareSections } from '../model/sectionTypes.mjs';

type Section = { code: string; type: string; enrolled: number; capacity: number };

export function renderSectionBars(sections: readonly Section[]) {
    const bars = document.createElement('span');
    bars.className = 'section-bars';
    bars.setAttribute('role', 'img');
    const ordered = sections.toSorted((a, b) => compareSections(a.code, b.code, a.type, b.type));
    const descriptions = [];
    const grouped = new Map<string, Section[]>();
    for (const section of ordered) {
        const group = grouped.get(section.type);
        if (group) group.push(section);
        else grouped.set(section.type, [section]);
    }
    for (const group of grouped.values()) {
        const cluster = document.createElement('span');
        cluster.className = 'bar-group';
        for (const section of group) {
            const left = Math.max(0, section.capacity - section.enrolled);
            const mark = document.createElement('i');
            mark.title = section.capacity === 0 ? `${section.code}: no seats`
                : `${section.code}: ${formatNumber(left)} ${left === 1 ? 'seat' : 'seats'} left`;
            descriptions.push(mark.title);
            const fill = document.createElement('b');
            const share = section.capacity > 0 ? Math.max(0, Math.min(1, section.enrolled / section.capacity)) : 0;
            mark.style.setProperty('--height', `${100 * share}%`);
            mark.append(fill);
            cluster.append(mark);
        }
        bars.append(cluster);
    }
    bars.setAttribute('aria-label', descriptions.join('; ') || 'No sections');
    return bars;
}
