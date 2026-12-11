import '../ui/tokens.css';
import '../ui/base.css';
import '../ui/layout.css';
import { compareSemesters } from '../model/format.mjs';
import { markMiniAppNavigation } from '../model/miniappSession.mjs';
import { courseToSlug, getManifestUrl } from '../urlSlugs.mjs';

function normalizeCode(code: string): string {
    return code.trim().replace(/\s+/g, ' ').toUpperCase();
}

function initHeader(header: HTMLElement) {
    const term = header.querySelector<HTMLDetailsElement>('.site-term');
    const terms = term?.querySelector('ul');
    if (terms) terms.append(...[...terms.children].sort((a, b) => compareSemesters(a.textContent, b.textContent)));
    term?.addEventListener('focusout', event => {
        if (event.relatedTarget instanceof Node && !term.contains(event.relatedTarget)) {
            term.open = false;
        }
    });

    const form = header.querySelector<HTMLFormElement>('.site-search');
    const input = form?.querySelector<HTMLInputElement>('input[type="search"]');
    const manifestUrl = getManifestUrl(document);
    if (!form || !input || !manifestUrl) return;

    let lookup: AbortController | undefined;
    form.addEventListener('submit', async event => {
        lookup?.abort();
        const code = normalizeCode(input.value);
        if (!code) return;

        event.preventDefault();
        const searchUrl = new URL(form.action);
        searchUrl.searchParams.set(input.name, input.value);
        lookup = new AbortController();
        const { signal } = lookup;
        let destination = searchUrl;
        try {
            const { loadSemesterManifest } = await import('../manifestData.mjs');
            const { summary } = await loadSemesterManifest(manifestUrl, { signal });
            const exactCode = Object.keys(summary.courses).find(key => normalizeCode(key) === code);
            if (exactCode) {
                const semester = encodeURIComponent(header.dataset.semester);
                const course = encodeURIComponent(courseToSlug(exactCode));
                destination = new URL(`/courses/${semester}/${course}/`, searchUrl);
            }
        } catch {
            // The regular search route also handles a failed course lookup.
        }
        if (!signal.aborted) {
            markMiniAppNavigation(destination);
            location.assign(destination);
        }
    });
}

const header = document.querySelector<HTMLElement>('.site-header');
if (header) initHeader(header);
