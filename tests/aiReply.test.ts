import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAiProvider } from '../src/ai/index.ts';
import { ClaudeAiProvider, markTruncated } from '../src/ai/claudeProvider.ts';
import type { AiProvider, AiReplyRequest } from '../src/ai/provider.ts';
import { AiUnavailableError } from '../src/ai/provider.ts';
import { validateFlow } from '../src/config/flowLoader.ts';
import { configurableFlow } from '../src/flows/configurableFlow.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { flowMessages, MESSAGES } from '../src/utils/messages.ts';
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

/** Fake provider: answers with fixed text and keeps the questions it received. */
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

    it('answers several questions with the node instructions, without sending the phone number', async () => {
        const ai = new FakeAi(async () => 'O check-in é às 14h.');
        const flow = buildFlow();

        await send('oi', { flow, ai });
        expect(await send('1', { flow, ai })).toEqual(['Pode perguntar!']);
        expect(await send('Que horas é o check-in?', { flow, ai })).toEqual([
            'O check-in é às 14h.',
        ]);
        expect(await send('E o check-out?', { flow, ai })).toEqual(['O check-in é às 14h.']);

        expect(ai.requests).toMatchObject([
            { instructions: INSTRUCTIONS, question: 'Que horas é o check-in?' },
            { instructions: INSTRUCTIONS, question: 'E o check-out?' },
        ]);
        expect(JSON.stringify(ai.requests)).not.toContain('5511900000301');
        expect((await sessions.get(user)).step).toBe('faq');
    });

    it('without next, renews the session after each answer so the conversation stays open', async () => {
        const ai = new FakeAi(async () => 'Sim.');
        const flow = buildFlow();
        await send('oi', { flow, ai });
        await send('1', { flow, ai });
        const set = vi.spyOn(sessions, 'set');

        await send('Tem wi-fi?', { flow, ai });

        expect(set).toHaveBeenCalledWith(user, expect.objectContaining({ step: 'faq' }));
    });

    it('with next, answers once and moves on', async () => {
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

    it('without an API key, tells the contact and moves to next without breaking', async () => {
        const flow = buildFlow({ next: 'after', fallbackMessage: 'IA desligada.' });

        await send('oi', { flow });

        expect(await send('1', { flow })).toEqual([
            'IA desligada.',
            'Posso ajudar em algo mais? Digite *menu*.',
        ]);
        expect((await sessions.get(user)).step).toBe('idle');
    });

    it('without a key or next, uses the default notice and goes back to the start', async () => {
        const flow = buildFlow();

        await send('oi', { flow });

        expect(await send('1', { flow })).toEqual([MESSAGES.aiUnavailable]);
        expect(await send('qualquer coisa', { flow })).toEqual([flowMessages('oi').noContext]);
    });

    it('when AI fails mid-conversation, tells the contact and logs only the cause', async () => {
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
    });
});

