import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import postcss from 'postcss';

const frontend = join(import.meta.dirname, '..');
const ui = join(frontend, 'src/ui');
const spacing = /^(?:(?:margin|padding|inset)(?:-|$)|(?:gap|row-gap|column-gap|top|left|right|bottom)$)/i;
const length = /(?:^|[\s,(+*/])[+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?(?:px|rem|em)\b/i;

function exempt(declaration) {
    const selector = declaration.parent.selector?.replace(/\s*\+\s*/g, ' + ');
    const value = declaration.value.trim().replace(/\s+/g, ' ');
    return (selector === '.tag' && declaration.prop === 'padding' && value === '3px 5px 2px')
        || (selector === '.seg .btn + .btn' && declaration.prop === 'margin-left' && value === '-1.5px');
}

for (const entry of await readdir(ui, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.css')) continue;
    const path = join(entry.parentPath, entry.name);
    if (path === join(ui, 'tokens.css')) continue;
    const file = relative(frontend, path);
    const css = postcss.parse(await readFile(path, 'utf8'), { from: file });

    css.walkDecls(spacing, declaration => {
        // PostCSS parses the declaration itself. Ignore strings within its value.
        const value = declaration.value.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
        if (!length.test(value) || exempt(declaration)) return;
        const { line, column } = declaration.source.start;
        console.error(`${file}:${line}:${column} Use a spacing token for ${declaration.prop}: ${declaration.value}`);
        process.exitCode = 1;
    });
}
