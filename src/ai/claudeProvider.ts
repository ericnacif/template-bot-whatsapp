import Anthropic from '@anthropic-ai/sdk';
import type { Passage } from '../knowledge/types.ts';
import type { AiProvider, AiReplyRequest } from './provider.ts';
import { AiUnavailableError } from './provider.ts';

/** Fixed rules, added to the instructions of each node. The bot answers customers in Brazilian Portuguese. */
function channelRules(handoffKeywords: readonly string[] = []): string {
    const [keyword] = handoffKeywords;
    const unknown = keyword
        ? `Se não souber, diga que um atendente pode ajudar e sugira digitar "${keyword}".`
        : 'Se não souber, diga que não tem essa informação e sugira procurar a equipe.';
    return [
        'Você responde clientes pelo WhatsApp, em português do Brasil.',
        'Seja breve: no máximo 3 parágrafos curtos, sem títulos nem tabelas. Use *negrito* do WhatsApp só se ajudar.',
        `Responda apenas com base nas informações abaixo. ${unknown}`,
        'Nunca invente preços, datas, disponibilidade ou políticas que não estejam nelas.',
    ].join('\n');
}

/** The passages found for this question, each with its source, or a notice that there are none. */
function passagesText(passages: readonly Passage[]): string {
    if (passages.length === 0) {
        return 'A busca na base de conhecimento não encontrou nenhum trecho para esta pergunta.';
    }
    return [
        'Trechos da base de conhecimento encontrados para esta pergunta. Nem todos podem ser úteis: use só os que respondem, sem citar os trechos nem as fontes.',
        ...passages.map(({ source, text }) => `[${source}]\n${text}`),
    ].join('\n\n');
}

/** Enough for three short paragraphs; a longer answer is cut and marked as such. */
const MAX_TOKENS = 800;

/**
 * An answer that hit the token limit stops mid-sentence. Keep it up to its last complete
 * sentence, when that leaves most of it, and end with "…" so the contact sees it was cut.
 */
export function markTruncated(text: string): string {
    const lastEnd = Math.max(...['.', '!', '?', '\n'].map((mark) => text.lastIndexOf(mark)));
    const kept = lastEnd >= text.length / 2 ? text.slice(0, lastEnd + 1) : text;
    return `${kept.trimEnd()} …`;
}

export interface ClaudeProviderOptions {
    apiKey: string;
    model: string;
    timeoutMs: number;
    /** Injects a `fetch` in tests, so the real API is never called. */
    fetch?: typeof globalThis.fetch;
}

/**
 * Adapter for the Anthropic API (Claude).
 *
 * Each question is an independent call: the bot neither stores nor sends the
 * conversation history, only the node instructions, the passages found for the question and the question itself.
 */
export class ClaudeAiProvider implements AiProvider {
    readonly name = 'claude';
    private readonly client: Anthropic;
    private readonly model: string;
    private readonly timeoutMs: number;

    constructor({ apiKey, model, timeoutMs, fetch }: ClaudeProviderOptions) {
        this.model = model;
        this.timeoutMs = timeoutMs;
        this.client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 1, fetch });
    }

    async reply({
        instructions,
        passages,
        question,
        handoffKeywords,
    }: AiReplyRequest): Promise<string> {
        let response: Anthropic.Beta.BetaMessage;
        try {
            response = await this.client.beta.messages.create(
                {
                    model: this.model,
                    max_tokens: MAX_TOKENS,
                    // Short customer service answers: little reasoning, less waiting and lower cost.
                    output_config: { effort: 'low' },
                    // If the model refuses on policy grounds, the API retries on a fallback model.
                    betas: ['server-side-fallback-2026-07-01'],
                    fallbacks: 'default',
                    system: [
                        { type: 'text', text: channelRules(handoffKeywords) },
                        { type: 'text', text: instructions },
                        ...(passages
                            ? [{ type: 'text' as const, text: passagesText(passages) }]
                            : []),
                    ],
                    messages: [{ role: 'user', content: question }],
                },
                // One deadline for the whole answer, the SDK's retry included: the contact never
                // waits longer than AI_TIMEOUT_SECONDS.
                { signal: AbortSignal.timeout(this.timeoutMs) },
            );
        } catch (error) {
            // Connection and timeout errors are APIErrors too, but without an HTTP status.
            if (error instanceof Anthropic.APIError && error.status !== undefined) {
                throw new AiUnavailableError(
                    `The Anthropic API failed (${String(error.status)}).`,
                    {
                        cause: error,
                    },
                );
            }
            throw new AiUnavailableError('Could not reach the Anthropic API.', {
                cause: error,
            });
        }

        if (response.stop_reason === 'refusal') {
            throw new AiUnavailableError('The model refused the question.');
        }
        const text = response.content
            .flatMap((block) => (block.type === 'text' ? [block.text] : []))
            .join('')
            .trim();
        if (text === '') throw new AiUnavailableError('The model returned an empty answer.');
        return response.stop_reason === 'max_tokens' ? markTruncated(text) : text;
    }
}
