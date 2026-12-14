import { chevron, textButton } from './controls';

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
}

export function section(id: string, title: string, controls?: HTMLElement) {
    const root = element('section', '', 'section');
    root.id = id;
    const heading = element('h2', title);
    heading.id = `${id}-title`;
    root.setAttribute('aria-labelledby', heading.id);
    const head = element('div', '', 'shead');
    head.append(heading);
    if (controls) head.append(controls);
    root.append(head);
    return root;
}

export function disclosure(label: string, content: HTMLElement, className = '') {
    const details = element('details', '', className);
    const summary = element('summary', label, 'tbtn hit');
    summary.append(chevron());
    details.append(summary, content);
    return details;
}

export function revealOnPointer(node: HTMLElement, event: MouseEvent) {
    for (const animation of node.getAnimations()) animation.cancel();
    if (event.detail === 0 || !matchMedia('(prefers-reduced-motion: no-preference) and (forced-colors: none)').matches) return;
    node.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 160, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
}

export function bindCourseDisclosures(root: HTMLElement) {
    root.addEventListener('click', event => {
        const summary = (event.target as Element).closest('summary');
        const content = summary?.nextElementSibling;
        if (!(summary?.parentElement instanceof HTMLDetailsElement) || !(content instanceof HTMLElement)) return;
        if (summary.parentElement.open) {
            for (const animation of content.getAnimations()) animation.cancel();
        } else revealOnPointer(content, event);
    });
}

export function tabs<T extends string>(name: string, panel: HTMLElement, options: [T, string][],
    initial: T, change: (key: T) => void) {
    const group = element('div', '', 'cluster section-tabs');
    group.setAttribute('role', 'tablist');
    group.setAttribute('aria-label', name);
    let selected = initial;
    const buttons = options.map(([key, label]) => {
        const tab = textButton('', 'tab hit');
        const labelNode = element('span', '', 'tab-label');
        labelNode.dataset.label = label;
        labelNode.append(element('span', label));
        tab.append(labelNode);
        tab.id = `${panel.id}-${key}`;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-controls', panel.id);
        tab.addEventListener('click', () => {
            if (key === selected) return;
            selected = key;
            update();
            change(key);
        });
        return tab;
    });
    function update() {
        buttons.forEach((tab, index) => {
            const active = options[index][0] === selected;
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
            if (active) panel.setAttribute('aria-labelledby', tab.id);
        });
    }
    group.addEventListener('keydown', event => {
        const index = buttons.findIndex(button => button === event.target);
        if (index < 0) return;
        const next = {
            ArrowLeft: (index + buttons.length - 1) % buttons.length, ArrowRight: (index + 1) % buttons.length,
            Home: 0, End: buttons.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        buttons[next].focus();
        buttons[next].click();
    });
    panel.setAttribute('role', 'tabpanel');
    update();
    group.append(...buttons);
    return group;
}
