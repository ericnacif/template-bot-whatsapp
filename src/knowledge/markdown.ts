import type { Passage } from './types.ts';

/** Longest passage body. Three of them stay small next to the question, in cost and in latency. */
export const MAX_PASSAGE_CHARS = 1200;

/** Splits a long section between paragraphs, or mid-paragraph when a single one is too long. */
function splitBody(body: string, max: number): string[] {
    const parts: string[] = [];
    let current = '';
    for (const paragraph of body.split(/\n\s*\n/)) {
        if (current !== '' && current.length + paragraph.length + 2 > max) {
            parts.push(current);
            current = '';
        }
        current = current === '' ? paragraph : `${current}\n\n${paragraph}`;
        while (current.length > max) {
            const space = current.lastIndexOf(' ', max);
            const cut = space > 0 ? space : max;
            parts.push(current.slice(0, cut).trim());
            current = current.slice(cut).trim();
        }
    }
    if (current.trim() !== '') parts.push(current);
    return parts;
}

/**
 * Splits a Markdown document into one passage per section.
 *
 * A heading marks where the author changed subject, so a section is a better unit than a fixed
 * number of characters. The source keeps the parent headings, which give context to the text.
 */
export function splitMarkdown(
    file: string,
    markdown: string,
    maxChars: number = MAX_PASSAGE_CHARS,
): Passage[] {
    const passages: Passage[] = [];
    const headings: { level: number; title: string }[] = [];
    let body: string[] = [];
    let inCode = false;

    const closeSection = (): void => {
        const source = [file, ...headings.map(({ title }) => title)].join(' > ');
        for (const text of splitBody(body.join('\n').trim(), maxChars)) {
            passages.push({ source, text });
        }
        body = [];
    };

    for (const line of markdown.split(/\r?\n/)) {
        if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
        const heading = inCode ? null : /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
        if (!heading) {
            body.push(line);
            continue;
        }
        closeSection();
        const level = heading[1]?.length ?? 1;
        while ((headings.at(-1)?.level ?? 0) >= level) headings.pop();
        headings.push({ level, title: heading[2] ?? '' });
    }
    closeSection();
    return passages;
}
