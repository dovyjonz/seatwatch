import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';
import config from '../vite.config.mjs';

const websiteRoot = dirname(dirname(fileURLToPath(import.meta.url)));

test('standalone build preserves bundles referenced by generated HTML', async t => {
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'seatwatch-vite-'));
    t.after(() => rm(temporaryRoot, { recursive: true, force: true }));

    const outputDir = join(temporaryRoot, 'public');
    const assetsDir = join(outputDir, 'assets');
    const oldAssetReference = 'assets/main-previous.js';
    await mkdir(assetsDir, { recursive: true });
    await writeFile(
        join(outputDir, 'fall2026.html'),
        `<script type="module" src="/${oldAssetReference}"></script>`,
        'utf8',
    );
    await writeFile(join(outputDir, oldAssetReference), 'const previous = true;\n', 'utf8');

    await build({
        root: websiteRoot,
        configFile: join(websiteRoot, 'vite.config.mjs'),
        build: { outDir: assetsDir },
    });

    assert.equal(
        await readFile(join(outputDir, oldAssetReference), 'utf8'),
        'const previous = true;\n',
    );

    const manifest = JSON.parse(
        await readFile(join(assetsDir, '.vite', 'manifest.json'), 'utf8'),
    );
    const entries = Object.values(config.build.rollupOptions.input).map(
        path => relative(websiteRoot, path).split(sep).join('/'),
    );
    assert.ok(entries.length > 0);
    for (const key of entries) {
        assert.equal(manifest[key]?.isEntry, true, key);
    }
    for (const chunk of Object.values(manifest)) {
        const files = [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])];
        for (const file of files) {
            assert.ok((await readFile(join(assetsDir, file))).length > 0, file);
        }
        for (const key of chunk.imports ?? []) {
            assert.ok(manifest[key]?.file, key);
        }
    }
    for (const family of ['ibm-plex-sans', 'ibm-plex-sans-condensed', 'eb-garamond']) {
        assert.ok(Object.keys(manifest).some(key => (
            new RegExp(`/${family}-(?:latin|latin-ext|cyrillic)-.*\\.woff2$`).test(key)
        )), family);
    }
});
