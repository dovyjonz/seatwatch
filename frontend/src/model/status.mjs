export const NO_SEATS = 'No seats';

/** The registrar lists a section or course without seats: neither full nor open. */
export function hasNoSeats(capacity, removed = false) {
    return !removed && capacity === 0;
}

/** Share of seats taken. A section without seats has fill 0. */
export function seatFill(enrolled, capacity) {
    return capacity > 0 ? enrolled / capacity : 0;
}

/** Whether a section has seats and all of them are taken. */
export function isFull(enrolled, capacity) {
    return capacity > 0 && enrolled >= capacity;
}

export function seatStatus(left, capacity, removed = false) {
    if (removed) return { text: 'Gone', className: 'gone' };
    if (hasNoSeats(capacity)) return { text: NO_SEATS, className: 'none' };
    if (left <= 0) return { text: 'Full', className: 'full' };
    if (left <= Math.max(5, Math.ceil(capacity * 0.1))) {
        return { text: 'Few left', className: 'fast' };
    }
    return { text: 'Open', className: '' };
}

/**
 * Detail for a course or section without seats: the professors, or that none is
 * assigned, and the enrolled number when above 0.
 * @param {string[]} professors names, without TBA
 * @param {number} enrolled
 */
export function noSeatsDetail(professors, enrolled) {
    const names = professors.length ? professors.join(', ') : 'Professor not assigned';
    return enrolled > 0 ? `${names}, ${new Intl.NumberFormat('en-US').format(enrolled)} enrolled` : names;
}
