import type { Config } from '../config.ts';
import { ClaudeAiProvider } from './claudeProvider.ts';
import type { AiProvider } from './provider.ts';

/** Cria o provedor de IA. Sem `ANTHROPIC_API_KEY`, a IA fica desligada e o fluxo segue sem ela. */
export function createAiProvider({ ai }: Pick<Config, 'ai'>): AiProvider | undefined {
    if (ai.apiKey === undefined) return undefined;
    return new ClaudeAiProvider({ apiKey: ai.apiKey, model: ai.model, timeoutMs: ai.timeoutMs });
}
