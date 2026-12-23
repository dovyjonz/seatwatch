import { changeDay } from '../model/changeTime.mjs';
import { formatTime } from '../model/format.mjs';
import { decodeProfile, normalizeApiUrl } from '../model/miniappApi.mjs';
import { readProfile, saveProfile, type Profile } from '../model/profile.mjs';
import { readStoredString, writeStoredString } from '../model/safeStorage.mjs';
import {
    canSaveConnection, clearConnection, createConnectedRequest, loginOutcome, readConnection, saveConnection,
} from '../model/telegramConnection.mjs';
import { browserWatches, removeBrowserWatches, type SavedWatch } from '../model/watchStore.mjs';
import { textButton } from './controls';
import { element } from './sectionLayout';

type Choice = 'both' | 'telegram' | 'browser';
type Lists = { browser: string[]; telegram: string[] };
type Connected = {
    semester: string; watches: SavedWatch[]; missing: string[]; alerts: boolean; profile: Profile | null;
};

const NOTICE_KEY = 'seatwatch.telegram.notice';
const STORAGE_BLOCKED = 'This browser blocks saved data, so it can’t stay connected to Telegram.';
const CONNECT_FAILED = 'Couldn’t connect Telegram. Try again.';
// Longer than a page request: the bot also checks that it can write to the student.
const CONNECT_TIMEOUT = 20_000;

const meta = (name: string) => normalizeApiUrl(document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content);
const inTelegram = () => document.documentElement.dataset.frame === 'mini';

function showNotice(text: string, action?: HTMLElement) {
    const notice = document.getElementById('telegram-notice');
    if (!notice) return;
    notice.replaceChildren(text, ...(action ? [' ', action] : []));
    notice.hidden = !text;
}

/** Connecting and disconnecting change where every list comes from, so the page starts over. */
function restart(notice: string) {
    try {
        writeStoredString(NOTICE_KEY, notice, { storage: sessionStorage });
    } catch { /* The page still restarts, without the message. */ }
    location.reload();
}

function takeNotice() {
    try {
        const notice = readStoredString(NOTICE_KEY, '', { storage: sessionStorage });
        sessionStorage.removeItem(NOTICE_KEY);
        return notice;
    } catch {
        return '';
    }
}

/** This browser's connection to the bot, or null. Also finishes a login that just came back. */
export function connectedBrowser() {
    const connectUrl = meta('telegram-connect');
    const apiUrl = meta('miniapp-api');
    if (!connectUrl || !apiUrl) return null;
    const connection = readConnection();
    const restartIfChanged = () => {
        if (readConnection()?.id !== connection?.id) location.reload();
    };
    window.addEventListener('storage', restartIfChanged);
    window.addEventListener('pageshow', event => {
        if (event.persisted) restartIfChanged();
    });

    showNotice(takeNotice());
    const outcome = loginOutcome(location.hash);
    if (outcome) {
        history.replaceState(history.state, '', location.pathname + location.search);
        if (outcome === 'verified') void finishLogin(connectUrl);
        else showNotice(outcome === 'cancelled' ? 'Telegram isn’t connected. Your watches didn’t change.' : CONNECT_FAILED);
    }
    if (!connection) return null;
    return {
        saved: connection,
        request: createConnectedRequest(apiUrl, connection.id, () => {
            restart('Your Telegram connection ended. Connect again to see your watches.');
        }),
    };
}

/** Say that the list is a saved one, when it is from, and offer to load it again. */
export function showOffline(store: { offline: boolean; loadedAt: number; refresh(): unknown }) {
    const notice = document.getElementById('telegram-notice');
    if (!store.offline) {
        if (notice?.dataset.offline) {
            delete notice.dataset.offline;
            showNotice('');
        }
        return;
    }
    const retry = textButton('Try again');
    retry.addEventListener('click', async () => {
        retry.disabled = true;
        await store.refresh();
        if (retry.isConnected) retry.disabled = false;
    });
    const time = new Date(store.loadedAt).toISOString();
    showNotice(`Couldn’t load your watches from Telegram. Showing the list from ${changeDay(time)} ${formatTime(time)}. `
        + 'You can’t change watches until it loads.', retry);
    if (notice) notice.dataset.offline = 'true';
}

