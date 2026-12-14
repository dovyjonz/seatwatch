import { textButton } from './controls';

type WatchStore = {
    add(code: string): unknown;
    remove(code: string): unknown;
    has(code: string, section?: string): boolean;
    toggle?(code: string, section?: string): unknown;
    subscribe(listener: () => void): () => void;
};

export function renderWatchToggle(store: WatchStore, code: string, signal?: AbortSignal, section?: string) {
    const star = section !== undefined;
    const button = textButton('', star ? 'star hit watch-control' : 'tbtn hit watch-control');
    const target = [code, section].filter(Boolean).join(' ');
    button.disabled = star && !store.toggle;

    function update() {
        const watched = !button.disabled && store.has(code, section);
        const label = watched ? 'Watching' : 'Watch';
        button.textContent = star ? (watched ? '★' : '☆') : label;
        button.setAttribute('aria-pressed', String(watched));
        button.setAttribute('aria-label', `${label} ${target}`);
    }

    const unsubscribe = store.subscribe(update);
    if (signal?.aborted) unsubscribe();
    else signal?.addEventListener('abort', unsubscribe, { once: true });
    button.addEventListener('click', () => {
        if (button.disabled) return;
        if (store.toggle) store.toggle(code, section);
        else if (store.has(code)) store.remove(code);
        else store.add(code);
    }, { signal });
    update();
    return button;
}
