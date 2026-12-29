import { loadHandbookTags, loadPriorities, loadPrioritiesForTerm, type loadSemesterManifest } from '../model/manifestData.mjs';
import { errorMessage } from '../model/miniappApi.mjs';
import { derivedEntryYear, profileLabel, saveProfile, type Profile } from '../model/profile.mjs';
import { selectControl, textButton } from './controls';
import { currentTerm, publishedTerms } from './header';

type Loaded = Awaited<ReturnType<typeof loadSemesterManifest>>;
type HandbookChoice = { year: string; program: string };
type HandbookBrowser = {
    programs: Record<string, string[]>;
    selected: HandbookChoice | null;
    onSelect(choice: HandbookChoice | null): void;
};

export async function loadRegistrationData(loaded: Loaded, signal?: AbortSignal) {
    const priorities = await loadPriorities(loaded.manifest, loaded.manifestUrl, { signal }).catch(() => null);
    const terms = publishedTerms().reverse();
    const latest = terms[0];
    const handbook = latest && latest.label !== loaded.summary.semester
        ? null : await loadHandbookTags(loaded.manifest, loaded.manifestUrl, { signal }).catch(() => null);
    const entryYears = Object.keys(handbook?.programs ?? {}).map(Number);
    for (const { slug, label } of terms) {
        if (signal?.aborted) break;
        const candidate = label === loaded.summary.semester ? priorities
            : await loadPrioritiesForTerm(`/data/${slug}/manifest.json`, { signal }).catch(() => null);
        if (candidate) return { priorities, programs: candidate.programs as Record<string, string[]>, entryYears };
    }
    return { priorities, programs: priorities?.programs as Record<string, string[]> ?? null, entryYears };
}

function profileField(label: string, select: HTMLSelectElement, id: string) {
    const field = document.createElement('div');
    field.className = 'profile-field';
    const name = document.createElement('label');
    name.className = 'muted';
    name.textContent = label;
    name.htmlFor = select.id = id;
    field.append(name, selectControl(select));
    return { field, name };
}

