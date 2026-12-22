import { describe, expect, it, vi } from 'vitest';
import { createBot } from '../src/bot.ts';
import type { BotDependencies } from '../src/bot.ts';
import { loadFlow } from '../src/config/flowLoader.ts';
import { InMemoryRateLimiter } from '../src/middlewares/rateLimiter.ts';
import type { ContactLock } from '../src/utils/contactLock.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { MESSAGES } from '../src/utils/messages.ts';
import type { RedisConnection } from '../src/utils/redisConnection.ts';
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
        rateLimiter: new InMemoryRateLimiter({ windowMs: 60_000, maxMessages: 100 }),
        ...overrides,
    });
    return { bot, provider, sessions };
}

describe('createBot', () => {
    it('sweeps expired sessions and rate limit windows every 5 minutes until stopped', async () => {
        vi.useFakeTimers();
        try {
            const rateLimiter = new InMemoryRateLimiter({ windowMs: 1000, maxMessages: 1 });
            const { bot, sessions } = setup({ rateLimiter });
            const sessionSweep = vi.spyOn(sessions, 'sweep');
            const limiterSweep = vi.spyOn(rateLimiter, 'sweep');
            await bot.start();

            await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
            expect(sessionSweep).toHaveBeenCalledOnce();
            expect(limiterSweep).toHaveBeenCalledOnce();

            await bot.stop();
            await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
            expect(sessionSweep).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });

    it('replies through the channel using the active flow', async () => {
        const { provider } = setup();
        const message = makeMessage('oi', '5511900000001@c.us');

        await provider.deliver(message);

        expect(message.reply).toHaveBeenCalledWith(flow.nodes.main_menu?.message);
    });

    it('ignores empty and own messages before any processing', async () => {
        const router = vi.fn();
        const { provider } = setup({ router });

        await provider.deliver(makeMessage('   ', '5511900000002@c.us'));
        await provider.deliver({ ...makeMessage('oi', '5511900000002@c.us'), fromMe: true });

        expect(router).not.toHaveBeenCalled();
    });

    it('tells a contact over the rate limit and skips the router', async () => {
        const router = vi.fn().mockResolvedValue(undefined);
        const { provider } = setup({
            router,
            rateLimiter: new InMemoryRateLimiter({ windowMs: 60_000, maxMessages: 2 }),
        });
        const user = '5511900000003@c.us';

        await provider.deliver(makeMessage('1', user));
        await provider.deliver(makeMessage('2', user));
        const blocked = makeMessage('3', user);
        await provider.deliver(blocked);

        expect(router).toHaveBeenCalledTimes(2);
        expect(blocked.reply).toHaveBeenCalledWith(MESSAGES.rateLimited);

        // Only the first blocked message gets the notice; the rest of the burst gets nothing.
        const again = makeMessage('4', user);
        await provider.deliver(again);
        expect(again.reply).not.toHaveBeenCalled();
        expect(router).toHaveBeenCalledTimes(2);
    });

    it('stays silent over the rate limit while a person handles the contact', async () => {
        const router = vi.fn().mockResolvedValue(undefined);
        const { provider, sessions } = setup({
            router,
            rateLimiter: new InMemoryRateLimiter({ windowMs: 60_000, maxMessages: 1 }),
        });
        const user = '5511900000013@c.us';
        await sessions.set(user, { step: 'human_handoff', handoffUntil: Date.now() + 60_000 });

        await provider.deliver(makeMessage('1', user));
        const blocked = makeMessage('2', user);
        await provider.deliver(blocked);

        expect(blocked.reply).not.toHaveBeenCalled();
    });

    it('processes each message under the cross-instance contact lock', async () => {
        const order: string[] = [];
        const contactLock: ContactLock = {
            async run<T>(contact: string, task: () => Promise<T>): Promise<T> {
                order.push(`lock ${contact}`);
                const result = await task();
                order.push('unlock');
                return result;
            },
        };
        const router = vi.fn(async () => {
            order.push('router');
        });
        const { provider } = setup({ router, contactLock });

        await provider.deliver(makeMessage('oi', '5511900000014@c.us'));

        expect(order).toEqual(['lock 5511900000014@c.us', 'router', 'unlock']);
    });

    it('processes messages from the same contact in arrival order', async () => {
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

    it('does not block one contact while another is being served', async () => {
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

    it('replies with the error message when the handler throws', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const router = vi.fn().mockRejectedValue(new Error('banco fora do ar'));
        const { provider } = setup({ router });
        const message = makeMessage('oi', '5511900000005@c.us');

        await provider.deliver(message);

        expect(message.reply).toHaveBeenCalledWith(MESSAGES.error);
        expect(String(errorSpy.mock.calls[0]?.[0])).toContain('message_processing_failed');
        expect(String(errorSpy.mock.calls[0]?.[0])).not.toContain('5511900000005');
    });

    it('keeps the queue alive even when the error reply cannot be sent', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const router = vi.fn().mockRejectedValue(new Error('falha'));
        const { provider } = setup({ router });
        const message = makeMessage('oi', '5511900000006@c.us');
        message.reply.mockRejectedValue(new Error('canal fora do ar'));

        await expect(provider.deliver(message)).resolves.toBeUndefined();
    });

    it('exposes the channel state and closes channel and sessions on stop', async () => {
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

    it('reports Redis in the status and is not ready while it is down', async () => {
        let redisUp = false;
        const redis = { isReady: () => redisUp } as unknown as RedisConnection;
        const { bot } = setup({ redis });
        await bot.start();

        expect(bot.status()).toMatchObject({
            ready: false,
            channelReady: true,
            redis: 'disconnected',
        });
        redisUp = true;
        expect(bot.status()).toMatchObject({ ready: true, redis: 'connected' });
        await bot.stop();
    });

    it('finishes queued messages before closing the channel and the stores', async () => {
        const events: string[] = [];
        let release: () => void = () => undefined;
        const router = vi.fn(async () => {
            await new Promise<void>((resolve) => {
                release = resolve;
            });
            events.push('message done');
        });
        const { bot, provider } = setup({ router });
        vi.spyOn(provider, 'stop').mockImplementation(async () => {
            events.push('provider.stop');
        });
        await bot.start();

        const delivery = provider.deliver(makeMessage('oi', '5511900000007@c.us'));
        await vi.waitFor(() => {
            expect(router).toHaveBeenCalled();
        });
        const stopping = bot.stop();
        await new Promise((resolve) => setTimeout(resolve, 10));
        release();
        await Promise.all([delivery, stopping]);

        expect(events).toEqual(['message done', 'provider.stop']);
    });

    it('closes the channel intake before draining, then the channel, then the stores', async () => {
        const events: string[] = [];
        const { bot, provider, sessions } = setup();
        Object.assign(provider, {
            stopIntake: () => events.push('intake'),
            drain: async () => {
                events.push('drain');
            },
        });
        vi.spyOn(provider, 'stop').mockImplementation(async () => {
            events.push('provider.stop');
        });
        Object.assign(sessions, {
            disconnect: async () => {
                events.push('sessions.disconnect');
            },
        });
        await bot.start();

        await bot.stop();

        expect(events).toEqual(['intake', 'drain', 'provider.stop', 'sessions.disconnect']);
    });

    it('waits for messages the channel accepted but has not delivered yet', async () => {
        const events: string[] = [];
        const { bot, provider } = setup({
            router: vi.fn(async () => {
                events.push('processed');
            }),
        });
        let release: () => void = () => undefined;
        const accepted = new Promise<void>((resolve) => {
            release = resolve;
        });
        Object.assign(provider, {
            // Like the Cloud API: the webhook was acknowledged and is still being deduplicated.
            drain: async () => {
                await accepted;
                await provider.deliver(makeMessage('oi', '5511900000009@c.us'));
            },
        });
        vi.spyOn(provider, 'stop').mockImplementation(async () => {
            events.push('provider.stop');
        });
        await bot.start();

        const stopping = bot.stop();
        release();
        await stopping;

        expect(events).toEqual(['processed', 'provider.stop']);
    });

    it('stops waiting for the queue after the drain timeout', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const router = vi.fn(() => new Promise<void>(() => undefined));
        const { bot, provider } = setup({ router, drainTimeoutMs: 10 });
        await bot.start();

        void provider.deliver(makeMessage('oi', '5511900000008@c.us'));
        await vi.waitFor(() => {
            expect(router).toHaveBeenCalled();
        });
        await bot.stop();

        expect(provider.stopped).toBe(true);
        expect(String(warn.mock.calls.at(-1)?.[0])).toContain('shutdown_drain_timeout');
    });

    it('prepares the lead store before the channel and closes it on stop', async () => {
        const events: string[] = [];
        const leads = Object.assign(new MemoryLeadStore(), {
            init: vi.fn(async () => {
                events.push('leads.init');
            }),
            close: vi.fn(async () => {
                events.push('leads.close');
            }),
        });
        const { bot, provider } = setup({ leads });
        const start = provider.start.bind(provider);
        vi.spyOn(provider, 'start').mockImplementation(async () => {
            events.push('provider.start');
            await start();
        });

        await bot.start();
        await bot.stop();

        expect(events).toEqual(['leads.init', 'provider.start', 'leads.close']);
    });
});
