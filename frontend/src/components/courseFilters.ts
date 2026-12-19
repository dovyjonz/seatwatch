import { compareDepartments } from './courseList';
import { selectControl, textButton } from './controls';
import { element, disclosure, tab } from './sectionLayout';
import { formatNumber } from '../model/format.mjs';
import { courseChoices, courseLevelOptions, parseCoursesState, setCourseChoices } from '../model/coursesFilter.mjs';
import { handbookGroups, type HandbookTag } from '../model/handbookTags.mjs';

type BaseState = ReturnType<typeof parseCoursesState>;
export type ChoiceKey = 'level' | 'slot' | 'tag' | 'capacity' | 'verdict';
export type Filters = BaseState & {
    watched: boolean; newProfessor: boolean; capacity: string; verdict: string;
    multiple: Partial<Record<ChoiceKey, string[]>>;
};
const checks = [
    ['seats', 'With seats'], ['noSeats', 'No seats'], ['watched', 'Watched only'], ['newProfessor', 'New professor'],
] as const;
const verdicts = [
    ['', 'Any'], ['likely open', 'Likely open'], ['risky', 'Risky'], ['likely full', 'Likely full'],
    ['permission only', 'Permission only'], ['not open to you', 'Not open to you'],
] as const;
const slots = [['', 'Any'], ['p1', 'P1'], ['p2', 'P2'], ['p3', 'P3']] as const;
const capacities = [['', 'Any'], ['more', 'More seats'], ['fewer', 'Fewer seats']] as const;
export const choiceKeys: ChoiceKey[] = ['level', 'slot', 'tag', 'capacity', 'verdict'];
export function readMultipleFilters(params: URLSearchParams) {
    const values: Record<Exclude<ChoiceKey, 'tag'>, readonly (readonly [string, string])[]> = {
        level: courseLevelOptions, slot: slots, capacity: capacities, verdict: verdicts,
    };
    return Object.fromEntries(choiceKeys.map(key => [
        key, params.getAll(key).slice(1).filter(value => value
            && (key === 'tag' || values[key].some(([valid]) => value === valid))),
    ]));
}
type Totals = { capacity: number; enrolled: number };
type Options = {
    filters: Filters;
    departments: Record<string, Totals>;
    total: Totals;
    courseCounts: Record<string, number>;
    currentTerm: string;
    priorTerm: string | null;
    priorAvailable: boolean;
    registration: boolean;
    forecast: boolean;
    browseHandbook: () => void;
    showMeters: boolean;
    onChange: (change: Partial<Filters>) => void;
    onClear: () => void;
};

