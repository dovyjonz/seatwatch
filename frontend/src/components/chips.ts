import '../ui/components.css';

type Chip = {
    text: string;
    className: string;
    strike?: string;
};

export function renderChips(chips: readonly Chip[], { moreHref }: { moreHref?: string } = {}) {
    const group = document.createElement('span');
    group.className = 'chips';

    // eventText supplies the display order, overflow chip, and all wording.
    for (const { text, className, strike } of chips) {
        const item = document.createElement('span');
        const more = moreHref && /^\+[\d,]+ more$/.test(text);
        const chip = more ? document.createElement('a') : document.createElement('span');
        if (chip instanceof HTMLAnchorElement) chip.href = moreHref;
        chip.className = `chg ${className}`;
        const was = strike ? text.indexOf(` · was ${strike}`) : -1;
        chip.textContent = (was < 0 ? text : text.slice(0, was)).replaceAll(' · ', ', ');
        item.append(chip);
        if (was >= 0) {
            const suffix = document.createElement('span');
            suffix.className = 'was';
            const old = document.createElement('s');
            old.textContent = strike;
            suffix.append(', was ', old, text.slice(was + ' · was '.length + strike.length).replaceAll(' · ', ', '));
            item.append(suffix);
        }
        group.append(item);
    }
    return group;
}
