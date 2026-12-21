import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider, AiReplyRequest } from './provider.ts';
import { AiUnavailableError } from './provider.ts';

/** Regras fixas, somadas às instruções de cada node. */
const CHANNEL_RULES = [
    'Você responde clientes pelo WhatsApp, em português do Brasil.',
    'Seja breve: no máximo 3 parágrafos curtos, sem títulos nem tabelas. Use *negrito* do WhatsApp só se ajudar.',
    'Responda apenas com base nas instruções abaixo. Se não souber, diga que um atendente pode ajudar e sugira digitar "atendente".',
    'Nunca invente preços, datas, disponibilidade ou políticas que não estejam nas instruções.',
].join('\n');

export interface ClaudeProviderOptions {
    apiKey: string;
    model: string;
    timeoutMs: number;
    /** Permite injetar um `fetch` nos testes, sem chamar a API real. */
    fetch?: typeof globalThis.fetch;
}

/**
 * Adaptador para a API da Anthropic (Claude).
 *
 * Cada pergunta é uma chamada independente: o bot não guarda nem envia o
 * histórico da conversa, só as instruções do node e a pergunta do contato.
 */
export class ClaudeAiProvider implements AiProvider {
    readonly name = 'claude';
    private readonly client: Anthropic;
    private readonly model: string;

    constructor({ apiKey, model, timeoutMs, fetch }: ClaudeProviderOptions) {
        this.model = model;
        this.client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 1, fetch });
    }

    async reply({ instructions, question }: AiReplyRequest): Promise<string> {
        let response: Anthropic.Beta.BetaMessage;
        try {
            response = await this.client.beta.messages.create({
                model: this.model,
                max_tokens: 2048,
                // Respostas curtas de atendimento: pouco raciocínio, menos espera e menor custo.
                output_config: { effort: 'low' },
                // Se o modelo recusar por política, a API tenta de novo num modelo alternativo.
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
                system: [
                    { type: 'text', text: CHANNEL_RULES },
                    { type: 'text', text: instructions },
                ],
                messages: [{ role: 'user', content: question }],
            });
        } catch (error) {
            // Erros de conexão e de tempo também são APIError, mas sem status HTTP.
            if (error instanceof Anthropic.APIError && error.status !== undefined) {
                throw new AiUnavailableError(
                    `A API da Anthropic falhou (${String(error.status)}).`,
                    {
                        cause: error,
                    },
                );
            }
            throw new AiUnavailableError('Não foi possível falar com a API da Anthropic.', {
                cause: error,
            });
        }

        if (response.stop_reason === 'refusal') {
            throw new AiUnavailableError('O modelo recusou a pergunta.');
        }
        const text = response.content
            .flatMap((block) => (block.type === 'text' ? [block.text] : []))
            .join('')
            .trim();
        if (text === '') throw new AiUnavailableError('O modelo devolveu uma resposta vazia.');
        return text;
    }
}
