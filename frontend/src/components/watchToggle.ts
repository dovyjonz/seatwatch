import { watchState } from '../model/watchStore.mjs';
import { textButton } from './controls';

type WatchStore = {
    add(code: string, section?: string): unknown;
    remove(code: string, section?: string): unknown;
    hasTarget(code: string, section?: string): boolean;
    readonly offline: boolean;
    readonly error: string;
    details(code: string): { sections: string[] } | undefined;
    refresh(): unknown;
    subscribe(listener: () => void): () => void;
};

const SVG = 'http://www.w3.org/2000/svg';
const HALF = 'M12 2.5L9.1 8.8 2.3 9.5 7.4 14.1 5.9 20.8 12 17.3Z';
const STAR = 'M12 2.5l2.9 6.3 6.8.7-5.1 4.6 1.5 6.7L12 17.3 5.9 20.8l1.5-6.7L2.3 9.5l6.8-.7z';

/** A star filled on its left half, so "some sections" differs from the empty and full stars by shape. */
function halfStar() {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'star-half');
    svg.setAttribute('aria-hidden', 'true');
    const fill = document.createElementNS(SVG, 'path');
    fill.setAttribute('d', HALF);
    fill.setAttribute('fill', 'currentColor');
    const outline = document.createElementNS(SVG, 'path');
    outline.setAttribute('d', STAR);
    outline.setAttribute('fill', 'none');
    outline.setAttribute('stroke', 'currentColor');
    outline.setAttribute('stroke-width', '1.6');
    outline.setAttribute('stroke-linejoin', 'round');
    svg.append(fill, outline);
    return svg;
}

const sectionCount = (count: number) => `${count} ${count === 1 ? 'section' : 'sections'}`;

function showUndo(message: string, undo?: () => void) {
    const line = document.getElementById('watch-undo');
    if (!line) return;
    line.replaceChildren(message);
    if (undo) {
        const button = textButton('Undo', 'tbtn hit action');
        button.addEventListener('click', undo);
        line.append(' ', button);
    }
    line.hidden = false;
}

/** A star fills before it is saved, so say why when it empties again. */
async function saveWatch(store: WatchStore, change: unknown) {
    if (!await change && store.error && !store.offline) showUndo(store.error);
}

function hideUndo() {
    const line = document.getElementById('watch-undo');
    if (line) line.hidden = true;
}

/** Watch the whole course, replacing its section watches, and offer to put the sections back. */
async function watchWholeCourse(store: WatchStore, code: string, sections: string[]) {
    await saveWatch(store, store.add(code));
    if (watchState(store, code).state !== 'course') return;
    showUndo(`Watching ${code}. Replaced ${sectionCount(sections.length)}.`, async () => {
        hideUndo();
        await Promise.all([store.remove(code, ''), ...sections.map(section => store.add(code, section))]);
        const restored = watchState(store, code);
        if (restored.state === 'sections' && sections.every(section => restored.sections.includes(section))) {
            showUndo(`Watching ${sectionCount(sections.length)} of ${code}.`);
            return;
        }
        await store.refresh();
        showUndo('Couldn’t restore every section. Check your watches.');
    });
}

export function renderWatchToggle(store: WatchStore, code: string, signal?: AbortSignal, section?: string) {
    const star = section !== undefined;
    const button = textButton('', star ? 'star hit watch-control' : 'tbtn hit watch-control');
    const target = [code, section].filter(Boolean).join(' ');

    function updateSection() {
        const watched = store.hasTarget(code, section);
        button.textContent = watched ? '★' : '☆';
        button.setAttribute('aria-pressed', String(watched));
        button.setAttribute('aria-label', `${watched ? 'Watching' : 'Watch'} ${target}`);
    }

    function updateCourse() {
        const { state, sections } = watchState(store, code);
        const count = sectionCount(sections.length);
        button.setAttribute('aria-pressed', state === 'sections' ? 'mixed' : String(state === 'course'));
        button.setAttribute('aria-label', state === 'none' ? `Watch ${code}`
            : state === 'course' ? `${star ? 'Stop watching' : 'Watching'} ${code}` : `Watching ${count} of ${code}. Watch the whole course`);
        if (state === 'sections') {
            button.replaceChildren(halfStar(), star ? String(sections.length) : `Watching ${count}`);
        } else if (star) button.textContent = state === 'course' ? '★' : '☆';
        else button.textContent = state === 'course' ? 'Watching' : 'Watch';
    }

    const update = () => {
        if (section) updateSection();
        else updateCourse();
        button.disabled = store.offline;
    };
    const unsubscribe = store.subscribe(update);
    if (signal?.aborted) unsubscribe();
    else signal?.addEventListener('abort', unsubscribe, { once: true });
    button.addEventListener('click', () => {
        hideUndo();
        if (section) {
            void saveWatch(store, store.hasTarget(code, section) ? store.remove(code, section) : store.add(code, section));
            return;
        }
        const { state, sections } = watchState(store, code);
        if (state === 'course') void saveWatch(store, store.remove(code));
        else if (state === 'sections') void watchWholeCourse(store, code, sections);
        else void saveWatch(store, store.add(code));
    }, { signal });
    update();
    return button;
}
