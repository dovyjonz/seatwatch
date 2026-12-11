import { changeKinds, countChangeKinds, loadChangeKinds, saveChangeKinds } from '../model/changeFilter.mjs';
import '../ui/components.css';

export function renderChangeFilter(changes: { kind: string; value?: number }[], onChange: () => void) {
    let kinds = loadChangeKinds(window.localStorage);
    const counts = countChangeKinds(changes);
    const group = document.createElement('div');
    group.className = 'change-filter';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Show change kinds');
    const label = document.createElement('span');
    label.className = 'lab';
    label.textContent = 'Show';
    group.append(label);
    const shown = changeKinds.filter(([kind]) => counts[kind]);
    group.hidden = !shown.length;
    for (const [kind, name] of shown) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'chg change-filter-chip';
        button.textContent = `${name} ${counts[kind]}`;
        button.setAttribute('aria-pressed', String(kinds.includes(kind)));
        button.addEventListener('click', () => {
            kinds = kinds.includes(kind) ? kinds.filter(value => value !== kind) : [...kinds, kind];
            button.setAttribute('aria-pressed', String(kinds.includes(kind)));
            saveChangeKinds(window.localStorage, kinds);
            onChange();
        });
        group.append(button);
    }
    return { group, get kinds() { return kinds; } };
}
