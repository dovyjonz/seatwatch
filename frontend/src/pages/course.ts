import { currentTerm, publishedTerms, showDataFailure, versionAddress } from '../components/header';
import '../ui/pages/course.css';
import { renderCourseChanges } from '../components/courseChanges';
import { type Change, type CourseTerm, type Detail, courseEventContext } from '../components/courseData';
import { element } from '../components/courseMarkup';
import { renderArchivedPriorityList, renderCoursePriorityList } from '../components/coursePriorityGrid';
import { renderCourseProfessors } from '../components/courseProfessors';
import { renderCourseSections, seatTag } from '../components/courseSections';
import { renderCourseVerdict } from '../components/courseVerdict';
import { renderPageWatchToggle, startWatchPage } from '../components/miniapp';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { renderRegistrationGraph } from '../components/registrationGraph';
import { highlightProfileSlots, reloadWhenSlotsChange, renderLoadError, renderSlotStrip } from '../components/slotStrip';
import { renderKitTag } from '../components/tags';
import { loadDepartmentPayload, loadForecast, loadHandbookTags, loadPrioritiesForTerm, loadSemesterManifest } from '../model/manifestData.mjs';
import { graphMarkers } from '../model/eventText.mjs';
import { courseTagLabels, handbookScope } from '../model/handbookTags.mjs';
import { loadPriorTerm, priorYearTerm } from '../model/priorTerm.mjs';
import { createPriorityLookup, registrationFor } from '../model/priority.mjs';
import { readOverrides, saveOverride, type Profile } from '../model/profile.mjs';
import { courseForecast, forecastSlot } from '../model/registrationForecast.mjs';
import { limitingTypeLabel } from '../model/sectionTypes.mjs';
import { getSlotState, slotLabel, toInstant } from '../model/slots.mjs';
import { getManifestUrl, semesterToSlug } from '../model/urlSlugs.mjs';

