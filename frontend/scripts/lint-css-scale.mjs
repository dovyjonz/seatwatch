import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import postcss from 'postcss';

const frontend = join(import.meta.dirname, '..');
const kit = 'src/ui/kit.css';
const files = ['src/ui/tokens.css', 'src/ui/base.css', kit, 'src/ui/pages/overview.css', 'src/ui/pages/courses.css', 'src/ui/pages/course.css'];
export const FONT_SIZES = [13, 15, 17, 22, 24, 26, 28];
const weights = ['normal', '400', '600'];
const motion = ['transform', 'opacity'];
const inherited = /^(?:inherit|initial|unset|revert|revert-layer)$/;
const namedControl = /(?:^|[-_])(?:btn|button|action|tab|select|toggle|control|disclosure)(?:$|[-_])/i;

function expand(value, variables, seen = []) {
    const reference = /var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/.exec(value);
    if (!reference || seen.includes(reference[1])) return [value];
    const [, name, fallback] = reference;
    const definitions = [...(variables.get(name) ?? [])];
    if (fallback !== undefined) definitions.push(fallback);
    if (!definitions.length) return [value];
    return definitions.flatMap(definition => {
        const start = value.slice(0, reference.index);
        const end = value.slice(reference.index + reference[0].length);
        return expand(definition, variables, [...seen, name]).flatMap(resolved =>
            expand(end, variables, seen).map(suffix => start + resolved + suffix));
    });
}

function fontSize(value) {
    const match = /^([\d.]+)px$/.exec(value);
    return match && FONT_SIZES.includes(Number(match[1]));
}

function fontChecks(value) {
    const parts = postcss.list.space(value.toLowerCase());
    const index = parts.findIndex(part => /^(?:[\d.]+(?:[a-z]+|%)|(?:x{1,2}-)?(?:small|large)|smaller|larger|medium|math|(?:calc|clamp|min|max|var)\(|0(?:\/|$))/.test(part));
    if (index === -1 || !fontSize(parts[index].split('/')[0])) return ['font-size'];
    const weight = parts.slice(0, index).find(part => /^(?:bold(?:er)?|lighter|\d+)$/.test(part));
    return weight && !weights.includes(weight) ? ['font-weight'] : [];
}

function motionNames(value, shorthand) {
    return postcss.list.comma(value).flatMap(part => {
        if (!shorthand) return [part];
        return postcss.list.space(part).filter(word =>
            !/^(?:[+-]?[\d.]+m?s|ease(?:-in|-out|-in-out)?|linear(?:\(.*\))?|step-(?:start|end)|(?:cubic-bezier|steps)\(.*\)|normal|allow-discrete)$/.test(word));
    });
}

function rulesFor(property, value, keyframe) {
    if (keyframe && ![...motion, 'animation-timing-function'].includes(property)) return ['motion'];
    if (inherited.test(value)) return [];
    switch (property) {
        case 'font': return fontChecks(value);
        case 'font-size': return fontSize(value) ? [] : ['font-size'];
        case 'font-weight': return weights.includes(value) ? [] : ['font-weight'];
        case 'text-transform': return /\buppercase\b/.test(value) ? ['text-transform'] : [];
        case 'letter-spacing': return value === 'normal' || (/^[+-]?[\d.]+[a-z%]*$/.test(value) && parseFloat(value) <= 0)
            ? [] : ['letter-spacing'];
        case 'transition':
        case 'transition-property': {
            const names = motionNames(value, property === 'transition');
            return names.length && names.every(name => name === 'none' || motion.includes(name)) ? [] : ['motion'];
        }
        default: return [];
    }
}

function controlClasses(selector, allowed) {
    const candidates = selector.replace(/\[[^\]]*\]/g, '').split(/[\s>+~(),]+/);
    return candidates.flatMap(compound => {
        const classes = [...compound.matchAll(/\.([\w-]+)/g)].map(match => match[1]);
        const primitive = /^(?:button|input|select|summary)(?=[.#:]|$)/i.test(compound)
            || /^a(?=\.)/i.test(compound);
        return classes.filter((name, index) => !allowed.has(name) && (
            namedControl.test(name) || (primitive && index === 0 && !classes.some(item => allowed.has(item)))
        ));
    });
}

async function main(paths) {
    const inputs = paths.length ? paths.map(path => [path, resolve(path)]) : files.map(file => [file, join(frontend, file)]);
    const sheets = [];
    const variables = new Map();
    const allowed = new Set();
    function report(file, node, rule, detail) {
        const { line, column } = node.source.start;
        console.error(`${file}:${line}:${column} [${rule}] ${detail}`);
        process.exitCode = 1;
    }

    for (const [file, path] of inputs) {
        let source;
        try {
            source = await readFile(path, 'utf8');
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            console.error(`${file}: [missing-stylesheet] File does not exist`);
            process.exitCode = 1;
            continue;
        }
        const sheet = postcss.parse(source, { from: file });
        sheets.push([file, sheet]);
        sheet.walkDecls(/^--/, ({ prop, value }) => {
            if (!variables.has(prop)) variables.set(prop, new Set());
            variables.get(prop).add(value.trim());
        });
        if (file === kit || paths.length) {
            sheet.walkComments(comment => {
                if (!/^controls:[^\n]*$/.test(comment.text)) return;
                for (const [, name] of comment.text.matchAll(/\.([\w-]+)/g)) allowed.add(name);
            });
        }
    }

    for (const [file, sheet] of sheets) {
        sheet.walkDecls(declaration => {
            const { prop, value } = declaration;
            const property = prop.toLowerCase();
            if (property.startsWith('--')) return;
            const keyframe = /^(?:-webkit-)?keyframes$/i.test(declaration.parent.parent?.name ?? '');
            const errors = expand(value.trim(), variables).flatMap(expanded => rulesFor(property, expanded.toLowerCase(), keyframe));
            for (const rule of new Set(errors)) report(file, declaration, rule, `${prop}: ${value}`);
        });
        sheet.walkRules(rule => {
            for (const name of new Set(controlClasses(rule.selector, allowed))) {
                report(file, rule, 'control-class', `.${name} is missing from the kit controls list`);
            }
        });
    }
}

await main(process.argv.slice(2));
