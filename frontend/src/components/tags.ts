import { seatStatus } from '../model/status.mjs';

export function renderStatusTag(left: number, capacity: number, removed = false) {
    const { text, className } = seatStatus(left, capacity, removed);
    return renderTag(text, className);
}

export function renderTag(text: string, className = '') {
    const tag = document.createElement('span');
    tag.className = className ? `tag ${className}` : 'tag';
    const label = document.createElement('span');
    label.textContent = text;
    tag.append(label);
    return tag;
}

export type TagTone = 'open' | 'risky' | 'full';

export function renderKitTag(text: string, tone?: TagTone) {
    const tag = document.createElement('span');
    tag.textContent = text;
    tag.className = 'kit-tag';
    if (tone) {
        tag.dataset.tone = tone;
        tag.dataset.status = '';
    }
    return tag;
}
