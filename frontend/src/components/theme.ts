export function applyTheme(theme: string) {
    const explicit = theme === 'light' || theme === 'dark';
    const root = document.documentElement;
    if (explicit) root.dataset.theme = theme;
    else delete root.dataset.theme;

    const scheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (scheme) scheme.content = explicit ? theme : 'light dark';
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][data-scheme]')) {
        const color = meta.dataset.scheme;
        meta.media = `(prefers-color-scheme: ${color})`;
        if (explicit) meta.media = theme === color ? 'all' : 'not all';
    }
}