export function createProfileControl(
    programs: Record<string, string[]>, initial: Profile | null, onChange: (profile: Profile | null) => void,
    api?: { load(): Promise<Profile | null>; save(profile: Profile | null): Promise<Profile | null>;
        /** The first profile was the saved copy, so ask for the current one. */ loadNow?: boolean },
    signal?: AbortSignal,
    entryYears: number[] = [],
) {
    const menu = document.querySelector<HTMLDetailsElement>('#profile');
    const trigger = menu.querySelector('summary');
    const body = menu.querySelector('.profile-body');
    const browser = document.createElement('dialog');
    browser.className = 'profile-browse';
    browser.setAttribute('aria-labelledby', 'handbook-browser-title');
    document.body.append(browser);
    signal?.addEventListener('abort', () => browser.remove(), { once: true });

    let profile = initial;
    let savePending = false;
    let opener: HTMLElement = trigger;
    let handbook: HandbookBrowser | null = null;
    let override: number | undefined;

    const form = document.createElement('form');
    form.className = 'profile-form';
    const title = document.createElement('h2');
    title.id = 'handbook-browser-title';
    title.textContent = 'Browse another program';
    const year = document.createElement('select');
    year.append(...[1, 2, 3, 4, 5].map(value => new Option(`Year ${value}${value === 5 ? '+' : ''}`, String(value))));
    const years = profileField('Year', year, 'profile-year').field;

    const major = document.createElement('select');
    major.required = true;
    const majorField = profileField('Major', major, 'profile-major');
    const choice = (school: string, name: string | null, undeclared = name === null) => JSON.stringify([school, name, undeclared]);
    const profileOptions: (HTMLOptionElement | HTMLOptGroupElement)[] = [new Option('Select your major', '')];
    for (const [school, majors] of Object.entries(programs)) {
        const group = document.createElement('optgroup');
        group.label = school;
        for (const name of majors.filter(name => name.toLowerCase() !== 'undeclared')) {
            group.append(new Option(name, choice(school, name)));
        }
        group.append(new Option('Undeclared', choice(school, null)));
        profileOptions.push(group);
    }

    const entry = document.createElement('select');
    const entryField = profileField('Entry year', entry, 'profile-entry-year').field;
    const entrySummary = document.createElement('div');
    entrySummary.className = 'cluster entry-year-summary';
    const entryLabel = document.createElement('span');
    entryLabel.className = 'meta';
    entryLabel.setAttribute('role', 'status');
    const editEntry = textButton('Change');
    const resetEntry = textButton('Use calculated year');
    entrySummary.append(entryLabel, editEntry, resetEntry);
    const term = currentTerm()?.label ?? document.body.dataset.semester;
    const academicYear = derivedEntryYear(term, 1);
    const choices = [...entryYears, ...Array.from({ length: 10 }, (_, index) => academicYear - index)];

    const note = document.createElement('p');
    note.className = 'meta';
    note.setAttribute('role', 'status');
    const noteText = 'Sets your slot in each course and the handbook tags. '
        + (api ? 'Saved to your Telegram bot profile.' : 'Saved in this browser.');
    const actions = document.createElement('div');
    actions.className = 'cluster profile-actions';
    const save = textButton('Save profile');
    save.type = 'submit';
    const clear = textButton('Clear');
    const cancel = textButton('Cancel');
    actions.append(save, clear, cancel);
    form.append(title, years, majorField.field, entrySummary, entryField, note, actions);

    function sync() {
        const busy = savePending;
        save.disabled = busy || !major.value;
        year.disabled = major.disabled = entry.disabled = clear.disabled = cancel.disabled =
            editEntry.disabled = resetEntry.disabled = busy;
        if (busy) menu.setAttribute('aria-busy', 'true');
        else menu.removeAttribute('aria-busy');
        clear.hidden = handbook ? !handbook.selected : !profile;
    }

    function updateEntry() {
        const selectedYear = Number(year.value);
        const yearLabel = selectedYear === 5 ? 'Y5+' : `Y${selectedYear}`;
        entrySummary.hidden = !major.value || JSON.parse(major.value)[2];
        entryLabel.textContent = override === undefined
            ? `Entry year ${derivedEntryYear(term, selectedYear)}, from ${yearLabel}`
            : `Entry year ${override}, saved with your profile`;
        resetEntry.textContent = `Use ${yearLabel}’s`;
        resetEntry.hidden = override === undefined;
        editEntry.hidden = override !== undefined;
        entryField.hidden = true;
        sync();
    }

    function showSummary() {
        const label = document.createElement('p');
        if (profile) {
            const [year, ...words] = profileLabel(profile).split(', ');
            const programme = words.join(', ');
            if (programme) {
                const major = document.createElement('strong');
                major.textContent = programme;
                label.append(major, document.createElement('br'));
            }
            label.append(`Year ${year.slice(1)}`);
        } else label.textContent = 'Set a profile to see your slot.';
        const edit = textButton(profile ? 'Edit profile' : 'Set profile');
        edit.addEventListener('click', () => open(edit));
        body.replaceChildren(label, edit);
    }

    function close() {
        if (handbook) browser.close();
        else {
            menu.open = false;
            showSummary();
            (opener.isConnected && !menu.contains(opener) ? opener : trigger).focus({ preventScroll: true });
        }
    }

    async function apply(next: Profile | null) {
        if (savePending) return;
        if (api) {
            const submitter = next ? save : clear;
            savePending = true;
            note.textContent = 'Saving…';
            sync();
            try {
                next = await api.save(next);
            } catch (failure) {
                note.textContent = failure instanceof Error ? failure.message : errorMessage(undefined, '/profile', 'PUT');
                return;
            } finally {
                savePending = false;
                sync();
                submitter.focus();
            }
        } else {
            saveProfile(next);
        }
        profile = next;
        close();
        onChange(next);
    }

    function selectHandbookYear(program = '') {
        major.replaceChildren(new Option('Select a program', ''),
            ...handbook.programs[entry.value].map(name => new Option(name, name)));
        major.value = program;
        if (!major.value) major.selectedIndex = 0;
        sync();
    }

    editEntry.addEventListener('click', () => {
        entry.value = '';
        entryField.hidden = false;
        entry.focus();
    });
    resetEntry.addEventListener('click', () => {
        override = undefined;
        updateEntry();
        editEntry.focus();
    });
    year.addEventListener('change', updateEntry);
    major.addEventListener('change', () => handbook ? sync() : updateEntry());
    entry.addEventListener('change', () => {
        if (handbook) selectHandbookYear(major.value);
        else {
            override = Number(entry.value);
            updateEntry();
            resetEntry.focus();
        }
    });
    clear.addEventListener('click', () => {
        if (handbook) {
            close();
            handbook.onSelect(null);
        } else void apply(null);
    });
    cancel.addEventListener('click', close);
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (save.disabled) return;
        if (handbook) {
            close();
            handbook.onSelect({ year: entry.value, program: major.value });
            return;
        }
        const [school, name, undeclared] = JSON.parse(major.value);
        const selectedYear = Number(year.value);
        void apply({
            year: selectedYear === 5 && profile?.year === 6 ? 6 : selectedYear,
            school, major: name, undeclared,
            ...(name ? { entryYear: override ?? derivedEntryYear(term, selectedYear) } : {}),
        });
    });
    browser.addEventListener('close', () => {
        (opener.isConnected ? opener : trigger).focus({ preventScroll: true });
    });
    trigger.addEventListener('click', event => {
        if (savePending) event.preventDefault();
        else if (!menu.open) showSummary();
    }, { signal });

    function open(control: HTMLElement, browsing: HandbookBrowser | null = null) {
        opener = control;
        handbook = browsing;
        title.hidden = !browsing;
        majorField.name.textContent = browsing ? 'Program' : 'Major';
        years.hidden = Boolean(browsing);
        entryField.hidden = !browsing;
        entrySummary.hidden = Boolean(browsing);
        note.textContent = browsing ? 'Changes apply to the Counts as filter.' : noteText;
        save.textContent = browsing ? 'Apply' : 'Save profile';
        clear.textContent = browsing ? 'Use my profile' : 'Clear';
        if (browsing) {
            const choices = Object.keys(browsing.programs).sort((a, b) => Number(b) - Number(a));
            entry.replaceChildren(...choices.map(value => new Option(value, value)));
            if (browsing.selected) entry.value = browsing.selected.year;
            selectHandbookYear(browsing.selected?.program);
            browser.append(form);
            browser.showModal();
            entry.focus();
        } else {
            major.replaceChildren(...profileOptions);
            year.value = String(Math.min(profile?.year ?? 3, 5));
            major.value = profile ? choice(profile.school, profile.major, profile.undeclared) : '';
            if (profile && !major.value) {
                const option = new Option(profile.major ?? profile.school ?? 'No school or major',
                    choice(profile.school, profile.major, profile.undeclared));
                major.append(option);
                major.value = option.value;
            }
            override = profile?.entryYear === derivedEntryYear(term, Number(year.value)) ? undefined : profile?.entryYear;
            const years = [...new Set([...choices, ...(override === undefined ? [] : [override])])].sort((a, b) => b - a);
            const placeholder = new Option('Select entry year', '');
            placeholder.disabled = true;
            entry.replaceChildren(placeholder, ...years.map(value => new Option(String(value), String(value))));
            updateEntry();
            body.replaceChildren(form);
            menu.open = true;
            year.focus();
        }
    }

    showSummary();
    if (api) {
        const reload = async () => {
            try {
                const next = await api.load();
                // Don't replace a form someone is filling in. The next page shows the new profile.
                if (!signal?.aborted && !savePending && !form.isConnected && JSON.stringify(next) !== JSON.stringify(profile)) {
                    profile = next;
                    showSummary();
                    onChange(next);
                }
            } catch (failure) {
                if (!signal?.aborted) document.getElementById('status').textContent = failure instanceof Error
                    ? failure.message : errorMessage(undefined, '/profile', 'GET');
            }
        };
        window.addEventListener('pageshow', event => {
            if (event.persisted && !menu.open && !browser.open) void reload();
        }, { signal });
        if (api.loadNow) void reload();
    }
    function profileButton() {
        const button = textButton(profileLabel(profile));
        button.addEventListener('click', () => open(button));
        return button;
    }
    return { open, trigger: profileButton };
}
