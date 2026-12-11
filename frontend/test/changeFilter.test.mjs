import test from 'node:test';
import assert from 'node:assert/strict';
import { countChangeKinds, defaultChangeKinds, filterChanges, loadChangeKinds, saveChangeKinds } from '../src/model/changeFilter.mjs';

test('change filters default to all kinds except assigned and persist', () => {
    let stored = null;
    const storage = { getItem: () => stored, setItem: (_, value) => { stored = value; } };
    assert.deepEqual(loadChangeKinds(storage), defaultChangeKinds());
    assert(!loadChangeKinds(storage).includes('professorAssigned'));
    saveChangeKinds(storage, ['professorAssigned']);
    assert.deepEqual(loadChangeKinds(storage), ['professorAssigned']);
    stored = '{';
    assert.deepEqual(loadChangeKinds(storage), defaultChangeKinds());
});

test('counts and filters classified changes', () => {
    const changes = [{ kind: 'capRaised' }, { kind: 'capRaised' }, { kind: 'profAssigned' }, { kind: 'filled' }];
    const counts = countChangeKinds(changes);
    assert.equal(counts.seatsAdded, 2);
    assert.equal(counts.professorAssigned, 1);
    assert.equal(counts.filled, 1);
    assert.deepEqual(filterChanges(changes, ['filled']), [changes[3]]);
});