async function renderCourse() {
    const { watchForTerm, loadProfile, profileApi } = startWatchPage(true);
    versionAddress();
    const body = document.body;
    const code = body.dataset.initialCourse;
    const main = document.getElementById('main-content');

    const terms = main.querySelector<HTMLFormElement>('.course-terms');
    const options = [...terms.querySelectorAll('button')];
    const route = options.at(-1);
    const requested = new URL(location.href).searchParams.get('term');
    const term = options.find(button => button.value === requested) ?? route;
    const slug = encodeURIComponent(term.value);
    const manifestUrl = term === route ? getManifestUrl(document) : `/data/${slug}/manifest.json`;
    const isLatest = term === route && terms.dataset.latest === 'true';
    const coursesUrl = `/semesters/${slug}/courses/`;
    for (const button of options) button.setAttribute('aria-pressed', String(button === term));
    const crumb = [...main.querySelectorAll<HTMLAnchorElement>('.crumb a')];
    crumb[0].href = coursesUrl;
    const unavailable = document.getElementById('course-unavailable');
    const removedBeforeTerm = term === route && !unavailable.hidden;
    unavailable.hidden = !removedBeforeTerm;
    const loading = document.getElementById('course-loading');

    try {
        const { summary, manifest, manifestUrl: resolved, stale } = await loadSemesterManifest(manifestUrl);
        const clock = { isLatest, now: Date.now() };
        const state = getSlotState(summary, clock);
        const [{ priorities, programs, entryYears }, initialProfile, tags] = await Promise.all([
            loadRegistrationData({ summary, manifest, manifestUrl: resolved, stale }),
            loadProfile(),
            removedBeforeTerm ? null : loadHandbookTags(manifest, resolved).catch(() => null),
        ]);
        const lookup = priorities && state.termState !== 'ended'
            ? createPriorityLookup(priorities.courses, priorities.aliases) : null;
        let profile = initialProfile;
        let override = readOverrides(term.value)[code] ?? null;
        const registration = () => lookup ? registrationFor(lookup, code, profile, state, override) : null;
        const strip = renderSlotStrip(summary, { ...clock, manifestStale: stale });
        strip.id = 'course-slot-strip';
        document.getElementById(strip.id).replaceWith(strip);
        reloadWhenSlotsChange(summary, isLatest);

        const counts = document.getElementById('course-handbook-tags');
        const profileTerm = currentTerm()?.label ?? summary.semester;
        function updateProfile() {
            const labels = courseTagLabels(handbookScope(tags, profile, profileTerm)?.tags ?? null, code);
            counts.hidden = labels.length === 0;
            counts.replaceChildren(element('span', 'Counts as'), ...labels.map(label => {
                const tag = renderKitTag(label);
                tag.classList.add('count-tag');
                return tag;
            }));
            const slot = registration()?.slot;
            highlightProfileSlots(strip, summary, profile, lookup ? slot ? slotLabel(slot) : null : undefined);
        }
        let updateCourse: () => void;
        const profileControl = createProfileControl(programs ?? {}, profile, (next: Profile | null) => {
            profile = next;
            updateProfile();
            updateCourse?.();
        }, profileApi, undefined, entryYears);

        updateProfile();
        const course = summary.courses[code];
        if (removedBeforeTerm || !course) {
            unavailable.querySelector('span').textContent = `${code} isn't offered in ${summary.semester}.`;
            unavailable.querySelector('a').href = coursesUrl;
            unavailable.hidden = false;
            loading.hidden = true;
            return;
        }
        const [payload, prior, forecast] = await Promise.all([
            loadDepartmentPayload(course.department, manifest, resolved, new Map()),
            loadPriorTerm(summary.semester, {
                previousManifestUrl: term === route ? body.dataset.previousManifestUrl : undefined,
                publishedSemesters: publishedTerms().map(({ label }) => label),
            }).then(async (previous): Promise<CourseTerm | undefined> => {
                const previousCourse = await previous?.loadCourse(code);
                return previousCourse ? { ...previousCourse, detail: previousCourse.detail as Detail, summary: previous.summary } : undefined;
            }).catch(() => undefined),
            lookup ? loadForecast(manifest, resolved).catch(() => null) : null,
        ]);
        const detail = payload.courses[code] as Detail;
        if (!detail) throw new Error('Course is missing from its department');
        const data: CourseTerm = { summary, course, detail, payload };
        const forecastCourse = forecast?.courses[code];
        const forecastData = forecastCourse ? { data: forecast, course: forecastCourse } : undefined;
        const priorYear = priorYearTerm(summary.semester);
        const priorName = publishedTerms().some(({ label }) => label === priorYear) ? priorYear : undefined;
        const previousPriorities = priorities && priorName
            ? loadPrioritiesForTerm(`/data/${semesterToSlug(priorName)}/manifest.json`).catch(() => null)
            : Promise.resolve(null);
        const gone = !Object.keys(detail.s).length;
        document.getElementById('course-title').textContent = course.title;
        document.getElementById('course-tag').replaceWith(seatTag(course.left, course.capacity, gone, false, state.termState === 'before'));
        if (crumb[1]) {
            crumb[1].textContent = course.department;
            crumb[1].href = `${coursesUrl}?d=${encodeURIComponent(course.department)}`;
        }
        const store = watchForTerm(summary);
        const courseWatch = renderPageWatchToggle(store, code);
        courseWatch.classList.add('course-watch');
        document.getElementById('course-watch').append(courseWatch);

        const sections = renderCourseSections({
            code, term: data, state, prior, priorName, forecast: forecastData,
            watch: (name, signal) => renderPageWatchToggle(store, code, signal, name),
        });
        const professors = renderCourseProfessors(data, prior, coursesUrl, priorName);
        const viewProfessors = professors && (() => {
            if (!professors.isConnected) {
                if (state.termState === 'before') graph.before(professors);
                else changes.root.after(professors);
            }
            professors.querySelector('details').open = true;
            professors.querySelector('summary').focus({ preventScroll: true });
            professors.scrollIntoView({ block: 'start' });
        });
        const { context } = courseEventContext(code, data, state);
        const removals = payload.changes.filter((change: Change) => change.course === code && change.kind === 'removed');
        const removalTime = gone && removals.length ? Math.max(...removals.map((change: Change) =>
            toInstant(payload.changeTimestamps[change.t]))) : undefined;
        const changes = renderCourseChanges(code, data, state, redrawGraph);
        let graph: HTMLElement;
        function redrawGraph(visible: Change[]) {
            const previousType = graph?.querySelector('.graph-types [aria-pressed=true]')?.textContent;
            const previousSection = graph?.querySelector<HTMLSelectElement>('.graph-section select')?.value;
            const useSeats = graph?.querySelector('[role=tab][aria-selected=true]')?.textContent === 'Seats';
            const open = graph?.querySelector<HTMLDetailsElement>('.chart-data')?.open;
            const reader = registration()?.slot;
            const next = renderRegistrationGraph({
                term: data, state, previous: prior, priorName, readerSlot: reader ? slotLabel(reader) : undefined, removalTime,
                events: graphMarkers(visible, context),
            });
            if (previousType) [...next.querySelectorAll<HTMLButtonElement>('.graph-types button')]
                .find(button => button.textContent === previousType)?.click();
            const picker = next.querySelector<HTMLSelectElement>('.graph-section select');
            if (previousSection && picker) {
                picker.value = previousSection;
                picker.dispatchEvent(new Event('change'));
            }
            if (useSeats) [...next.querySelectorAll<HTMLButtonElement>('[role=tab]')]
                .find(button => button.textContent === 'Seats')?.click();
            if (open) next.querySelector<HTMLDetailsElement>('.chart-data').open = true;
            graph?.replaceWith(next);
            graph = next;
        }
        const previousDisclosure = { open: false };
        function redrawVerdict(focus?: 'override' | 'reset') {
            const result = registration();
            const root = document.getElementById('course-register');
            if (!root) return;
            const priorityList = priorities && renderCoursePriorityList(code, priorities, profile, result, priorYear, previousPriorities, previousDisclosure);
            if (!result) {
                if (priorities?.courses[code]) root.replaceWith(renderArchivedPriorityList(priorityList,
                    root instanceof HTMLDetailsElement && root.open));
                else root.remove();
                return;
            }
            const openPanel = root.querySelector('.links button[aria-expanded=true]')?.textContent;
            const slot = forecastSlot(result, state.now);
            const prediction = forecastCourse ? courseForecast(forecast, forecastCourse, slot, summary, {
                limitingType: course.limitingType,
                sections: Object.entries(detail.s).map(([name, sec]) => [name, sec.t, sec.ce, sec.cc]),
            }) : null;
            root.replaceWith(renderCourseVerdict({
                registration: result, slot, forecast: forecastData, prediction, priorityList,
                seats: {
                    ...course, gone,
                    limitingType: limitingTypeLabel(summary, Object.entries(detail.s).map(([name, sec]) => [name, sec.t, sec.ce, sec.cc])),
                    openTime: state.slots[state.browserOpenSlotIndex]?.time },
                viewProfessors,
                openPanel, focus, openProfile: profileControl.open,
                setOverride(value) {
                    override = value;
                    saveOverride(term.value, code, value);
                    updateProfile();
                    redrawVerdict(value ? 'reset' : 'override');
                    sections.update(registration());
                    redrawGraph(changes.visible());
                },
            }));
        }
        updateCourse = () => {
            redrawVerdict();
            sections.update(registration());
            redrawGraph(changes.visible());
        };
        redrawVerdict();
        const rows = sections.update(registration());
        redrawGraph(changes.visible());
        const comparison = prior && professors;
        const ordered = state.termState === 'before' ? [rows, comparison, graph, changes.root]
            : state.termState === 'live' ? [rows, graph, changes.root, comparison]
                : [graph, rows, comparison, changes.root];
        loading.replaceWith(...ordered.filter(Boolean));
        changes.revealFragment();
    } catch {
        document.getElementById('slot-shell').hidden = true;
        showDataFailure();
        loading.hidden = true;
        const failure = document.getElementById('course-error');
        failure.append(renderLoadError(term.textContent.trim()));
        failure.hidden = false;
    }
}

void renderCourse();
