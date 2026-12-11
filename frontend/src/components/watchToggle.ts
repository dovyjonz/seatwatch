import '../ui/components.css';

type WatchStore = {
    add(code: string): unknown;
    remove(code: string): unknown;
    has(code: string): boolean;
    subscribe(listener: () => void): () => void;
};

export function renderWatchToggle(store: WatchStore, code: string, signal?: AbortSignal) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn watch-toggle';

    function update() {
        const watched = store.has(code);
        button.textContent = watched ? 'Watching' : 'Watch';
        button.setAttribute('aria-pressed', String(watched));
        button.setAttribute('aria-label', `${button.textContent} ${code}`);
    }

    const unsubscribe = store.subscribe(update);
    if (signal?.aborted) unsubscribe();
    else signal?.addEventListener('abort', unsubscribe, { once: true });
    button.addEventListener('click', () => {
        if (store.has(code)) store.remove(code);
        else store.add(code);
    }, { signal });
    update();
    return button;
}
