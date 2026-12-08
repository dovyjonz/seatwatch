import { departmentFill, departmentGain, sortDepartments } from '../model/deptSort.mjs';
import { formatDelta, formatNumber, formatTime } from '../model/format.mjs';
import { renderSeatBar } from './seatStrip';
import { renderSparkline } from './sparkline';

type Department = Parameters<typeof departmentFill>[0] & {
    sections: number;
    fullSections: number;
    spark: number[];
};
type Sort = Parameters<typeof sortDepartments>[1];

type SlotHairlines = Pick<Parameters<typeof renderSparkline>[1], 'dayWindow' | 'slotStarts'>;

function renderTile(
    code: string, department: Department, coursesRoute: string, showGain: boolean, hairlines?: SlotHairlines,
) {
    const link = document.createElement('a');
    link.href = `${coursesRoute}?${new URLSearchParams({ d: code })}`;
    link.className = 'overview-dept-link';
    const tile = document.createElement('article');
    tile.className = 'overview-dept-tile';

    const header = document.createElement('header');
    const title = document.createElement('h3');
    title.id = `overview-dept-name-${encodeURIComponent(code)}`;
    title.textContent = code;
    link.setAttribute('aria-labelledby', title.id);
    const percent = document.createElement('span');
    percent.textContent = `${formatNumber(Math.round(departmentFill(department) * 100))}%`;
    header.append(title, percent);

    const visual = document.createElement('div');
    renderSparkline(visual, { values: department.spark, variant: 'tile', ...hairlines });
    const bar = renderSeatBar(department.enrolled, department.capacity, 'phone');
    bar.setAttribute('aria-hidden', 'true');
    visual.append(bar);

    const stats = document.createElement('p');
    const full = document.createElement('span');
    full.className = department.fullSections ? 'fl' : 'mute';
    full.textContent = `${formatNumber(department.fullSections)}/${formatNumber(department.sections)} full`;
    stats.append(full);
    const gain = showGain ? departmentGain(department) : null;
    if (gain) {
        const change = document.createElement('span');
        change.className = gain > 0 ? 'overview-dept-gain up' : 'overview-dept-gain fl';
        change.textContent = formatDelta(gain);
        stats.append(change);
    }
    tile.append(header, visual, stats);
    link.append(tile);
    return link;
}

function renderSort(since: string | undefined, applySort: (sort: Sort, label: string) => void) {
    const toolbar = document.createElement('div');
    toolbar.className = 'overview-dept-sort';
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Sort departments');
    toolbar.setAttribute('aria-controls', 'overview-dept-grid');
    toolbar.setAttribute('focusgroup', 'toolbar wrap');
    const group = document.createElement('div');
    group.className = 'seg';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Sort order');
    toolbar.append(group);

    const options: [Sort, string][] = [
        ['az', 'A–Z'], ['fill', 'Fill'], ['trend', 'Trend'], ['full', 'Sections full'],
    ];
    if (since) options.push(['since', since]);
    const buttons = options.map(([sort, label], index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn';
        button.textContent = label;
        button.setAttribute('aria-pressed', String(index === 0));
        button.addEventListener('click', () => {
            if (button.getAttribute('aria-pressed') === 'true') return;
            for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
            applySort(sort, label);
        });
        group.append(button);
        return button;
    });

    if (!('focusGroup' in HTMLElement.prototype)) {
        buttons.forEach((button, index) => { button.tabIndex = index === 0 ? 0 : -1; });
        toolbar.addEventListener('focusin', event => {
            for (const button of buttons) button.tabIndex = button === event.target ? 0 : -1;
        });
        toolbar.addEventListener('keydown', event => {
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            if (index < 0) return;
            let target: number;
            if (event.key === 'Home') target = 0;
            else if (event.key === 'End') target = buttons.length - 1;
            else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                const forward = (event.key === 'ArrowRight') !== (getComputedStyle(toolbar).direction === 'rtl');
                target = (index + (forward ? 1 : -1) + buttons.length) % buttons.length;
            } else return;
            event.preventDefault();
            buttons[target].focus();
        });
    }
    return toolbar;
}

export function renderDeptTiles(
    departments: Record<string, Department>,
    coursesRoute: string,
    live: boolean,
    hairlines?: SlotHairlines,
) {
    const section = document.createElement('section');
    section.setAttribute('aria-labelledby', 'overview-dept-heading');
    const dayStart = hairlines?.dayWindow?.start;
    const showGain = live && Number.isFinite(dayStart) && formatTime(dayStart) === '08:00';
    const since = 'Since 08:00';
    section.innerHTML = '<div class="h2"><h2 id="overview-dept-heading">Departments, % of seats taken</h2>'
        + '<span class="lab"></span></div>';
    section.querySelector('.lab').textContent = live ? `today ${since.toLowerCase()}` : 'at close';

    const grid = document.createElement('ul');
    grid.id = 'overview-dept-grid';
    grid.className = 'overview-dept-grid';
    grid.setAttribute('role', 'list');
    const tiles = new Map(Object.entries(departments).map(([code, department]) => {
        const item = document.createElement('li');
        item.append(renderTile(code, department, coursesRoute, showGain, hairlines));
        return [code, item] as const;
    }));
    grid.append(...sortDepartments(departments, 'az').map(code => tiles.get(code)));
    section.append(grid);

    if (tiles.size > 1) {
        section.querySelector('.h2').append(renderSort(showGain ? since : undefined, (sort, label) => {
            grid.append(...sortDepartments(departments, sort).map(code => tiles.get(code)));
            const status = document.getElementById('status');
            if (status) status.textContent = `Departments sorted by ${label}.`;
        }));
    }
    return section;
}
