const panels = new Set<HTMLDetailsElement>();

/**
 * Close a floating `<details>` panel on an outside click, on focus leaving it, and on Escape (which
 * returns focus to its button). Opening one registered panel closes the others. Inline disclosures
 * don't use this. Pass a signal to remove the listeners when the panel is replaced.
 */
export function dismissPanel(panel: HTMLDetailsElement, signal?: AbortSignal) {
    if (signal?.aborted) return;
    panels.add(panel);
    signal?.addEventListener('abort', () => panels.delete(panel), { once: true });
    const idle = () => panel.open && !panel.hasAttribute('aria-busy');
    let keyNav = false;
    window.addEventListener('pointerdown', event => {
        keyNav = false;
        if (idle() && !panel.contains(event.target as Node)) panel.open = false;
    }, { signal });
    panel.addEventListener('keydown', event => {
        keyNav = event.key === 'Tab';
        if (event.key !== 'Escape' || !idle()) return;
        panel.open = false;
        panel.querySelector('summary')?.focus();
    }, { signal });
    panel.addEventListener('focusout', event => {
        if (!idle()) return;
        const next = event.relatedTarget;
        if (next instanceof Node) {
            if (!panel.contains(next)) panel.open = false;
            return;
        }
        if (keyNav) panel.open = false;
    }, { signal });
    panel.addEventListener('toggle', () => {
        if (!panel.open) return;
        for (const other of panels) if (other !== panel) other.open = false;
    }, { signal });
}