describe('flowLoader with ai_reply', () => {
    it('requires instructions', () => {
        expect(() => buildFlow({ instructions: '' })).toThrow('needs instructions');
    });

    it('rejects a missing next and a fallbackMessage that is not text', () => {
        expect(() => buildFlow({ next: 'nope' })).toThrow('"nope", which does not exist');
        expect(() => buildFlow({ fallbackMessage: 42 })).toThrow(
            '"fallbackMessage" must be non-empty text',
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

    it('sends instructions and question and returns the answer text', async () => {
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
        expect(bodies[0]).toMatchObject({ max_tokens: 800 });
        expect(JSON.stringify(bodies[0]?.system)).not.toContain('atendente');
    });

    it('sends the passages with their sources, or says that none was found', async () => {
        const { ai, bodies } = provider(() => message([{ type: 'text', text: 'ok' }]));
        const request = { instructions: INSTRUCTIONS, question: 'Aceitam pets?' };

        await ai.reply({
            ...request,
            passages: [{ source: 'regras.md > Pets', text: 'Até 10 kg.' }],
        });
        await ai.reply({ ...request, passages: [] });
        await ai.reply(request);

        const systems = bodies.map(({ system }) => system as { text: string }[]);
        expect(systems[0]?.[2]?.text).toContain('[regras.md > Pets]\nAté 10 kg.');
        expect(systems[1]?.[2]?.text).toContain('não encontrou nenhum trecho');
        expect(systems[2]).toHaveLength(2);
    });

    it("suggests the flow's own handoff keyword", async () => {
        const { ai, bodies } = provider(() => message([{ type: 'text', text: 'ok' }]));

        await ai.reply({ instructions: INSTRUCTIONS, question: 'oi', handoffKeywords: ['humano'] });

        expect(JSON.stringify(bodies[0]?.system)).toContain('digitar \\"humano\\"');
    });

    it('treats refusals, empty answers and API errors as AI unavailable', async () => {
        await expect(
            provider(() => message([], 'refusal')).ai.reply({ instructions: 'x', question: 'y' }),
        ).rejects.toThrow('refused');
        await expect(
            provider(() => message([{ type: 'text', text: '  ' }])).ai.reply({
                instructions: 'x',
                question: 'y',
            }),
        ).rejects.toThrow('empty answer');
        await expect(
            provider(() =>
                Response.json(
                    { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } },
                    { status: 400 },
                ),
            ).ai.reply({ instructions: 'x', question: 'y' }),
        ).rejects.toBeInstanceOf(AiUnavailableError);
    });

    it('marks an answer cut at the token limit', async () => {
        const cut =
            'Temos café da manhã incluso e estacionamento gratuito no local. O check-out vai at';
        const { ai } = provider(() => message([{ type: 'text', text: cut }], 'max_tokens'));

        await expect(ai.reply({ instructions: 'x', question: 'y' })).resolves.toBe(
            'Temos café da manhã incluso e estacionamento gratuito no local. …',
        );
        expect(markTruncated('sem pontuação nenhuma aqui')).toBe('sem pontuação nenhuma aqui …');
    });

    it('gives up once AI_TIMEOUT_SECONDS passes, retries included', async () => {
        const hang = vi.fn(
            (_url: string | URL | Request, init?: RequestInit) =>
                new Promise<Response>((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () => {
                        reject(init.signal?.reason as Error);
                    });
                }),
        );
        const ai = new ClaudeAiProvider({
            apiKey: 'test-key',
            model: 'claude-opus-5-5',
            timeoutMs: 300,
            fetch: hang,
        });

        const started = Date.now();
        await expect(ai.reply({ instructions: 'x', question: 'y' })).rejects.toBeInstanceOf(
            AiUnavailableError,
        );
        expect(Date.now() - started).toBeLessThan(600);
    });

    it('treats network failures as AI unavailable', async () => {
        const { ai } = provider(() => {
            throw new TypeError('fetch failed');
        });
        await expect(ai.reply({ instructions: 'x', question: 'y' })).rejects.toThrow(
            'Could not reach the Anthropic API',
        );
    });
});

describe('createAiProvider', () => {
    it('passes AI_TIMEOUT_SECONDS from the config to the provider', () => {
        const ai = createAiProvider({ ai: { model: 'm', timeoutMs: 7000, apiKey: 'k' } });
        expect(ai).toMatchObject({ timeoutMs: 7000 });
    });

    it('turns AI off without a key and uses Claude with one', () => {
        const ai = { model: 'claude-opus-5-5', timeoutMs: 1000 };
        expect(createAiProvider({ ai: { ...ai, apiKey: undefined } })).toBeUndefined();
        expect(createAiProvider({ ai: { ...ai, apiKey: 'k' } })).toBeInstanceOf(ClaudeAiProvider);
    });
});

describe('AI example', () => {
    it('loads the guesthouse questions flow', async () => {
        const { loadFlow } = await import('../src/config/flowLoader.ts');
        expect(loadFlow('examples/pousada-ia/flow.json').nodes.faq?.type).toBe('ai_reply');
    });
});
