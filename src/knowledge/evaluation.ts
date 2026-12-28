import type { AiProvider } from '../ai/provider.ts';
import { errorMessage } from '../utils/errors.ts';
import type { Passage, Retriever } from './types.ts';

/** A question with a known right answer. */
export interface EvalCase {
    question: string;
    /** Source of the passage that answers it; none when the knowledge base has no answer. */
    source?: string;
    /** Pieces of text a right answer contains, compared without case or accents. */
    expect: string[];
}

export interface RetrievalResult {
    question: string;
    expected: string;
    found: string[];
    /** Position of the expected passage, from 1; `undefined` when it was not found. */
    rank: number | undefined;
}

export interface RetrievalReport {
    results: RetrievalResult[];
    /** Share of questions whose passage came first. */
    hitAt1: number;
    /** Share of questions whose passage was among those sent to the model. */
    hitAtLimit: number;
    /** Mean reciprocal rank: 1 when the right passage always comes first. */
    meanReciprocalRank: number;
}

/** Checks the search alone, with no model: does the right passage reach the model? */
export async function evaluateRetrieval(
    cases: readonly EvalCase[],
    retriever: Retriever,
    limit: number,
): Promise<RetrievalReport> {
    const results: RetrievalResult[] = [];
    for (const { question, source } of cases) {
        // Without a right passage there is nothing to find; the answer is what counts.
        if (source === undefined) continue;
        const found = (await retriever.search(question, limit)).map((passage) => passage.source);
        const position = found.indexOf(source);
        results.push({
            question,
            expected: source,
            found,
            rank: position === -1 ? undefined : position + 1,
        });
    }
    const mean = (value: (result: RetrievalResult) => number): number =>
        results.reduce((sum, result) => sum + value(result), 0) / Math.max(results.length, 1);
    return {
        results,
        hitAt1: mean(({ rank }) => (rank === 1 ? 1 : 0)),
        hitAtLimit: mean(({ rank }) => (rank === undefined ? 0 : 1)),
        meanReciprocalRank: mean(({ rank }) => (rank === undefined ? 0 : 1 / rank)),
    };
}

export interface AnswerResult {
    question: string;
    /** The answer, or why there was none. */
    answer: string;
    passed: boolean;
    missing: string[];
}

function folded(text: string): string {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Asks the model every question the way the bot does and looks for the expected text.
 * It catches wrong or missing facts, not extra invented ones: read the answers too.
 */
export async function evaluateAnswers(
    cases: readonly EvalCase[],
    {
        ai,
        retriever,
        limit,
        instructions,
        handoffKeywords,
    }: {
        ai: AiProvider;
        retriever: Retriever;
        limit: number;
        instructions: string;
        handoffKeywords: readonly string[];
    },
): Promise<AnswerResult[]> {
    const results: AnswerResult[] = [];
    for (const { question, expect } of cases) {
        try {
            const passages: Passage[] = await retriever.search(question, limit);
            const answer = await ai.reply({ instructions, passages, question, handoffKeywords });
            const missing = expect.filter((text) => !folded(answer).includes(folded(text)));
            results.push({ question, answer, passed: missing.length === 0, missing });
        } catch (error) {
            results.push({
                question,
                answer: errorMessage(error),
                passed: false,
                missing: [...expect],
            });
        }
    }
    return results;
}
