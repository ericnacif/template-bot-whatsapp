import type { Passage } from '../knowledge/types.ts';

/**
 * AI port: what the flow's `ai_reply` step needs from a language model.
 *
 * The flow engine does not know the vendor; switching models means writing another adapter.
 */
export interface AiReplyRequest {
    /** Node instructions: who the bot is, what it may answer and in which tone. */
    instructions: string;
    /**
     * Passages of the knowledge base found for the question. Empty means nothing matched;
     * `undefined`, that the node has no knowledge base.
     */
    passages?: readonly Passage[] | undefined;
    /** Text sent by the contact. */
    question: string;
    /** Words that take the contact to a person, so the model can suggest the right one. */
    handoffKeywords?: readonly string[];
}

export interface AiProvider {
    /** Short vendor name, used in logs. */
    readonly name: string;
    /** Returns the answer text. Throws `AiUnavailableError` when there is no usable answer. */
    reply(request: AiReplyRequest): Promise<string>;
}

/** The AI did not answer (network error, rate limit, refusal or empty answer). The flow carries on without it. */
export class AiUnavailableError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'AiUnavailableError';
    }
}
