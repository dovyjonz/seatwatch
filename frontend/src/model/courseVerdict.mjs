import { fillsByText } from './forecast.mjs';
import { formatCountdown } from './format.mjs';

export function courseVerdictCopy(registration, slot, prediction) {
    const permission = registration.status === 'permission';
    return {
        permissionNote: permission ? 'Instructor permission is required.' : null,
        showForecast: !permission,
        timeSuffix: slot.opened ? '.' : ` ${formatCountdown(slot.opensAt - slot.now)}.`,
        fill: prediction && !permission && prediction.best.outcome !== 'permission only'
            ? fillsByText(prediction.latest, registration.label) : null,
    };
}
