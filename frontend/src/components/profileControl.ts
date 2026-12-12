import { loadPriorities, loadPrioritiesForTerm, type loadSemesterManifest } from '../manifestData.mjs';
import { compareSemesters } from '../model/format.mjs';
import { profileLabel, saveProfile, type Profile } from '../model/profile.mjs';
import { semesterToSlug } from '../urlSlugs.mjs';

type Loaded = Awaited<ReturnType<typeof loadSemesterManifest>>;
type Priorities = Awaited<ReturnType<typeof loadPriorities>>;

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
) {
    let profile = initial;
    let year = profile?.year ?? null;
    let opener: HTMLButtonElement;
    let stripButton: HTMLButtonElement;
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
    note.textContent = 'Used for your slot per course and the handbook tags. Saved in this browser.';
    const actions = document.createElement('div');
    actions.className = 'profile-actions';
    const save = button('Save', 'btn');
    save.type = 'submit';
    const clear = button('Clear', 'profile-link');
    const cancel = button('Cancel', 'profile-link');
    actions.append(save, clear, cancel);

    function sync() {
        options.forEach((option, i) => option.setAttribute('aria-pressed', String(i + 1 === year)));
        save.disabled = !year || !major.value;
        clear.hidden = !profile;
    }

    function apply(next: Profile | null) {
        profile = next;
        saveProfile(next);
        stripButton.textContent = profileLabel(profile);
        dialog.close();
        onChange(next);
    }
    major.addEventListener('change', sync);
    clear.addEventListener('click', () => apply(null));
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (save.disabled) return;
        const [school, name] = JSON.parse(major.value);
        apply({ year, school, major: name, undeclared: name === null });
    });
    dialog.addEventListener('close', () => {
        (opener.isConnected ? opener : stripButton).focus({ preventScroll: true });
    });
    form.append(title, years, label, note, actions);
    dialog.append(form);

    function trigger() {
        const control = button(profileLabel(profile), 'profile-link');
        control.setAttribute('aria-haspopup', 'dialog');
        control.addEventListener('click', () => {
            opener = control;
            year = profile?.year ?? null;
            major.value = profile ? choice(profile.school, profile.major) : '';
            sync();
            dialog.showModal();
            options[(year ?? 1) - 1].focus();
        });
        return control;
    }

    stripButton = trigger();
    return { dialog, stripButton, trigger };
}
