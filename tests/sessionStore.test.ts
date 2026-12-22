import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionStore } from '../src/domain/types.ts';
import { connectRedis } from '../src/utils/redisConnection.ts';
import { RedisSessionStore } from '../src/utils/redisSessionStore.ts';
import { createSessionStore, InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { deleteKeys, testKeyPrefix, testRedisUrl } from './helpers.ts';

const HOUR = 60 * 60_000;

// Database 13 with unique contact ids, so nothing needs flushing and runs cannot collide.
const redisUrl = testRedisUrl(3);
const redis = redisUrl
    ? connectRedis(redisUrl, { keyPrefix: testKeyPrefix('store') })
    : undefined;

afterAll(async () => {
    if (redis) await deleteKeys(redis.client, testKeyPrefix('store'));
    await redis?.close();
});

const drivers: [string, (ttlMs: number) => SessionStore][] = [
    ['memory', (ttlMs) => new InMemorySessionStore({ ttlMs })],
];
if (redis) drivers.push(['redis', (ttlMs) => new RedisSessionStore({ connection: redis, ttlMs })]);

let contactCounter = 0;
const contact = () => `contact-${String(Date.now())}-${String((contactCounter += 1))}`;

describe.each(drivers)('SessionStore contract (%s)', (_name, makeStore) => {
    it('creates an idle session by default and persists changes', async () => {
        const store = makeStore(60_000);
        const id = contact();
        expect((await store.get(id)).step).toBe('idle');

        await store.set(id, { step: 'main_menu', lead: { name: 'Ana' } });
        expect(await store.get(id)).toEqual({ step: 'main_menu', lead: { name: 'Ana' } });
    });

    it('reset removes the session', async () => {
        const store = makeStore(60_000);
        const id = contact();
        await store.set(id, { step: 'main_menu' });
        await store.reset(id);
        expect((await store.get(id)).step).toBe('idle');
    });

    it('keeps a handoff for its whole duration, even past the session TTL', async () => {
        const store = makeStore(1000);
        const id = contact();
        const until = Date.now() + HOUR;
        await store.set(id, { step: 'human_handoff', handoffUntil: until });

        expect(await store.activeHandoffs(Date.now())).toContainEqual({ contactId: id, until });
        expect(await store.activeHandoffs(until + 1)).not.toContainEqual(
            expect.objectContaining({ contactId: id }),
        );
    });

    it('lists ongoing handoffs from the one ending first', async () => {
        const store = makeStore(HOUR);
        const now = Date.now();
        const [later, sooner, expired, menu] = [contact(), contact(), contact(), contact()];
        await store.set(later, { step: 'human_handoff', handoffUntil: now + 20 * 60_000 });
        await store.set(sooner, { step: 'human_handoff', handoffUntil: now + 5 * 60_000 });
        await store.set(expired, { step: 'human_handoff', handoffUntil: now - 1 });
        await store.set(menu, { step: 'main_menu' });

        const ids = (await store.activeHandoffs(now)).map((item) => item.contactId);
        const mine = ids.filter((id) => [later, sooner, expired, menu].includes(id));
        expect(mine).toEqual([sooner, later]);
    });
});

describe('InMemorySessionStore', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('expires a session ttlMs after its last write; reading does not renew it', async () => {
        vi.useFakeTimers();
        const store = new InMemorySessionStore({ ttlMs: 10_000 });
        await store.set('user-1', { step: 'main_menu' });

        vi.advanceTimersByTime(6000);
        expect((await store.get('user-1')).step).toBe('main_menu');
        vi.advanceTimersByTime(6000);
        expect((await store.get('user-1')).step).toBe('idle');
    });

    it('sweeps expired sessions but keeps ongoing handoffs', async () => {
        vi.useFakeTimers();
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        await store.set('old', { step: 'main_menu' });
        await store.set('handoff', { step: 'human_handoff', handoffUntil: Date.now() + HOUR });

        vi.advanceTimersByTime(5000);
        await store.sweep();

        const active = await store.activeHandoffs(Date.now());
        expect(active.map((item) => item.contactId)).toEqual(['handoff']);
        await store.set('probe', { step: 'idle' });
        // The swept entry is gone: a fresh read creates a new idle session.
        expect((await store.get('old')).step).toBe('idle');
    });
});

describe.skipIf(!redis)('RedisSessionStore', () => {
    it('sets the key TTL to cover the handoff', async () => {
        if (!redis) return;
        const store = new RedisSessionStore({ connection: redis, ttlMs: 60_000 });
        const id = contact();
        await store.set(id, { step: 'human_handoff', handoffUntil: Date.now() + HOUR });
        const ttl = await redis.client.ttl(redis.key(`session:${id}`));
        expect(ttl).toBeGreaterThan(HOUR / 1000 - 5);
        expect(ttl).toBeLessThanOrEqual(HOUR / 1000);

        await store.set(id, { step: 'main_menu' });
        const normal = await redis.client.ttl(redis.key(`session:${id}`));
        expect(normal).toBeGreaterThan(55);
        expect(normal).toBeLessThanOrEqual(60);
    });

    it('starts over when the stored session is corrupt', async () => {
        if (!redis) return;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const store = new RedisSessionStore({ connection: redis, ttlMs: 60_000 });
        const id = contact();
        await redis.client.set(redis.key(`session:${id}`), '{not json');
        expect((await store.get(id)).step).toBe('idle');
        await redis.client.set(redis.key(`session:${id}`), '{"nostep":true}');
        expect((await store.get(id)).step).toBe('idle');
        expect(String(warn.mock.calls[0]?.[0])).toContain('session_invalid');
    });

    it('prefixes every key', async () => {
        if (!redis) return;
        const store = new RedisSessionStore({ connection: redis, ttlMs: 60_000 });
        const id = contact();
        await store.set(id, { step: 'main_menu' });
        expect(await redis.client.exists(`${testKeyPrefix('store')}session:${id}`)).toBe(1);
        expect(await redis.client.exists(`session:${id}`)).toBe(0);
    });
});

describe('InMemorySessionStore.sweep', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('removes only the expired sessions', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        await store.set('expired', { step: 'main_menu' });

        vi.setSystemTime(Date.now() + 600);
        await store.set('active', { step: 'main_menu' });

        vi.setSystemTime(Date.now() + 600);
        await store.sweep();

        const sessions = (store as unknown as { sessions: Map<string, unknown> }).sessions;
        expect([...sessions.keys()]).toEqual(['active']);
    });
});

describe('createSessionStore', () => {
    it('uses memory with the configured TTL', () => {
        const store = createSessionStore({
            session: {
                driver: 'memory',
                ttlMs: 1234,
                redisUrl: 'redis://localhost',
                redisKeyPrefix: '',
            },
        });
        if (!(store instanceof InMemorySessionStore)) throw new Error('wrong driver');
        expect(store.ttlMs).toBe(1234);
    });

    it('uses Redis, sharing the given connection', () => {
        const shared = { client: {}, ready: Promise.resolve(), key: (name: string) => name };
        const store = createSessionStore(
            {
                session: {
                    driver: 'redis',
                    ttlMs: 1000,
                    redisUrl: 'redis://localhost',
                    redisKeyPrefix: '',
                },
            },
            shared as never,
        );
        expect(store).toBeInstanceOf(RedisSessionStore);
    });
});
