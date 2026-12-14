import assert from 'node:assert/strict';
import test from 'node:test';
import { courseVerdictCopy } from '../src/model/courseVerdict.mjs';

test('Course verdict puts a compact countdown directly after the slot time and describes the forecast once', () => {
    const slot = { opened: false, now: 0, opensAt: (8 * 24 + 2) * 60 * 60 * 1000 };
    const prediction = { best: { outcome: 'likely full' }, latest: 'P2 Y4+' };
    const copy = courseVerdictCopy({ status: 'round', label: 'P2 Y3' }, slot, prediction);
    assert.equal(`Thu 13 Aug 11:00${copy.timeSuffix}`, 'Thu 13 Aug 11:00 in 8d 2h.');
    assert.equal(copy.fill, 'often full by the time your slot opens');
    assert.equal(courseVerdictCopy({ status: 'round' }, { ...slot, opened: true }, null).timeSuffix, '.');
});

test('Permission-only verdict explains instructor permission and suppresses the forecast', () => {
    const result = courseVerdictCopy({ status: 'permission' }, { opened: false, now: 0, opensAt: null },
        { best: { outcome: 'permission only' }, latest: 'P2 Y4+' });
    assert.equal(result.permissionNote, 'Instructor permission is required.');
    assert.equal(result.showForecast, false);
    assert.equal(result.fill, null);
});
