import { loadPriorities, loadPrioritiesForTerm, type loadSemesterManifest } from '../manifestData.mjs';
import { errorMessage } from '../miniappApi.mjs';
import { compareSemesters } from '../model/format.mjs';
import { profileLabel, saveProfile, type Profile } from '../model/profile.mjs';
import { semesterToSlug } from '../urlSlugs.mjs';

type Loaded = Awaited<ReturnType<typeof loadSemesterManifest>>;
type Priorities = Awaited<ReturnType<typeof loadPriorities>>;
type HandbookChoice = { year: string; program: string };
type HandbookBrowser = {
    programs: Record<string, string[]>;
    selected: HandbookChoice | null;
    onSelect(choice: HandbookChoice | null): void;
};

export async function loadRegistrationData(loaded: Loaded, signal?: AbortSignal) {
    const priorities = await loadPriorities(loaded.manifest, loaded.manifestUrl, { signal }).catch(() => null);
    const terms = [...document.querySelectorAll<HTMLAnchorElement>('.site-term a')]
        .map(link => link.textContent)
        .sort((a, b) => compareSemesters(b, a));
    for (const term of terms) {
        if (signal?.aborted) break;
        const candidate: Priorities = term === loaded.summary.semester ? priorities
            : await loadPrioritiesForTerm(`/data/${semesterToSlug(term)}/manifest.json`, { signal }).catch(() => null);
        if (candidate) return { priorities, programs: candidate.programs as Record<string, string[]> };
    }
    return { priorities, programs: priorities?.programs as Record<string, string[]> ?? null };
}

function button(label: string, className: string) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className;
    node.textContent = label;
    return node;
}

