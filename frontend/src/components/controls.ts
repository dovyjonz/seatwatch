export function chevron() {
    const icon = document.createElement('span');
    icon.className = 'chevron';
    icon.setAttribute('aria-hidden', 'true');
    return icon;
}

export function textButton(label: string, className = 'tbtn hit action') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    return button;
}

export function selectControl(select: HTMLSelectElement) {
    const wrapper = document.createElement('span');
    wrapper.className = 'select';
    wrapper.append(select, chevron());
    return wrapper;
}
