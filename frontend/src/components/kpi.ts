import '../ui/components.css';
import { formatNumber } from '../model/format.mjs';

type KPI = {
    label: string;
    value: string | number | Node;
    caption?: string | Node;
    tone?: 'mute' | 'up' | 'fl';
};

export function renderKPIs(items: readonly KPI[], variant: 'row' | 'stack' | '2' = 'row') {
    const band = document.createElement('dl');
    band.className = variant === '2' ? 'kfs kfs--2' : 'kfs';
    if (variant === 'stack') band.classList.add('kfs--stack');

    for (const { label, value, caption, tone = 'mute' } of items) {
        const block = document.createElement('div');
        block.className = variant === 'stack' ? 'kf kf--stack' : 'kf';
        const term = document.createElement('dt');
        term.className = 'lab';
        term.textContent = label;
        const description = document.createElement('dd');
        const figure = document.createElement('span');
        if (value instanceof Node) figure.append(value);
        else {
            figure.className = 'display';
            figure.textContent = typeof value === 'number' ? formatNumber(value) : value;
        }
        description.append(figure);
        if (caption !== undefined) {
            const note = document.createElement('small');
            note.className = tone;
            note.append(caption);
            description.append(note);
        }
        block.append(term, description);
        band.append(block);
    }
    return band;
}
