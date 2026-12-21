import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAiProvider } from '../src/ai/index.ts';
import { ClaudeAiProvider } from '../src/ai/claudeProvider.ts';
import type { AiProvider, AiReplyRequest } from '../src/ai/provider.ts';
import { AiUnavailableError } from '../src/ai/provider.ts';
import { validateFlow } from '../src/config/flowLoader.ts';
import { configurableFlow } from '../src/flows/configurableFlow.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { MESSAGES } from '../src/utils/messages.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { makeMessage } from './helpers.ts';

const INSTRUCTIONS = 'Você é a recepção da Pousada Serra Verde. Check-in às 14h, check-out às 12h.';

function buildFlow(aiNode: Record<string, unknown> = {}) {
    return validateFlow({
        id: 'ai-demo',
        initialStep: 'menu',
        triggerWords: ['oi', 'menu'],
        nodes: {
            menu: {
                type: 'menu',
                message: 'Menu: 1 - Tirar uma dúvida',
                options: { '1': { next: 'faq' } },
            },
            faq: {
                type: 'ai_reply',
                message: 'Pode perguntar!',
                instructions: INSTRUCTIONS,
                ...aiNode,
            },
            after: { type: 'message', message: 'Posso ajudar em algo mais? Digite *menu*.' },
        },
    });
}

/** Provedor falso: responde com um texto fixo e guarda as perguntas recebidas. */
class FakeAi implements AiProvider {
    readonly name = 'fake';
    readonly requests: AiReplyRequest[] = [];
    private readonly answer: () => Promise<string>;

    constructor(answer: () => Promise<string>) {
        this.answer = answer;
    }

    async reply(request: AiReplyRequest): Promise<string> {
        this.requests.push(request);
        return this.answer();
    }
}

describe('node ai_reply', () => {
    let sessions: InMemorySessionStore;
    const user = '5511900000301@c.us';

    beforeEach(() => {
        sessions = new InMemorySessionStore({ ttlMs: 60_000 });
    });

    async function send(
        body: string,
        deps: { flow: ReturnType<typeof buildFlow>; ai?: AiProvider },
    ) {
        const message = makeMessage(body, user);
        await configurableFlow(message, { ...deps, sessions, leads: new MemoryLeadStore() });
        return message.reply.mock.calls.map(([text]) => text);
    }

    it('responde várias perguntas com as instruções do node, sem enviar o telefone', async () => {
        const ai = new FakeAi(async () => 'O check-in é às 14h.');
        const flow = buildFlow();

        await send('oi', { flow, ai });
        expect(await send('1', { flow, ai })).toEqual(['Pode perguntar!']);
        expect(await send('Que horas é o check-in?', { flow, ai })).toEqual([
            'O check-in é às 14h.',
        ]);
        expect(await send('E o check-out?', { flow, ai })).toEqual(['O check-in é às 14h.']);

        expect(ai.requests).toEqual([
            { instructions: INSTRUCTIONS, question: 'Que horas é o check-in?' },
            { instructions: INSTRUCTIONS, question: 'E o check-out?' },
        ]);
        expect(JSON.stringify(ai.requests)).not.toContain('5511900000301');
        expect((await sessions.get(user)).step).toBe('faq');
    });

    it('com next, responde uma vez e segue o fluxo', async () => {
        const ai = new FakeAi(async () => 'Aceitamos pets pequenos.');
        const flow = buildFlow({ next: 'after' });

        await send('oi', { flow, ai });
        await send('1', { flow, ai });

        expect(await send('Aceitam pets?', { flow, ai })).toEqual([
            'Aceitamos pets pequenos.',
            'Posso ajudar em algo mais? Digite *menu*.',
        ]);
        expect((await sessions.get(user)).step).toBe('idle');
    });

    it('sem chave de API, avisa o contato e segue para o next sem quebrar', async () => {
        const flow = buildFlow({ next: 'after', fallbackMessage: 'IA desligada.' });

        await send('oi', { flow });

        expect(await send('1', { flow })).toEqual([
            'IA desligada.',
            'Posso ajudar em algo mais? Digite *menu*.',
        ]);
        expect((await sessions.get(user)).step).toBe('idle');
    });

    it('sem chave e sem next, avisa com o texto padrão e volta ao início', async () => {
        const flow = buildFlow();

        await send('oi', { flow });

        expect(await send('1', { flow })).toEqual([MESSAGES.aiUnavailable]);
        expect(await send('qualquer coisa', { flow })).toEqual([MESSAGES.noContext]);
    });

    it('se a IA falhar no meio da conversa, avisa o contato e registra só o motivo', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ai = new FakeAi(() => Promise.reject(new AiUnavailableError('tempo esgotado')));
        const flow = buildFlow();

        await send('oi', { flow, ai });
        await send('1', { flow, ai });

        expect(await send('Tem café da manhã?', { flow, ai })).toEqual([MESSAGES.aiUnavailable]);
        expect((await sessions.get(user)).step).toBe('idle');
        const logged = String(warn.mock.calls[0]?.[0]);
        expect(logged).toContain('ai_reply_failed');
        expect(logged).toContain('tempo esgotado');
        expect(logged).not.toContain('café da manhã');
        warn.mockRestore();
    });
});

