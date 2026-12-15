export type TagTone = 'open' | 'risky' | 'full';

export function renderKitTag(text: string, tone?: TagTone) {
    const tag = document.createElement('span');
    tag.textContent = text;
    tag.className = 'kit-tag';
    if (tone) {
        tag.dataset.tone = tone;
        tag.dataset.status = '';
    }
    return tag;
}
