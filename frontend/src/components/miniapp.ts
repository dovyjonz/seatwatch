import { createMiniAppRequest, errorMessage, isTelegramLaunch, normalizeApiUrl } from '../model/miniappApi.mjs';
import {
    consumeMiniAppNavigation, markMiniAppNavigation, readMiniAppSession, saveMiniAppSession,
} from '../model/miniappSession.mjs';
import { createWatchStore } from '../model/watchStore.mjs';
import { readProfile, saveProfile, type Profile } from '../model/profile.mjs';
import { applyTheme } from './theme';
import { connectedBrowser, showOffline } from './telegramConnect';
import { renderWatchToggle } from './watchToggle';

type WebApp = {
    initData: string;
    colorScheme: 'light' | 'dark';
    ready(): void;
    expand(): void;
    disableVerticalSwipes?(): void;
    onEvent(event: 'themeChanged', callback: () => void): void;
    setHeaderColor?(color: string): void;
    setBackgroundColor?(color: string): void;
    BackButton?: { show(): void; hide(): void; onClick(callback: () => void): void };
};

const TELEGRAM_SCRIPT = 'https://telegram.org/js/telegram-web-app.js';

function loadTelegramScript(): Promise<void> {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = TELEGRAM_SCRIPT;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Telegram script failed to load'));
        document.head.append(script);
    });
}

function trackMiniAppNavigation() {
    if (consumeMiniAppNavigation(location)) {
        history.replaceState({ ...history.state, seatwatchMiniAppBack: true }, '');
    }
    document.addEventListener('click', event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
        if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
        markMiniAppNavigation(new URL(link.href));
    });
    document.addEventListener('submit', event => {
        if (event.defaultPrevented || !(event.target instanceof HTMLFormElement)) return;
        const form = event.target;
        if (form.method !== 'get' || (form.target && form.target !== '_self')) return;
        const destination = new URL(form.action);
        destination.search = new URLSearchParams([...new FormData(form, event.submitter)]
            .map(([key, value]) => [key, String(value)])).toString();
        markMiniAppNavigation(destination);
    });
}

function startMiniApp(showBack: boolean) {
    const apiUrl = normalizeApiUrl(
        document.querySelector<HTMLMetaElement>('meta[name="miniapp-api"]')?.content,
    );
    const launchHash = location.hash;
    const session = readMiniAppSession(launchHash);
    if (!apiUrl || !session) return undefined;
    trackMiniAppNavigation();
    const canGoBack = showBack && history.state?.seatwatchMiniAppBack === true;

    const root = document.documentElement;
    root.dataset.frame = 'mini';
    if (session.colorScheme) applyTheme(session.colorScheme);
    const chrome = loadTelegramScript().then(() => {
        const webApp = (window as Window & { Telegram?: { WebApp: WebApp } }).Telegram?.WebApp;
        if (!webApp) return;
        if (isTelegramLaunch(launchHash) && webApp.initData) session.initData = webApp.initData;

        function applyTelegramTheme() {
            applyTheme(webApp.colorScheme);
            session.colorScheme = webApp.colorScheme;
            saveMiniAppSession(session);
            // Telegram's chrome accepts hex. Match the frame tokens in tokens.css.
            const paper = webApp.colorScheme === 'dark' ? '#212121' : '#ffffff';
            webApp.setHeaderColor?.(paper);
            webApp.setBackgroundColor?.(paper);
        }

        function applyBackButton() {
            if (canGoBack) webApp.BackButton?.show();
            else webApp.BackButton?.hide();
        }

        webApp.ready();
        webApp.expand();
        // Scrolling up from the top would otherwise close the app. Swiping the header still does.
        webApp.disableVerticalSwipes?.();
        applyTelegramTheme();
        applyBackButton();
        if (canGoBack) webApp.BackButton?.onClick(() => history.back());
        webApp.onEvent('themeChanged', applyTelegramTheme);
        window.addEventListener('pageshow', event => {
            if (!event.persisted) return;
            applyTelegramTheme();
            applyBackButton();
        });
    }).catch(() => {
        // The signed launch data can still authenticate while Telegram chrome is unavailable.
    });
    const request = createMiniAppRequest(apiUrl, session);
    return async (...args: Parameters<typeof request>) => {
        await chrome;
        return request(...args);
    };
}

export function startWatchPage(showBack = false) {
    const miniApp = startMiniApp(showBack);
    const connected = miniApp ? null : connectedBrowser();
    const request = miniApp ?? connected?.request;
    let store: ReturnType<typeof createWatchStore>;
    window.addEventListener('pageshow', event => {
        if (event.persisted) void store?.refresh();
    });
    function watchForTerm(summary: Parameters<typeof createWatchStore>[0]) {
        store = createWatchStore(summary, {
            request,
            saved: connected?.saved,
            reportError(message) {
                document.getElementById('status').textContent = message;
            },
        });
        if (connected) store.subscribe(() => showOffline(store));
        return store;
    }
    let saved: { profile: Profile | null };
    const profileApi = request && {
        loadNow: Boolean(connected),
        async load(): Promise<Profile | null> {
            const previousSave = saved;
            const { profile } = await request('GET', '/profile');
            if (previousSave !== saved) return saved.profile;
            saveProfile(profile);
            return profile;
        },
        async save(next: Profile | null): Promise<Profile | null> {
            const { profile } = await request('PUT', '/profile', next);
            saved = { profile };
            saveProfile(profile);
            void store?.refresh();
            return profile;
        },
    };
    async function loadProfile() {
        // A connected page never waits for the bot: it starts from the saved profile.
        if (!profileApi || connected) return readProfile();
        try {
            return await profileApi.load();
        } catch (failure) {
            document.getElementById('status').textContent = failure instanceof Error ? failure.message
                : errorMessage(undefined, '/profile', 'GET');
            return null;
        }
    }
    return { watchForTerm, loadProfile, profileApi };
}

export function renderPageWatchToggle(store: ReturnType<typeof createWatchStore>, code: string, signal?: AbortSignal, section?: string) {
    const toggle = renderWatchToggle(store, code, signal, section);
    if (store.kind === 'telegram') {
        const update = () => { toggle.hidden = !store.canWatch(code); };
        const unsubscribe = store.subscribe(update);
        if (signal?.aborted) unsubscribe();
        else signal?.addEventListener('abort', unsubscribe, { once: true });
        update();
    }
    return toggle;
}
