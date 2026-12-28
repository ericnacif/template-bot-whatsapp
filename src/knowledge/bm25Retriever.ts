import { tokenize } from './tokenize.ts';
import type { Passage, Retriever } from './types.ts';

/** How fast repeating a word stops adding to the score (usual BM25 value). */
const K1 = 1.2;
/** How much a long passage is penalized: 0 not at all, 1 fully (usual BM25 value). */
const B = 0.75;

interface IndexedPassage {
    passage: Passage;
    /** How many times each word appears. */
    counts: Map<string, number>;
    length: number;
}

/**
 * Keyword search with BM25: a passage scores for each word it shares with the question, more
 * for words that are rare in the knowledge base.
 *
 * It runs in memory, with no API key and no extra service, and gives the same answer every
 * time. It does not know synonyms: see ADR 0005 for when embeddings are worth it.
 */
export class Bm25Retriever implements Retriever {
    private readonly index: IndexedPassage[];
    /** In how many passages each word appears. */
    private readonly documentFrequency = new Map<string, number>();
    private readonly averageLength: number;

    constructor(passages: readonly Passage[]) {
        this.index = passages.map((passage) => {
            // Headings count too: "Casal" may appear only in the title of its section.
            const words = tokenize(`${passage.source} ${passage.text}`);
            const counts = new Map<string, number>();
            for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
            for (const word of counts.keys()) {
                this.documentFrequency.set(word, (this.documentFrequency.get(word) ?? 0) + 1);
            }
            return { passage, counts, length: words.length };
        });
        const total = this.index.reduce((sum, { length }) => sum + length, 0);
        this.averageLength = total / Math.max(this.index.length, 1);
    }

    async search(question: string, limit: number): Promise<Passage[]> {
        const words = [...new Set(tokenize(question))];
        return this.index
            .map((entry) => ({ passage: entry.passage, score: this.score(entry, words) }))
            .filter(({ score }) => score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, limit)
            .map(({ passage }) => passage);
    }

    private score({ counts, length }: IndexedPassage, words: readonly string[]): number {
        let score = 0;
        for (const word of words) {
            const count = counts.get(word);
            if (count === undefined) continue;
            const containing = this.documentFrequency.get(word) ?? 0;
            const rarity = Math.log(
                1 + (this.index.length - containing + 0.5) / (containing + 0.5),
            );
            const lengthPenalty = 1 - B + B * (length / this.averageLength);
            score += (rarity * count * (K1 + 1)) / (count + K1 * lengthPenalty);
        }
        return score;
    }
}
