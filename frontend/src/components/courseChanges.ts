import { changeRange, changeRangeCaption } from '../model/changeTime.mjs';
import { changeKind, changeKinds, filterChanges } from '../model/changeFilter.mjs';
import { allChangesEntry } from '../model/eventText.mjs';
import { formatAstanaTime, formatDelta, formatNumber } from '../model/format.mjs';
import { netCourseSeatMovements } from '../model/seatMovement.mjs';
import { openSlotAt, recapMilestones, slotLabel, toInstant } from '../model/slots.mjs';
import { readStoredString, writeStoredString } from '../model/safeStorage.mjs';
import { tab } from './sectionLayout';
import { type Change, type CourseTerm, type SlotState, courseEventContext } from './courseData';
import { disclosure, element, section } from './courseMarkup';

const kindOptions = [...changeKinds, ['seatsTaken', 'Seats taken'], ['seatsReleased', 'Seats released']];
const preferenceKey = 'seatwatch.courseChangeKind';

type Entry = {
    sections: string[]; kind: string; text: string; time: string; when: string; slotIndex: number; strike?: string; previous?: string | null;
};

export function renderCourseChanges(code: string, term: CourseTerm, state: SlotState, changed: (visible: Change[]) => void) {
    const { detail, payload, summary } = term;
    const slots = recapMilestones(summary.milestones);
    const { context, eventIndex } = courseEventContext(code, term, state);
    const changes = payload.changes.filter((change: Change) => change.course === code)
        .map((change: Change) => ({ ...change, t: eventIndex.get(change.t) }));
    const structural: Entry[] = changes.flatMap(change => {
        if (change.kind === 'filled') return [];
        const entry = allChangesEntry(change, context);
        if (!entry) return [];
        const when = context.timestamps[change.t];
        return [{ sections: [entry.section, change.related].filter(Boolean), kind: changeKind(change),
            text: entry.text, time: entry.time, when, strike: entry.strike,
            previous: context.previousSeenAt[change.t],
            slotIndex: openSlotAt(slots, toInstant(when)) ?? -1 }];
    });
    const enrolled: Entry[] = state.termState === 'before' ? [] : netCourseSeatMovements({
        course: code, detail, timestamps: payload.timestamps, milestones: summary.milestones, asOf: summary.asOf,
    }).map(move => {
        const previous = payload.previousSeenAt[payload.timestamps.indexOf(move.timestamp)];
        return {
            sections: [move.section], kind: move.kind,
            text: `${{ filled: 'Section filled', seatsTaken: 'Seats taken', seatsReleased: 'Seats released' }[move.kind]} (${formatDelta(move.seatsLeftDelta)})`,
            when: move.timestamp, previous,
            time: changeRange(move.timestamp, previous) ?? formatAstanaTime(move.timestamp, state.now), slotIndex: move.slotIndex,
        };
    });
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
    group.setAttribute('aria-label', 'Change type');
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
    const availableKinds = kindOptions.filter(([kind]) => all.some(entry => entry.kind === kind));
    let selectedKind = readStoredString(preferenceKey, '', { allowed: availableKinds.map(([kind]) => kind) });
    const kinds = () => selectedKind ? [selectedKind] : changeKinds.map(([kind]) => kind);
    const visibleChanges = () => filterChanges(changes, kinds());

    function update(reveal?: string) {
        targets.clear();
        const visible = all.filter(entry => !selectedKind || entry.kind === selectedKind || (reveal && entry.sections.includes(reveal)));
        const groups = new Map<number, Entry[]>();
        for (const entry of visible) {
            const group = groups.get(entry.slotIndex) ?? [];
            group.push(entry);
            groups.set(entry.slotIndex, group);
        }
        const captions = new Set(visible.flatMap(({ when, previous }) => previous && changeRange(when, previous)
            ? [changeRangeCaption(when, previous)] : []));
        const nodes: HTMLElement[] = [...captions].map(text => element('p', text, 'meta'));
        if (visible.length) nodes.push(element('p', 'Each slot shows the net change, so a seat dropped and retaken in the same slot isn’t shown.', 'meta'));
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

    if (availableKinds.length) {
        const controls = [['', 'All'], ...availableKinds].map(([kind, label]) => {
            const count = kind ? all.filter(entry => entry.kind === kind).length : 0;
            const button = tab(kind ? `${label} (${formatNumber(count)})` : label, selectedKind === kind);
            button.addEventListener('click', () => {
                if (selectedKind === kind) return;
                selectedKind = kind;
                writeStoredString(preferenceKey, selectedKind);
                for (const control of controls) control.setAttribute('aria-pressed', String(control === button));
                update();
                changed(visibleChanges());
            });
            return button;
        });
        group.append(...controls);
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
    return { root, revealFragment, visible: visibleChanges };
}
