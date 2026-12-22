import { showDataFailure } from '../components/header';
import { startWatchPage } from '../components/miniapp';
import { createProfileControl, loadRegistrationData } from '../components/profileControl';
import { loadSemesterManifest } from '../model/manifestData.mjs';
import { getManifestUrl } from '../model/urlSlugs.mjs';
import '../ui/pages/updates.css';

/** The posts are in the HTML. Only the header needs data. */
async function initUpdates() {
    const { loadProfile, profileApi } = startWatchPage(true);
    try {
        const loaded = await loadSemesterManifest(getManifestUrl(document));
        const [{ programs, entryYears }, profile] = await Promise.all([loadRegistrationData(loaded), loadProfile()]);
        createProfileControl(programs ?? {}, profile, () => undefined, profileApi, undefined, entryYears);
    } catch {
        showDataFailure();
    }
}

void initUpdates();