export function courseFilters(nav: HTMLElement, root: HTMLElement, options: Options) {
    const { filters, departments, total, courseCounts, onChange, onClear } = options;
    const departmentCodes = Object.keys(departments).sort(compareDepartments);
    const entries = [['', total] as const, ...departmentCodes.map(code => [code, departments[code]] as const)];
    const deptLabel = (code: string) => code || 'All';
    const deptHeading = element('p', '', 'dep-heading meta');
    const capacity = element('span', 'Courses', 'num');
    deptHeading.append(element('span', 'Department'));
    if (options.showMeters) {
        deptHeading.classList.add('has-meter');
        deptHeading.append(element('span'));
    }
    deptHeading.append(capacity);
    const deps = element('ul', '', 'deps');
    const departmentButtons = new Map<string, HTMLButtonElement>();
    for (const [code, totals] of entries) {
        const group = element('li');
        const pick = tab(code || 'All', filters.d === code);
        if (options.showMeters) {
            pick.classList.add('has-meter');
            const track = element('span', '', 'dep-track');
            const bar = element('span', '', 'dep-meter');
            const percent = totals.capacity ? Math.round(100 * totals.enrolled / totals.capacity) : 0;
            track.setAttribute('role', 'img');
            track.setAttribute('aria-label', `${percent}% taken`);
            bar.style.setProperty('--share', `${percent}%`);
            track.append(bar);
            pick.append(track);
        }
        pick.dataset.department = code;
        pick.append(element('span', formatNumber(courseCounts[code] ?? 0), 'num'));
        pick.addEventListener('click', () => onChange({ d: code }));
        departmentButtons.set(code, pick);
        group.append(pick);
        deps.append(group);
    }
    nav.replaceChildren(deptHeading, deps);
    if (options.showMeters) nav.append(element('p', 'Each bar shows the share of seats taken.', 'meta dep-legend'));

    const departmentRow = element('div', '', 'filter-row dep-picker');
    const departmentLabel = element('label', 'Department', 'muted');
    departmentLabel.htmlFor = 'courses-department';
    const department = element('select');
    department.id = departmentLabel.htmlFor;
    department.replaceChildren(...entries.map(([code]) => new Option(deptLabel(code), code)));
    department.addEventListener('change', () => onChange({ d: department.value }));
    departmentRow.append(departmentLabel, selectControl(department));

    const syncControls: (() => void)[] = [];
    function group(title: string, key: string) {
        const row = element('div', '', 'filter-row');
        const label = element('span', title, 'muted');
        label.id = `filter-${key}`;
        row.setAttribute('role', 'group');
        row.setAttribute('aria-labelledby', label.id);
        const choices = element('div', '', 'filter-options');
        row.append(label, choices);
        return { row, choices };
    }
    function choices(
        title: string, key: Exclude<ChoiceKey, 'tag'>,
        values: readonly (readonly [string, string])[], disabled = false,
    ) {
        const { row, choices } = group(title, key);
        for (const [value, label] of values) {
            const button = tab(label);
            button.disabled = disabled;
            button.dataset.filter = key;
            button.dataset.value = value;
            syncControls.push(() => {
                const selected = courseChoices(filters, key);
                button.setAttribute('aria-pressed', String(value ? selected.includes(value) : selected.length === 0));
            });
            button.addEventListener('click', () => {
                const selected = courseChoices(filters, key);
                const next = !value ? [] : selected.includes(value)
                    ? selected.filter(item => item !== value) : [...selected, value];
                onChange(setCourseChoices(filters, key, next));
            });
            choices.append(button);
        }
        return row;
    }

    const simple = element('div');
    simple.append(choices('Level', 'level', courseLevelOptions));
    const verdictRow = options.forecast ? choices('At your slot', 'verdict', verdicts) : null;
    if (verdictRow) simple.append(verdictRow);
    const show = group('Show', 'show');
    for (const [key, label] of checks) {
        const field = element('label');
        const input = element('input');
        input.type = 'checkbox';
        input.name = key;
        input.disabled = key === 'newProfessor' && !options.priorAvailable;
        syncControls.push(() => { input.checked = filters[key]; });
        input.addEventListener('change', () => onChange({ [key]: input.checked }));
        field.append(input, element('span', label));
        show.choices.append(field);
    }
    simple.append(show.row);

    const programme = element('div', '', 'filter-row');
    const programmeLabel = element('label', 'Counts as', 'muted');
    programmeLabel.htmlFor = 'counts-as';
    const tag = element('input');
    tag.type = 'text';
    tag.name = 'tag';
    tag.id = 'counts-as';
    tag.setAttribute('list', 'programmes');
    tag.placeholder = 'Program or requirement';
    tag.autocomplete = 'off';
    const field = element('label', '', 'search');
    field.append(tag);
    const datalist = element('datalist');
    datalist.id = 'programmes';
    const programmeOptions = element('div', '', 'programme-options');
    const tagScope = element('p', '', 'meta');
    tagScope.id = 'counts-as-scope';
    tag.setAttribute('aria-describedby', tagScope.id);
    const browseLabel = 'Other program…';
    programmeOptions.append(field, datalist, tagScope);
    programme.append(programmeLabel, programmeOptions);
    let tagLabels = new Map<string, string>();
    const commit = (allowPartial = false) => {
        const query = tag.value.toLowerCase().trim();
        if (!query) return;
        const matching = Array.from(datalist.options).filter(option => option.value.toLowerCase().includes(query));
        const plain = matching.find(option => option.value.toLowerCase() === query)
            ?? (allowPartial ? matching.find(option => option.dataset.label?.toLowerCase() === query)
                ?? (matching.length === 1 ? matching[0] : null) : null);
        if (!plain) return;
        tag.value = '';
        if (plain.value === browseLabel) {
            options.browseHandbook();
            return;
        }
        onChange(setCourseChoices(filters, 'tag', [...new Set([...courseChoices(filters, 'tag'), plain.dataset.tagId])]));
    };
    tag.addEventListener('change', () => commit());
    tag.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commit(true);
        }
    });

    const more = disclosure('More filters', 'more-filters');
    const slotRow = options.registration ? choices('Your priority', 'slot', slots) : null;
    if (slotRow) more.append(slotRow);
    more.append(programme, choices('Seats changed', 'capacity', capacities, !options.priorAvailable));
    if (options.priorTerm) {
        more.append(element('p', `New professor and Seats changed compare ${options.currentTerm} with ${options.priorTerm}.`, 'meta'));
    }
    const grid = element('div', '', 'filter-grid');
    grid.append(simple, more);
    const all = disclosure('Filters', 'all-filters', departmentRow, grid);
    const chips = element('div', '', 'active-filters cluster');
    const profileHint = element('p', '', 'meta section-caption course-profile-hint');
    profileHint.hidden = true;
    root.replaceChildren(all, profileHint, chips);

    const clear = textButton('Clear filters');
    clear.dataset.clearFilters = '';
    clear.addEventListener('click', onClear);

    function sync() {
        const focused = document.activeElement;
        const focusIsChip = chips.contains(focused);
        department.value = filters.d;
        for (const [code, button] of departmentButtons) button.setAttribute('aria-pressed', String(code === filters.d));
        for (const update of syncControls) update();
        chips.replaceChildren();
        function chip(key: string, label: string, change: Partial<Filters>, style = '') {
            const control = textButton('', `tbtn hit filter-chip ${style}`.trim());
            const mark = element('span', '×');
            mark.setAttribute('aria-hidden', 'true');
            control.append(element('span', label), mark);
            control.setAttribute('aria-label', `Remove ${label} filter`);
            control.dataset.removeFilter = key;
            if (key === 'q') control.dataset.searchCopy = '';
            control.addEventListener('click', () => onChange(change));
            chips.append(control);
        }
        if (filters.q.trim()) chip('q', `Search: ${filters.q.trim()}`, { q: '' });
        if (filters.d) chip('d', deptLabel(filters.d), { d: '' }, 'dept-chip');
        for (const [key, label] of checks) if (filters[key]) chip(key, label, { [key]: false });
        const selections = {
            level: ['Level', courseLevelOptions], verdict: ['', verdicts], slot: ['Your priority', slots],
            tag: ['Counts as', []], capacity: ['Seats changed', capacities],
        } as const;
        let advanced = 0;
        for (const key of choiceKeys) {
            const values = courseChoices(filters, key);
            for (const value of values) {
                const [prefix, options] = selections[key];
                const label = key === 'tag' ? tagLabels.get(value) ?? value
                    : options.find(([option]) => option === value)?.[1] ?? value;
                chip(key, `${prefix ? prefix + ' ' : ''}${label}`, setCourseChoices(filters, key, values.filter(item => item !== value)));
            }
            if (key === 'slot' || key === 'tag' || key === 'capacity') advanced += values.length;
        }
        const count = chips.childElementCount;
        all.firstChild.firstChild.textContent = count ? `Filters, ${count} on` : 'Filters';
        more.firstChild.firstChild.textContent = advanced ? `More filters, ${advanced} on` : 'More filters';
        if (count) chips.append(clear);
        if (focusIsChip) {
            const next = chips.querySelector('button') ?? (all.firstElementChild as HTMLElement);
            next.focus({ preventScroll: true });
        }
    }

    function setProfile(hasProfile: boolean) {
        if (verdictRow) verdictRow.hidden = !hasProfile;
        if (slotRow) slotRow.hidden = !hasProfile;
    }

    function setHandbook(tags: HandbookTag[], options: (HandbookTag & { count: number })[], scope: string, canBrowse: boolean) {
        tagLabels = new Map(tags.map(({ id, label }) => [id, label]));
        tagScope.textContent = scope;
        tag.disabled = !options.length && !canBrowse;
        datalist.replaceChildren(...options.map(({ id, label, group, count }) => {
            const heading = handbookGroups[group];
            const option = new Option('', `${label === heading ? label : `${heading} · ${label}`} (${formatNumber(count)})`);
            option.dataset.tagId = id;
            option.dataset.label = label;
            return option;
        }),
            ...canBrowse ? [new Option('', browseLabel)] : []);
    }

    return { sync, tag, setProfile, setHandbook, profileHint };
}
