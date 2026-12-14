import { changeKind, changeKinds, filterChanges, loadChangeKinds, saveChangeKinds } from '../model/changeFilter.mjs';
import { allChangesEntry } from '../model/eventText.mjs';
import { formatAstanaTime, formatDelta, formatNumber } from '../model/format.mjs';
import { netCourseSeatMovements } from '../model/seatMovement.mjs';
import { openSlotAt, recapMilestones, slotLabel, toInstant } from '../model/slots.mjs';
import { textButton } from './controls';
import { type Change, type CourseTerm, type SlotState, courseEventContext } from './courseData';
import { disclosure, element, section } from './courseMarkup';

type Entry = {
    sections: string[]; kind: string; text: string; time: string; when: string; slotIndex: number; strike?: string;
};

export function renderCourseChanges(code: string, term: CourseTerm, state: SlotState, changed: (visible: Change[]) => void) {
    const { detail, payload, summary } = term;
    const slots = recapMilestones(summary.milestones);
    const { context, eventIndex } = courseEventContext(code, term, state);
    const changes = payload.changes.filter((change: Change) => change.course === code)
        .map((change: Change) => ({ ...change, t: eventIndex.get(change.t) }));
    let kinds: string[] = loadChangeKinds(localStorage);
    const structural: Entry[] = changes.flatMap(change => {
        if (change.kind === 'filled') return [];
        const entry = allChangesEntry(change, context);
        if (!entry) return [];
        const when = context.timestamps[change.t];
        return [{ sections: [entry.section, change.related].filter(Boolean), kind: changeKind(change),
            text: entry.text, time: entry.time, when, strike: entry.strike,
            slotIndex: openSlotAt(slots, toInstant(when)) ?? -1 }];
    });
    const enrolled: Entry[] = state.termState === 'before' ? [] : netCourseSeatMovements({
        course: code, detail, timestamps: payload.timestamps, milestones: summary.milestones, asOf: summary.asOf,
    }).map(move => ({
        sections: [move.section], kind: move.kind,
        text: `${{ filled: 'Section filled', seatsTaken: 'Seats taken', seatsReleased: 'Seats released' }[move.kind]} (${formatDelta(move.seatsLeftDelta)})`,
        when: move.timestamp, time: formatAstanaTime(move.timestamp, state.now), slotIndex: move.slotIndex,
    }));
    const all = [...structural, ...enrolled].sort((a, b) => b.slotIndex - a.slotIndex || toInstant(b.when) - toInstant(a.when));
    const slotName = (index: number) => index < 0 ? 'Before P1' : slotLabel(slots[index]);
    const currentIndex = state.termState === 'before' ? -1
        : openSlotAt(slots, toInstant(summary.asOf)) ?? -1;
    const recent = new Set(all.filter(entry => entry.slotIndex === currentIndex).flatMap(({ sections }) => sections)).size;
    const removed = structural.filter(entry => entry.kind === 'sectionRemoved').length;
    const newProfessors = structural.filter(entry => entry.kind === 'newProfessor').length;
    const period = currentIndex < 0 ? 'before P1' : `in ${slotName(currentIndex)}`;
    const totals = [removed ? `${removed} removed` : '', newProfessors ? `${newProfessors} new professor${newProfessors === 1 ? '' : 's'}` : ''].filter(Boolean);
    const root = section('changes', 'Changes');
    const caption = element('p', `${recent ? `${formatNumber(recent)} section${recent === 1 ? '' : 's'} changed`
        : 'No changes'} ${period}.${totals.length ? ` ${totals.join(', ')}.` : ''}`, 'meta section-caption');
    const group = element('div', '', 'cluster change-filters');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Show changes');
    const body = element('div', '', 'change-log');
    body.id = 'change-log';
    body.tabIndex = -1;
    body.setAttribute('role', 'group');
    body.setAttribute('aria-label', 'All section changes');
    const log = element('div');
    body.append(group, log);
    const allChanges = disclosure('All changes', body, 'all-changes');
    allChanges.hidden = !all.length;
    root.append(caption, allChanges);
    const targets = new Map<string, HTMLElement>();
    const netSelections = new Set(['seatsTaken', 'seatsReleased']);
    const isSelected = (kind: string) => kind === 'seatsTaken' || kind === 'seatsReleased'
        ? netSelections.has(kind) : !kind || kinds.includes(kind);

    function update(reveal?: string) {
        targets.clear();
        const visible = all.filter(entry => isSelected(entry.kind) || (reveal && entry.sections.includes(reveal)));
        const groups = new Map<number, Entry[]>();
        for (const entry of visible) {
            const group = groups.get(entry.slotIndex) ?? [];
            group.push(entry);
            groups.set(entry.slotIndex, group);
        }
        const nodes = [];
        if (visible.length) nodes.push(element('p', 'Seat changes are totalled per slot, so a drop and a re-add in the same slot cancel out.', 'meta'));
        for (const [index, entries] of groups) {
            const label = slotName(index);
            const heading = element('h3', label);
            const list = element('ul', '', 'change-list');
            list.setAttribute('aria-label', label);
            const overflow = element('ul', '', 'change-list');
            const lines = entries.map(({ sections, text, time, when, strike }) => {
                const row = element('li');
                const code = element('span', sections[0]);
                const desc = element('span', text);
                const strikeStart = strike ? text.indexOf(`, was ${strike}`) : -1;
                if (strikeStart >= 0) desc.replaceChildren(text.slice(0, strikeStart + 6), element('s', strike),
                    text.slice(strikeStart + 6 + strike.length));
                for (const section of sections) {
                    if (targets.has(section)) continue;
                    targets.set(section, row);
                    if (section === sections[0]) {
                        const link = element('a', section, 'hit');
                        link.href = `#changes-${encodeURIComponent(section)}`;
                        link.setAttribute('aria-label', `Changes for ${section}`);
                        code.replaceChildren(link);
                    }
                    const anchor = row.id ? code.appendChild(element('span')) : row;
                    anchor.id = `changes-${section}`;
                    row.tabIndex = -1;
                }
                const stamp = element('time', time, 'meta');
                stamp.dateTime = when;
                row.append(code, desc, stamp);
                return row;
            });
            list.append(...lines.slice(0, 5));
            nodes.push(heading, list);
            if (lines.length > 5) {
                overflow.append(...lines.slice(5));
                nodes.push(disclosure(`${lines.length - 5} more in ${label}`, overflow, 'change-more'));
            }
        }
        if (!nodes.length) nodes.push(element('p', 'No section changes to show.'));
        log.replaceChildren(...nodes);
    }

    for (const [kind, label] of [...changeKinds, ['seatsTaken', 'Seats taken'], ['seatsReleased', 'Seats released']]) {
        const count = all.filter(entry => entry.kind === kind).length;
        if (!count) continue;
        const button = textButton(`${label} (${formatNumber(count)})`, 'tab hit');
        button.setAttribute('aria-pressed', String(isSelected(kind)));
        button.addEventListener('click', () => {
            const selected = isSelected(kind);
            if (kind === 'seatsTaken' || kind === 'seatsReleased') {
                if (selected) netSelections.delete(kind);
                else netSelections.add(kind);
            } else {
                kinds = selected ? kinds.filter(value => value !== kind) : [...kinds, kind];
                saveChangeKinds(localStorage, kinds);
            }
            button.setAttribute('aria-pressed', String(!selected));
            update();
            changed(filterChanges(changes, kinds));
        });
        group.append(button);
    }

    function revealFragment() {
        let key: string;
        try { key = decodeURIComponent(location.hash.slice(1)); } catch { return; }
        if (key !== 'changes' && !key.startsWith('changes-')) return;
        if (key.startsWith('changes-') && !targets.has(key.slice(8))) update(key.slice(8));
        const row = targets.get(key.slice(8));
        // A paired change can expose either section's anchor but focuses the whole row.
        const target = row ?? body;
        allChanges.hidden = false;
        allChanges.open = true;
        const more = row?.closest<HTMLDetailsElement>('details.change-more');
        if (more) more.open = true;
        target.scrollIntoView({ block: 'start' });
        target.focus({ preventScroll: true });
    }
    window.addEventListener('hashchange', revealFragment);
    root.addEventListener('click', event => {
        if ((event.target as Element).closest('a[href^="#changes-"]')?.getAttribute('href') === location.hash) revealFragment();
    });
    update();
    return { root, revealFragment, kinds: () => kinds, visible: () => filterChanges(changes, kinds) };
}
