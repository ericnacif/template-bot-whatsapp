import { describe, expect, it, vi } from 'vitest';
import { createBot } from '../src/bot.ts';
import type { BotDependencies } from '../src/bot.ts';
import { loadFlow } from '../src/config/flowLoader.ts';
import { RateLimiter } from '../src/middlewares/rateLimiter.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { MESSAGES } from '../src/utils/messages.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { FakeProvider } from './fakeProvider.ts';
import { makeMessage } from './helpers.ts';

const flow = loadFlow('config/flows/default.json');

function setup(overrides: Partial<BotDependencies> = {}) {
    const provider = new FakeProvider();
    const sessions = new InMemorySessionStore({ ttlMs: 60_000 });
    const bot = createBot(provider, {
        flow,
        sessions,
        leads: new MemoryLeadStore(),
        rateLimiter: new RateLimiter({ windowMs: 60_000, maxMessages: 100 }),
        ...overrides,
    });
    return { bot, provider, sessions };
}

describe('createBot', () => {
    it('responde pelo canal usando o fluxo ativo', async () => {
        const { provider } = setup();
        const message = makeMessage('oi', '5511900000001@c.us');

        await provider.deliver(message);

        expect(message.reply).toHaveBeenCalledWith(flow.nodes.main_menu?.message);
    });

    it('ignora grupos, status e mensagens vazias antes de qualquer processamento', async () => {
        const router = vi.fn();
        const { provider } = setup({ router });

        await provider.deliver(makeMessage('oi', '123@g.us'));
        await provider.deliver(makeMessage('oi', 'status@broadcast'));
        await provider.deliver(makeMessage('   ', '5511900000002@c.us'));

        expect(router).not.toHaveBeenCalled();
    });

    it('avisa o contato que passou do rate limit e não chama o router', async () => {
        const router = vi.fn().mockResolvedValue(undefined);
        const { provider } = setup({
            router,
            rateLimiter: new RateLimiter({ windowMs: 60_000, maxMessages: 2 }),
        });
        const user = '5511900000003@c.us';

        await provider.deliver(makeMessage('1', user));
        await provider.deliver(makeMessage('2', user));
        const blocked = makeMessage('3', user);
        await provider.deliver(blocked);

        expect(router).toHaveBeenCalledTimes(2);
        expect(blocked.reply).toHaveBeenCalledWith(MESSAGES.rateLimited);
    });

    it('processa mensagens do mesmo contato na ordem de chegada', async () => {
        const events: string[] = [];
        const router = vi.fn(async (message: { body: string }) => {
            if (message.body === 'primeira')
                await new Promise((resolve) => setTimeout(resolve, 20));
            events.push(message.body);
        });
        const { provider } = setup({ router });
        const user = '5511900000004@c.us';

        await Promise.all([
            provider.deliver(makeMessage('primeira', user)),
            provider.deliver(makeMessage('segunda', user)),
        ]);

        expect(events).toEqual(['primeira', 'segunda']);
    });

    it('não bloqueia um contato enquanto outro está sendo atendido', async () => {
        const events: string[] = [];
        const router = vi.fn(async (message: { from: string }) => {
            if (message.from.startsWith('1'))
                await new Promise((resolve) => setTimeout(resolve, 20));
            events.push(message.from);
        });
        const { provider } = setup({ router });

        await Promise.all([
            provider.deliver(makeMessage('oi', '1111@c.us')),
            provider.deliver(makeMessage('oi', '2222@c.us')),
        ]);

        expect(events).toEqual(['2222@c.us', '1111@c.us']);
    });

    it('responde com a mensagem de falha quando o handler lança erro', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const router = vi.fn().mockRejectedValue(new Error('banco fora do ar'));
        const { provider } = setup({ router });
        const message = makeMessage('oi', '5511900000005@c.us');

        await provider.deliver(message);

        expect(message.reply).toHaveBeenCalledWith(MESSAGES.error);
        expect(String(errorSpy.mock.calls[0]?.[0])).toContain('message_processing_failed');
        expect(String(errorSpy.mock.calls[0]?.[0])).not.toContain('5511900000005');
        errorSpy.mockRestore();
    });

    it('não derruba a fila se nem a resposta de falha puder ser enviada', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const router = vi.fn().mockRejectedValue(new Error('falha'));
        const { provider } = setup({ router });
        const message = makeMessage('oi', '5511900000006@c.us');
        message.reply.mockRejectedValue(new Error('canal fora do ar'));

        await expect(provider.deliver(message)).resolves.toBeUndefined();
        errorSpy.mockRestore();
    });

    it('expõe o estado do canal e encerra canal e sessões no stop', async () => {
        const { bot, provider, sessions } = setup();
        const disconnect = vi.fn().mockResolvedValue(undefined);
        Object.assign(sessions, { disconnect });

        expect(bot.status()).toMatchObject({ ready: false, provider: 'fake', queueSize: 0 });
        await bot.start();
        expect(bot.status().ready).toBe(true);

        await bot.stop();
        expect(provider.stopped).toBe(true);
        expect(disconnect).toHaveBeenCalledOnce();
        expect(bot.status().ready).toBe(false);
    });
});
