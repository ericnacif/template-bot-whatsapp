import type { Config } from '../config.ts';
import { ClaudeAiProvider } from './claudeProvider.ts';
import type { AiProvider } from './provider.ts';

/** Creates the AI provider. Without `ANTHROPIC_API_KEY`, AI stays off and the flow carries on without it. */
export function createAiProvider({ ai }: Pick<Config, 'ai'>): AiProvider | undefined {
    if (ai.apiKey === undefined) return undefined;
    return new ClaudeAiProvider({ apiKey: ai.apiKey, model: ai.model, timeoutMs: ai.timeoutMs });
}
