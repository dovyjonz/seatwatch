export function seatStatus(left, capacity, removed = false) {
    if (removed) return { text: 'Gone', className: 'gone' };
    if (left <= 0) return { text: 'Full', className: 'full' };
    if (left <= Math.max(5, Math.ceil(capacity * 0.1))) {
        return { text: 'Few left', className: 'fast' };
    }
    return { text: 'Open', className: '' };
}
