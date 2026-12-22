// Telegram rejects messages over 4,096 characters.
export const TELEGRAM_MESSAGE_LIMIT = 4096;

/**
 * Builds the text the bot reads back with /import: a semester, then one watch per line.
 * A whole course is a bare code; a section is "COURSE / SECTION". Past Telegram's limit the
 * watches split into several texts, each a complete import.
 * @param {string} semester
 * @param {{ course: string, sections: string[] }[]} watches an empty sections list means the whole course
 * @returns {string[]}
 */
export function buildTelegramImportTexts(semester, watches) {
    if (!/^(Fall|Spring|Summer) \d{4}$/.test(semester)) {
        throw new Error('Invalid semester');
    }
    const lines = [...new Set(watches.flatMap(({ course, sections }) => {
        const code = course.trim();
        return sections.length ? sections.map(section => `${code} / ${section.trim()}`) : [code];
    }).filter(Boolean))].sort();
    if (!lines.length || lines.some(line => line.includes('\n') || line.length > 80)) {
        throw new Error('No valid watches');
    }
    const header = `/import\n${semester}`;
    const texts = [];
    let current = header;
    for (const line of lines) {
        if (current.length + 1 + line.length > TELEGRAM_MESSAGE_LIMIT) {
            texts.push(current);
            current = header;
        }
        current += `\n${line}`;
    }
    texts.push(current);
    return texts;
}
