import type { loadDepartmentPayload, loadSemesterManifest } from '../model/manifestData.mjs';
import { type getSlotState, toInstant } from '../model/slots.mjs';

export type Summary = Awaited<ReturnType<typeof loadSemesterManifest>>['summary'];
export type Course = Summary['courses'][string];
export type SlotState = ReturnType<typeof getSlotState>;
export type Payload = Awaited<ReturnType<typeof loadDepartmentPayload>>;
export type Detail = {
    s: Record<string, { t: string; in: string; ce: number; cc: number; h: { i: number; f: number; e: number; c: number }[] }>;
    ev: Payload['courses'][string]['ev'];
};
export type Change = Payload['changes'][number];
export type CourseTerm = { summary: Summary; course: Course; detail: Detail; payload: Payload };

export function courseEventContext(code: string, { summary, detail, payload }: CourseTerm, state: SlotState) {
    // Classified events and history points use separate timestamp lists.
    const chronological = payload.changeTimestamps.map((time: string, index: number) => ({ time: toInstant(time), index }))
        .sort((a, b) => a.time - b.time);
    const timestamps = chronological.map(({ time }) => new Date(time).toISOString());
    const eventIndex = new Map(chronological.map(({ index }, position) => [index, position]));
    const historyIndex = new Map(chronological.map(({ time }, position) => [time, position]));
    const context = {
        termState: state.termState, now: state.now, timestamps,
        previousSeenAt: chronological.map(({ index }) => payload.changePreviousSeenAt[index]),
        slots: state.slots.map(slot => ({ ...slot, time: new Date(toInstant(slot.time)).toISOString() })),
        sectionTypeNames: summary.sectionTypeNames,
        sectionHistory: {
            [code]: Object.fromEntries(Object.entries(detail.s).map(([section, value]) => [
                section, value.h.map(point => ({
                    timestampIdx: historyIndex.get(toInstant(payload.timestamps[point.i])), enrollment: point.e,
                })),
            ])),
        },
    };
    return { context, eventIndex };
}
