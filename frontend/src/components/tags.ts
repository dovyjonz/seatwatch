import '../ui/components.css';
import { seatStatus } from '../model/status.mjs';

export function renderStatusTag(left: number, capacity: number, removed = false) {
    const { text, className } = seatStatus(left, capacity, removed);
    const tag = document.createElement('span');
    tag.className = className ? `tag ${className}` : 'tag';
    tag.textContent = text;
    return tag;
}
