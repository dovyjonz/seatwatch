import '../ui/tokens.css';
import '../ui/base.css';
import '../ui/kit.css';
import { searchCourses } from '../model/courseSearch.mjs';
import { compareSemesters } from '../model/format.mjs';
import { markMiniAppNavigation } from '../model/miniappSession.mjs';
import { readStoredString, writeStoredString } from '../model/safeStorage.mjs';
import { courseToSlug, getManifestUrl } from '../model/urlSlugs.mjs';
import { dismissPanel } from './dismissPanel';
import { applyTheme } from './theme';

export function publishedTerms() {
    const template = document.querySelector<HTMLTemplateElement>('#published-terms');
    return [...(template?.content.querySelectorAll('option') ?? [])]
        .map(option => ({ slug: encodeURIComponent(option.value), label: option.textContent }))
        .sort((a, b) => compareSemesters(a.label, b.label));
}

export function currentTerm() {
    return publishedTerms().at(-1);
}

/** Chat apps cache link previews by address, so a copied address carries the preview version. */
export function versionAddress() {
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const version = canonical && new URL(canonical.href).searchParams.get('v');
    if (!version) return;
    const url = new URL(location.href);
    url.searchParams.set('v', version);
    if (url.href !== location.href) history.replaceState(history.state, '', url);
}

export function showDataFailure(failed = true) {
    const form = document.querySelector<HTMLFormElement>('.chrome-bar .search');
    if (form) form.hidden = failed;
    if (failed) showProfileUnavailable();
}

function showProfileUnavailable() {
    const status = document.querySelector('#profile .profile-body > [role="status"]');
    if (status) status.textContent = 'Couldn’t load profile options. Reload the page.';
}

async function initNotFoundProfile() {
    const manifestUrl = getManifestUrl(document);
    if (!manifestUrl) return;
    try {
        const [{ startWatchPage }, { loadSemesterManifest }, { loadRegistrationData, createProfileControl }] =
            await Promise.all([import('./miniapp'), import('../model/manifestData.mjs'), import('./profileControl')]);
        const { loadProfile, profileApi } = startWatchPage(true);
        const [loaded, profile] = await Promise.all([loadSemesterManifest(manifestUrl), loadProfile()]);
        const { programs, entryYears } = await loadRegistrationData(loaded);
        createProfileControl(programs ?? {}, profile, () => {}, profileApi, undefined, entryYears);
    } catch {
        showProfileUnavailable();
    }
}

/** On Courses, choosing another term keeps the search and filters, except a sort that only fits the old term. */
function initTermMenu(menu: HTMLDetailsElement, page: string | undefined) {
    if (page !== 'courses') return;
    const keepFilters = () => {
        const params = new URLSearchParams(location.search);
        if (/^-?gain$/.test(params.get('sort') ?? '')) params.delete('sort');
        const search = params.toString();
        for (const link of menu.querySelectorAll('a')) link.search = search;
    };
    menu.addEventListener('toggle', () => {
        if (menu.open) keepFilters();
    });
    menu.addEventListener('click', keepFilters);
}

function initTheme(menu: HTMLDetailsElement) {
    const root = document.documentElement;
    if (!root.dataset.siteTheme) return;
    const buttons = menu.querySelectorAll('button');
    const key = 'seatwatch.theme';
    const allowed = ['system', 'light', 'dark'];
    const update = (theme: string) => {
        root.dataset.siteTheme = theme;
        applyTheme(theme);
        for (const button of buttons) button.setAttribute('aria-pressed', String(button.value === theme));
    };
    const sync = () => update(readStoredString(key, 'system', { allowed }));
    sync();
    for (const button of buttons) {
        button.addEventListener('click', () => {
            const summary = menu.querySelector('summary');
            writeStoredString(key, button.value);
            update(button.value);
            menu.open = false;
            summary.focus();
        });
    }
    window.addEventListener('storage', event => {
        if (event.key === key || event.key === null) sync();
    });
    window.addEventListener('pageshow', event => {
        if (event.persisted) sync();
    });
}

