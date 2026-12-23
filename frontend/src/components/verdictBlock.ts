import { chevron, textButton } from './controls';
import { renderKitTag, type TagTone } from './tags';

type VerdictDetail = { label: string; content: Node };

export function renderVerdictBlock({
    verdict, tone, time, caption, details,
}: {
    verdict: string; tone?: TagTone; time?: HTMLTimeElement; caption?: string | Node; details?: readonly VerdictDetail[];
}) {
    const block = document.createElement('section');
    block.className = 'verdict';
    const heading = document.createElement('h2');
    heading.className = 'verdict-word';
    heading.append(renderKitTag(verdict, tone));
    block.append(heading);
    if (time) {
        time.classList.add('verdict-time');
        block.append(time);
    }
    if (caption) {
        const note = document.createElement('p');
        note.className = 'meta';
        note.append(caption);
        block.append(note);
    }
    if (details?.length) {
        const tabs = document.createElement('div');
        tabs.className = 'cluster links';
        // Grouped, so a command placed before them wraps apart from them instead of splitting them.
        const group = document.createElement('div');
        group.className = 'cluster';
        const body = document.createElement('div');
        body.className = 'verdict-detail';
        const id = `verdict-details-${++verdictCount}`;
        body.id = id;
        body.hidden = true;
        const controls = details.map(({ label, content }) => {
            const control = textButton(label, 'tbtn hit');
            control.append(chevron());
            control.setAttribute('aria-expanded', 'false');
            control.setAttribute('aria-controls', id);
            control.addEventListener('click', event => {
                const wasOpen = control.getAttribute('aria-expanded') === 'true';
                for (const sibling of controls) sibling.setAttribute('aria-expanded', 'false');
                body.classList.toggle('reveal', !wasOpen && event.detail > 0);
                body.hidden = wasOpen;
                if (!wasOpen) {
                    control.setAttribute('aria-expanded', 'true');
                    body.replaceChildren(content);
                }
            });
            group.append(control);
            return control;
        });
        tabs.append(group);
        block.append(tabs, body);
    }
    return block;
}

let verdictCount = 0;
