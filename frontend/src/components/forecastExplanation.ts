import { forecastTimestampText } from '../model/forecast.mjs';
import { element, sentences } from './courseMarkup';

// Source: seatwatch forecast backtest, v8, 15 Dec 2026, three Spring/Fall 2026 splits.
const ACCURACY = 'How accurate is it? It was tested on Spring and Fall 2026 registration. About 1 in 20 sections marked Likely open were already full when the slot opened, rising to about 1 in 12 in P2 and P3. Almost half of the sections marked Risky were full, and about 4 in 5 marked Likely full were full. Full by named the exact slot about 4 times in 10, so treat it as a rough guide.';

export function forecastExplanation(forecast: Parameters<typeof forecastTimestampText>[0]) {
    const content = element('div');
    content.append(
        element('p', 'Each percentage in Every slot is the chance that a section is full when that slot opens. The estimate is based on past registration, professors, section sizes, priority lists, and seat counts when available.'),
        element('p', 'Full by is the first slot when a section is at least 50% likely to be full. Might not fill means that no slot reaches 50%.'),
        element('p', ACCURACY),
    );
    content.append(element('p', sentences(forecastTimestampText(forecast)), 'meta'));
    return content;
}
