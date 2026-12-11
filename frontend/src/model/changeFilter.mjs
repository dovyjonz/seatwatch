export const changeKinds = [
    ['seatsAdded', 'Seats added'], ['seatsCut', 'Seats cut'],
    ['sectionAdded', 'Section added'], ['sectionRemoved', 'Section removed'],
    ['filled', 'Filled'], ['newProfessor', 'New professor'], ['professorAssigned', 'Professor assigned'],
];
const key = 'seatwatch.changeKinds';
export function changeKind(change) {
    switch (change.kind) {
        case 'capRaised': return 'seatsAdded';
        case 'capCut': case 'capReverted': return 'seatsCut';
        case 'added': return 'sectionAdded';
        case 'removed': return 'sectionRemoved';
        case 'filled': return 'filled';
        case 'profAssigned': return 'professorAssigned';
        case 'profReplaced': case 'profNowTBA': case 'coTeacher': return 'newProfessor';
        case 'replaced': return change.value > 0 ? 'seatsAdded' : 'seatsCut';
        default: return null;
    }
}
export function defaultChangeKinds() {
    return changeKinds.map(([kind]) => kind).filter(kind => kind !== 'professorAssigned');
}
export function loadChangeKinds(storage) {
    try {
        const value = JSON.parse(storage.getItem(key));
        if (Array.isArray(value) && value.every(kind => changeKinds.some(([known]) => kind === known))) return value;
    } catch { /* Storage may be unavailable or invalid. */ }
    return defaultChangeKinds();
}
export function saveChangeKinds(storage, kinds) {
    try { storage.setItem(key, JSON.stringify(kinds)); } catch { /* Storage may be unavailable. */ }
}
export function countChangeKinds(changes) {
    const counts = Object.fromEntries(changeKinds.map(([kind]) => [kind, 0]));
    for (const change of changes) {
        const kind = changeKind(change);
        if (kind) counts[kind]++;
    }
    return counts;
}
export function filterChanges(changes, kinds) {
    return changes.filter(change => !changeKind(change) || kinds.includes(changeKind(change)));
}