export function createProfileControl(
    programs: Record<string, string[]>, initial: Profile | null, onChange: (profile: Profile | null) => void,
    api?: { load(): Promise<Profile | null>; save(profile: Profile | null): Promise<Profile | null> },
    signal?: AbortSignal,
) {
    let profile = initial;
    let year = profile?.year ?? null;
    let saving = false;
    let opener: HTMLElement;
    let stripButton: HTMLButtonElement;
    let handbook: HandbookBrowser | null = null;
    const dialog = document.createElement('dialog');
    dialog.className = 'profile-dialog';
    dialog.setAttribute('aria-labelledby', 'profile-title');

    const form = document.createElement('form');
    form.method = 'dialog';
    const title = document.createElement('h2');
    title.id = 'profile-title';
    title.textContent = 'Your year and major';
    const years = document.createElement('fieldset');
    years.className = 'seg profile-years';
    const legend = document.createElement('legend');
    legend.className = 'lab';
    legend.textContent = 'Year';
    years.append(legend);
    const options = [1, 2, 3, 4, 5].map(value => {
        const control = button(value === 5 ? 'Y5+' : `Y${value}`, 'btn');
        control.addEventListener('click', () => {
            year = value;
            sync();
        });
        years.append(control);
        return control;
    });

    const label = document.createElement('label');
    label.className = 'field';
    const majorLabel = document.createElement('span');
    majorLabel.className = 'lab';
    majorLabel.textContent = 'Major';
    const major = document.createElement('select');
    major.className = 'input';
    major.required = true;
    major.append(new Option('Select your major', ''));
    const choice = (school: string, name: string | null) => JSON.stringify([school, name]);
    for (const [school, majors] of Object.entries(programs)) {
        const group = document.createElement('optgroup');
        group.label = school;
        for (const name of majors.filter(name => name.toLowerCase() !== 'undeclared')) {
            group.append(new Option(name, choice(school, name)));
        }
        group.append(new Option('Undeclared', choice(school, null)));
        major.append(group);
    }
    label.append(majorLabel, major);

    const note = document.createElement('p');
    note.className = 'caption mute';
    const noteText = 'Used for your slot per course and the handbook tags. '
        + (api ? 'Saved to your Telegram bot profile.' : 'Saved in this browser.');
    const profileOptions = [...major.children];
    const entryField = document.createElement('label');
    entryField.className = 'field';
    entryField.hidden = true;
    const entryLabel = document.createElement('span');
    entryLabel.className = 'lab';
    entryLabel.textContent = 'Entry year';
    const entryYear = document.createElement('select');
    entryYear.className = 'input';
    entryField.append(entryLabel, entryYear);
    note.textContent = noteText;
    if (api) note.setAttribute('role', 'status');
    const actions = document.createElement('div');
    actions.className = 'profile-actions';
    const save = button('Save', 'btn');
    save.type = 'submit';
    const clear = button('Clear', 'profile-link');
    const cancel = button('Cancel', 'profile-link');
    actions.append(save, clear, cancel);

    function sync() {
        options.forEach((option, i) => {
            option.setAttribute('aria-pressed', String(i + 1 === Math.min(year ?? 0, 5)));
            option.disabled = saving;
        });
        major.disabled = clear.disabled = cancel.disabled = saving;
        save.disabled = saving || (!handbook && !year) || !major.value;
        clear.hidden = handbook ? !handbook.selected : !profile;
    }

    function updateProfile(next: Profile | null) {
        profile = next;
        stripButton.textContent = profileLabel(profile);
        onChange(next);
    }
    async function apply(next: Profile | null) {
        if (saving) return;
        if (api) {
            const submitter = next ? save : clear;
            saving = true;
            note.textContent = 'Saving…';
            sync();
            try {
                next = await api.save(next);
            } catch (failure) {
                note.textContent = failure instanceof Error ? failure.message : errorMessage(undefined, '/profile', 'PUT');
                return;
            } finally {
                saving = false;
                sync();
                submitter.focus();
            }
        } else {
            saveProfile(next);
        }
        dialog.close();
        updateProfile(next);
    }
    major.addEventListener('change', sync);
    function selectHandbookYear(program = '') {
        major.replaceChildren(
            new Option('Select a program', ''),
            ...handbook.programs[entryYear.value].map(name => new Option(name, name)),
        );
        major.value = program;
        if (!major.value) major.selectedIndex = 0;
        sync();
    }
    entryYear.addEventListener('change', () => selectHandbookYear(major.value));
    clear.addEventListener('click', () => {
        if (handbook) {
            dialog.close();
            handbook.onSelect(null);
        } else void apply(null);
    });
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (save.disabled) return;
        if (handbook) {
            dialog.close();
            handbook.onSelect({ year: entryYear.value, program: major.value });
            return;
        }
        const [school, name, undeclared = name === null] = JSON.parse(major.value);
        void apply({ year, school, major: name, undeclared });
    });
    dialog.addEventListener('cancel', event => {
        if (saving) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
        (opener.isConnected ? opener : stripButton).focus({ preventScroll: true });
    });
    form.append(title, years, entryField, label, note, actions);
    dialog.append(form);

    function open(control: HTMLElement, browsing: HandbookBrowser | null = null) {
        opener = control;
        handbook = browsing;
        title.textContent = browsing ? 'Browse another program' : 'Your year and major';
        majorLabel.textContent = browsing ? 'Program' : 'Major';
        years.hidden = Boolean(browsing);
        entryField.hidden = !browsing;
        note.textContent = browsing ? 'Changes apply to the Counts as filter.' : noteText;
        save.textContent = browsing ? 'Apply' : 'Save';
        clear.textContent = browsing ? 'Use my profile' : 'Clear';
        if (browsing) {
            const years = Object.keys(browsing.programs).sort((a, b) => Number(b) - Number(a));
            entryYear.replaceChildren(...years.map(year => new Option(year, year)));
            if (browsing.selected) entryYear.value = browsing.selected.year;
            selectHandbookYear(browsing.selected?.program);
        } else {
            major.replaceChildren(...profileOptions);
            year = profile?.year ?? null;
            major.value = profile ? choice(profile.school, profile.major) : '';
            if (api && profile && (!major.value || !profile.major && !profile.undeclared)) {
                const option = new Option(profile.major ?? profile.school ?? 'No school or major',
                    JSON.stringify([profile.school, profile.major, profile.undeclared]));
                major.append(option);
                major.value = option.value;
            }
            sync();
        }
        dialog.showModal();
        (browsing ? entryYear : options[Math.min(year ?? 1, 5) - 1]).focus();
    }

    function trigger() {
        const control = button(profileLabel(profile), 'profile-link');
        control.setAttribute('aria-haspopup', 'dialog');
        control.addEventListener('click', () => open(control));
        return control;
    }

    stripButton = trigger();
    if (api) {
        window.addEventListener('pageshow', async event => {
            if (!event.persisted || dialog.open) return;
            try {
                const next = await api.load();
                if (!signal?.aborted && !saving && JSON.stringify(next) !== JSON.stringify(profile)) updateProfile(next);
            } catch (failure) {
                if (!signal?.aborted) document.getElementById('status').textContent = failure instanceof Error
                    ? failure.message : errorMessage(undefined, '/profile', 'GET');
            }
        }, { signal });
    }
    return { dialog, stripButton, trigger, open };
}