function initSearch(header: HTMLElement) {
    const input = header.querySelector<HTMLInputElement>('#global-search');
    const form = input?.form;
    if (!input || !form) return;

    if (header.dataset.page === 'courses') {
        input.value = new URLSearchParams(location.search).get('q') ?? '';
        return;
    }
    const manifestUrl = getManifestUrl(document);
    if (!manifestUrl) return;

    const results = document.createElement('ul');
    results.id = 'header-search-options';
    results.className = 'profile-body search-options';
    results.setAttribute('role', 'listbox');
    results.setAttribute('aria-label', 'Matching courses');
    results.hidden = true;
    form.append(results);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', results.id);
    input.setAttribute('aria-expanded', 'false');

    const data = () => import('../model/manifestData.mjs');
    const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toUpperCase();
    let lookup: Promise<{ code: string; title: string; instructors: string[] }[]> | undefined;
    let matches: ReturnType<typeof searchCourses> = [];
    let selected = -1;
    let revision = 0;
    let delay: ReturnType<typeof setTimeout>;

    function mark(index: number) {
        selected = index;
        [...results.children].forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));
        if (index < 0) input.removeAttribute('aria-activedescendant');
        else input.setAttribute('aria-activedescendant', results.children[index].id);
    }

    function close() {
        revision++;
        clearTimeout(delay);
        results.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        mark(-1);
    }

    function openCourse(code: string) {
        const destination = new URL(`/courses/${header.dataset.semester}/${courseToSlug(code)}/`, form.action);
        close();
        markMiniAppNavigation(destination);
        location.assign(destination);
    }

    input.addEventListener('input', () => {
        close();
        if (input.value.trim().length < 2) return;
        const current = revision;
        delay = setTimeout(async () => {
            lookup ??= data().then(async ({ loadSemesterManifest }) => {
                const { summary } = await loadSemesterManifest(manifestUrl);
                return Object.values(summary.courses) as { code: string; title: string; instructors: string[] }[];
            }).catch(error => {
                lookup = undefined;
                throw error;
            });
            try {
                const courses = await lookup;
                if (current !== revision || document.activeElement !== input) return;
                matches = searchCourses(courses, input.value).slice(0, 6);
                results.replaceChildren(...matches.map(({ code, reason }, i) => {
                    const option = document.createElement('li');
                    option.id = `header-course-option-${i}`;
                    option.setAttribute('role', 'option');
                    option.setAttribute('aria-selected', 'false');
                    option.textContent = reason && reason !== code ? `${code} · ${reason}` : code;
                    option.addEventListener('mousedown', event => event.preventDefault());
                    option.addEventListener('click', () => openCourse(code));
                    return option;
                }));
                results.hidden = matches.length === 0;
                input.setAttribute('aria-expanded', String(!results.hidden));
            } catch {
                close();
            }
        }, 100);
    });
    input.addEventListener('blur', close);
    input.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !results.hidden) {
            event.preventDefault();
            close();
        }
        if (results.hidden || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        const next = selected < 0 ? (event.key === 'ArrowDown' ? 0 : matches.length - 1)
            : (selected + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
        mark(next);
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const value = input.value;
        const current = selected;
        if (current >= 0 && !results.hidden) {
            openCourse(matches[current].code);
            return;
        }
        close();
        if (!value.trim()) return;
        const searchUrl = new URL(form.action);
        searchUrl.searchParams.set(input.name, value);
        const requested = revision;
        try {
            const { loadSemesterManifest } = await data();
            const { summary } = await loadSemesterManifest(manifestUrl);
            const exact = Object.keys(summary.courses).find(code => normalize(code) === normalize(value));
            if (requested !== revision) return;
            if (exact) {
                openCourse(exact);
                return;
            }
        } catch {
            // Search is still available on the Courses route when the lookup fails.
        }
        if (requested !== revision) return;
        markMiniAppNavigation(searchUrl);
        location.assign(searchUrl);
    });
}

const contact = document.querySelector<HTMLDetailsElement>('.contact details');
const contactLinks = contact?.querySelector('.contact-links');
if (contact && contactLinks && document.documentElement.dataset.frame !== 'mini') {
    contact.replaceWith(contactLinks);
}

const header = document.querySelector<HTMLElement>('.top');
if (header) {
    const root = document.documentElement;
    const menus = [...header.querySelectorAll<HTMLDetailsElement>('details[name="header-panel"]')];
    window.addEventListener('pointerdown', () => { root.dataset.pointerFocus = ''; });
    window.addEventListener('keydown', () => { delete root.dataset.pointerFocus; });
    document.addEventListener('click', event => {
        const details = event.target instanceof Element && event.target.closest('summary')?.parentElement;
        if (!(details instanceof HTMLDetailsElement) || details.closest('.top')) return;
        details.classList.toggle('reveal', event.detail > 0 && !details.open);
    }, true);

    const theme = header.querySelector<HTMLDetailsElement>('#theme');
    if (theme) initTheme(theme);
    const terms = header.querySelector<HTMLDetailsElement>('#terms');
    if (terms) initTermMenu(terms, header.dataset.page);
    initSearch(header);
    if (header.dataset.page === 'not-found') void initNotFoundProfile();
    for (const menu of menus) dismissPanel(menu);
}