function chooseList({ browser, telegram }: Lists): Promise<Choice | null> {
    const dialog = document.createElement('dialog');
    dialog.className = 'profile-browse telegram-choice';
    dialog.setAttribute('aria-labelledby', 'telegram-choice-title');
    const form = document.createElement('form');
    form.method = 'dialog';
    const title = element('h2', 'Choose your watches');
    title.id = 'telegram-choice-title';
    const options = document.createElement('fieldset');
    options.setAttribute('aria-labelledby', title.id);
    const labels: [Choice, string][] = [
        ['both', 'Combine both'], ['telegram', 'Keep Telegram’s'], ['browser', 'Keep this browser’s'],
    ];
    for (const [value, text] of labels) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'choice';
        input.value = value;
        input.checked = input.autofocus = value === 'both';
        label.append(input, text);
        options.append(label);
    }
    const connect = textButton('Connect');
    connect.type = 'submit';
    connect.value = 'connect';
    const cancel = textButton('Cancel');
    cancel.addEventListener('click', () => dialog.close());
    const actions = element('div', '', 'cluster profile-actions');
    actions.append(connect, cancel);
    form.append(title, element('p', `This browser: ${browser.join(', ')}`), element('p', `Telegram: ${telegram.join(', ')}`), options, actions);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    return new Promise(resolve => {
        dialog.addEventListener('close', () => {
            const choice = options.querySelector<HTMLInputElement>('input:checked').value as Choice;
            dialog.remove();
            resolve(dialog.returnValue === 'connect' ? choice : null);
        }, { once: true });
    });
}

async function finishLogin(connectUrl: string) {
    async function send(choice?: Choice): Promise<Connected | { choose: Lists }> {
        const response = await fetch(connectUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ watches: browserWatches(), profile: readProfile(), choice }),
            cache: 'no-store',
            credentials: 'include',
            signal: AbortSignal.timeout(CONNECT_TIMEOUT),
        });
        if (!response.ok) throw new Error(`Connect failed: ${response.status}`);
        return response.json();
    }
    const drop = () => fetch(connectUrl, {
        method: 'DELETE', credentials: 'include', signal: AbortSignal.timeout(CONNECT_TIMEOUT),
    }).catch(() => undefined);
    if (!canSaveConnection()) {
        showNotice(STORAGE_BLOCKED);
        void drop();
        return;
    }
    showNotice('Connecting Telegram…');
    try {
        const hadProfile = Boolean(readProfile());
        let result = await send();
        if ('choose' in result) {
            const choice = await chooseList(result.choose);
            if (!choice) {
                showNotice('Telegram isn’t connected. Your watches didn’t change.');
                if (!readConnection()) void drop();
                return;
            }
            result = await send(choice);
        }
        if ('choose' in result) throw new Error('The bot asked twice');
        if (!saveConnection(crypto.randomUUID(), result)) {
            showNotice(STORAGE_BLOCKED);
            void drop();
            return;
        }
        removeBrowserWatches(result.semester);
        saveProfile(decodeProfile(result.profile) ?? null);
        restart([
            'Telegram is connected.',
            result.missing.length && `Skipped, not in ${result.semester}: ${result.missing.join(', ')}.`,
            hadProfile && !result.profile && 'Set your profile again: its major isn’t in the current list.',
            !result.alerts && 'The bot can’t message you yet. Open it in Telegram and select Start.',
        ].filter(Boolean).join(' '));
    } catch {
        showNotice(CONNECT_FAILED);
    }
}

async function disconnect(button: HTMLButtonElement, status: HTMLElement) {
    button.disabled = true;
    try {
        const response = await fetch(meta('telegram-connect'), {
            method: 'DELETE', credentials: 'include', signal: AbortSignal.timeout(CONNECT_TIMEOUT),
        });
        if (!response.ok) throw new Error(`Disconnect failed: ${response.status}`);
    } catch {
        button.disabled = false;
        // Beside the button: the notice may hold the offline message and its Try again.
        status.textContent = 'Couldn’t disconnect Telegram. Try again.';
        return;
    }
    clearConnection();
    restart('Telegram is disconnected. Your watches are still in the bot.');
}

/** Connect or disconnect, for the Watching heading, and the line that explains it. Null inside Telegram and where connecting is off. */
export function telegramControls() {
    const connectUrl = meta('telegram-connect');
    if (!connectUrl || inTelegram()) return null;
    const connected = readConnection();
    if (!connected && document.body.dataset.isLatest !== 'true') return null;
    const button = textButton(connected ? 'Disconnect Telegram' : 'Connect Telegram');
    const status = element('p', connected ? 'Connected to Telegram. The bot has the same watches.'
        : 'Get a message when seats open or run out, and keep the same watches in the bot.', 'meta telegram-status');
    status.setAttribute('role', 'status');
    button.addEventListener('click', () => {
        if (connected) void disconnect(button, status);
        else if (!canSaveConnection()) status.textContent = STORAGE_BLOCKED;
        else location.assign(`${connectUrl}/start?return=${encodeURIComponent(location.pathname + location.search)}`);
    });
    return { button, status };
}
