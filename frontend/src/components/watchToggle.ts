import { textButton } from './controls';

type WatchStore = {
    add(code: string, section?: string): unknown;
    remove(code: string, section?: string): unknown;
    has(code: string): boolean;
    hasTarget(code: string, section?: string): boolean;
    subscribe(listener: () => void): () => void;
};

export function renderWatchToggle(store: WatchStore, code: string, signal?: AbortSignal, section?: string) {
    const star = section !== undefined;
    const button = textButton('', star ? 'star hit watch-control' : 'tbtn hit watch-control');
    const target = [code, section].filter(Boolean).join(' ');

    function update() {
        const watched = star ? store.hasTarget(code, section) : store.has(code);
        const label = watched ? 'Watching' : 'Watch';
        button.textContent = star ? (watched ? '★' : '☆') : label;
        button.setAttribute('aria-pressed', String(watched));
        button.setAttribute('aria-label', `${label} ${target}`);
    }

    const unsubscribe = store.subscribe(update);
    if (signal?.aborted) unsubscribe();
    else signal?.addEventListener('abort', unsubscribe, { once: true });
    button.addEventListener('click', () => {
        if (!star) {
            if (store.has(code)) store.remove(code);
            else store.add(code);
        } else if (store.hasTarget(code, section)) store.remove(code, section);
        else store.add(code, section);
    }, { signal });
    update();
    return button;
}
