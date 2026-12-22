import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildTelegramImportTexts, TELEGRAM_MESSAGE_LIMIT } from '../src/model/telegramImport.mjs';

describe('Telegram watch imports', () => {
    it('lists whole courses and sections in a deterministic order', () => {
        assert.deepEqual(
            buildTelegramImportTexts('Fall 2026', [
                { course: 'MATH 162', sections: ['1L', '2L'] },
                { course: 'CSCI 151', sections: [] },
            ]),
            ['/import\nFall 2026\nCSCI 151\nMATH 162 / 1L\nMATH 162 / 2L'],
        );
    });

    it('rejects an unknown semester and an empty list', () => {
        assert.throws(() => buildTelegramImportTexts('Winter 2026', [{ course: 'A 1', sections: [] }]));
        assert.throws(() => buildTelegramImportTexts('Fall 2026', []));
    });

    it('splits past Telegram\'s limit into parts that are each a full import', () => {
        const watches = Array.from({ length: 400 }, (_, index) => ({ course: `COURSE ${1000 + index}`, sections: [] }));
        const parts = buildTelegramImportTexts('Fall 2026', watches);
        assert.ok(parts.length > 1);
        for (const part of parts) {
            assert.ok(part.length <= TELEGRAM_MESSAGE_LIMIT);
            assert.ok(part.startsWith('/import\nFall 2026\n'));
        }
        assert.equal(parts.flatMap(part => part.split('\n').slice(2)).length, 400);
    });
});
