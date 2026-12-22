import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { InMemoryDeduplicator, RedisDeduplicator } from '../src/messaging/deduplicator.ts';
import type { RedisConnection } from '../src/utils/redisConnection.ts';
import { connectRedis } from '../src/utils/redisConnection.ts';
import { redisDatabaseUrl, unreachableRedisUrl } from './helpers.ts';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('InMemoryDeduplicator', () => {
    it('claims an id once and forgets the oldest past the limit', async () => {
        const dedup = new InMemoryDeduplicator(2);

        expect(await dedup.claim('a')).toBe(true);
        expect(await dedup.claim('a')).toBe(false);
        await dedup.claim('b');
        await dedup.claim('c');
        expect(await dedup.claim('a')).toBe(true);
    });
});

describe('RedisDeduplicator', () => {
    it('processes the message when Redis fails, rather than dropping it', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const broken = {
            ready: Promise.resolve(),
            key: (name: string) => name,
            client: { set: () => Promise.reject(new Error('ECONNREFUSED')) },
        } as unknown as RedisConnection;

        expect(await new RedisDeduplicator(broken).claim('wamid.1')).toBe(true);
    });

    it('processes the message at once when Redis was never reachable', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const redis = connectRedis(unreachableRedisUrl());
        try {
            expect(await new RedisDeduplicator(redis).claim('wamid.2')).toBe(true);
            expect(redis.isReady()).toBe(false);
        } finally {
            await redis.close();
        }
    });
});

// Database 1, so the session store tests cannot interfere.
const url = process.env.REDIS_URL && redisDatabaseUrl(process.env.REDIS_URL, 1);

describe.skipIf(!url)('RedisDeduplicator (integration)', () => {
    let redis: RedisConnection;

    beforeAll(async () => {
        redis = connectRedis(url ?? '');
        await redis.ready;
    });

    afterAll(async () => {
        await redis.close();
    });

    it('shares claims between instances and expires them', async () => {
        const id = `wamid.test-${String(Date.now())}`;
        const first = new RedisDeduplicator(redis, 60);
        const second = new RedisDeduplicator(redis, 60);

        expect(await first.claim(id)).toBe(true);
        expect(await second.claim(id)).toBe(false);
        expect(await redis.client.ttl(`webhook:seen:${id}`)).toBeGreaterThan(0);
    });
});