describe('flowLoader com ai_reply', () => {
    it('exige instructions', () => {
        expect(() => buildFlow({ instructions: '' })).toThrow('precisa de instructions');
    });

    it('rejeita um next inexistente e um fallbackMessage que não é texto', () => {
        expect(() => buildFlow({ next: 'nope' })).toThrow('"nope", que não existe');
        expect(() => buildFlow({ fallbackMessage: 42 })).toThrow(
            '"fallbackMessage" deve ser um texto',
        );
    });
});

describe('ClaudeAiProvider', () => {
    function provider(respond: (body: Record<string, unknown>) => Response) {
        const bodies: Record<string, unknown>[] = [];
        const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
            const body = JSON.parse(init?.body as string) as Record<string, unknown>;
            bodies.push(body);
            return respond(body);
        });
        const ai = new ClaudeAiProvider({
            apiKey: 'test-key',
            model: 'claude-opus-5-5',
            timeoutMs: 1000,
            fetch,
        });
        return { ai, bodies, fetch };
    }

    function message(content: unknown[], stopReason = 'end_turn'): Response {
        return Response.json({
            id: 'msg_test',
            type: 'message',
            role: 'assistant',
            model: 'claude-opus-5-5',
            content,
            stop_reason: stopReason,
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 5 },
        });
    }

    it('envia instruções e pergunta e devolve o texto da resposta', async () => {
        const { ai, bodies, fetch } = provider(() =>
            message([
                { type: 'thinking', thinking: '', signature: 'sig' },
                { type: 'text', text: ' Check-in às 14h. ' },
            ]),
        );

        await expect(
            ai.reply({ instructions: INSTRUCTIONS, question: 'Que horas é o check-in?' }),
        ).resolves.toBe('Check-in às 14h.');

        const [url, init] = fetch.mock.calls[0] ?? [];
        expect(url as string).toContain('/v1/messages');
        expect(new Headers(init?.headers).get('anthropic-beta')).toContain('server-side-fallback');
        expect(bodies[0]).toMatchObject({
            model: 'claude-opus-5-5',
            fallbacks: 'default',
            output_config: { effort: 'low' },
            messages: [{ role: 'user', content: 'Que horas é o check-in?' }],
        });
        expect(JSON.stringify(bodies[0]?.system)).toContain('Pousada Serra Verde');
    });

    it('trata recusa, resposta vazia e erro da API como IA indisponível', async () => {
        await expect(
            provider(() => message([], 'refusal')).ai.reply({ instructions: 'x', question: 'y' }),
        ).rejects.toThrow('recusou');
        await expect(
            provider(() => message([{ type: 'text', text: '  ' }])).ai.reply({
                instructions: 'x',
                question: 'y',
            }),
        ).rejects.toThrow('vazia');
        await expect(
            provider(() =>
                Response.json(
                    { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } },
                    { status: 400 },
                ),
            ).ai.reply({ instructions: 'x', question: 'y' }),
        ).rejects.toBeInstanceOf(AiUnavailableError);
    });

    it('trata falha de rede como IA indisponível', async () => {
        const { ai } = provider(() => {
            throw new TypeError('fetch failed');
        });
        await expect(ai.reply({ instructions: 'x', question: 'y' })).rejects.toThrow(
            'Não foi possível falar',
        );
    });
});

describe('createAiProvider', () => {
    it('desliga a IA sem chave e usa o Claude com chave', () => {
        const ai = { model: 'claude-opus-5-5', timeoutMs: 1000 };
        expect(createAiProvider({ ai: { ...ai, apiKey: undefined } })).toBeUndefined();
        expect(createAiProvider({ ai: { ...ai, apiKey: 'k' } })).toBeInstanceOf(ClaudeAiProvider);
    });
});

describe('exemplo com IA', () => {
    it('carrega o fluxo de dúvidas da pousada', async () => {
        const { loadFlow } = await import('../src/config/flowLoader.ts');
        expect(loadFlow('examples/pousada-ia/flow.json').nodes.faq?.type).toBe('ai_reply');
    });
});
