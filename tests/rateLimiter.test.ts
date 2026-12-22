import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    InMemoryRateLimiter,
    RedisRateLimiter,
    createRateLimiter,
} from '../src/middlewares/rateLimiter.ts';
import type { RedisConnection } from '../src/utils/redisConnection.ts';
import { connectRedis } from '../src/utils/redisConnection.ts';
import { deleteKeys, testKeyPrefix, testRedisUrl, unreachableRedisUrl } from './helpers.ts';

describe('InMemoryRateLimiter', () => {
    it('allows messages within the limit', async () => {
        const limiter = new InMemoryRateLimiter({ windowMs: 1000, maxMessages: 3 });
        expect(await limiter.consume('u1')).toBe('allowed');
        expect(await limiter.consume('u1')).toBe('allowed');
        expect(await limiter.consume('u1')).toBe('allowed');
    });

    it('reports the first attempt over the limit apart from the ones after it', async () => {
        const limiter = new InMemoryRateLimiter({ windowMs: 1000, maxMessages: 2 });
        expect(await limiter.consume('u1')).toBe('allowed');
        expect(await limiter.consume('u1')).toBe('allowed');
        expect(await limiter.consume('u1')).toBe('limited');
        expect(await limiter.consume('u1')).toBe('still_limited');
    });

    it('lets the contact back in once the window has slid past, even if they kept typing', async () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(Date.UTC(2026, 11, 22, 12));
            const limiter = new InMemoryRateLimiter({ windowMs: 10_000, maxMessages: 2 });
            expect(await limiter.consume('u1')).toBe('allowed');
            vi.advanceTimersByTime(1000);
            expect(await limiter.consume('u1')).toBe('allowed');
            expect(await limiter.consume('u1')).toBe('limited');
            for (let second = 0; second < 8; second += 1) {
                vi.advanceTimersByTime(1000);
                expect(await limiter.consume('u1')).toBe('still_limited');
            }
            expect(limiter.hits.get('u1')).toHaveLength(3);

            vi.advanceTimersByTime(2000);
            expect(await limiter.consume('u1')).toBe('allowed');
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps a separate limit per contact', async () => {
        const limiter = new InMemoryRateLimiter({ windowMs: 1000, maxMessages: 1 });
        expect(await limiter.consume('u1')).toBe('allowed');
        expect(await limiter.consume('u2')).toBe('allowed');
        expect(await limiter.consume('u1')).toBe('limited');
    });

    it('sweeps contacts with no recent activity', async () => {
        // With a negative window, every hit is already old.
        const limiter = new InMemoryRateLimiter({ windowMs: -1, maxMessages: 5 });
        await limiter.consume('u1');
        expect(limiter.hits.has('u1')).toBe(true);
        limiter.sweep();
        expect(limiter.hits.has('u1')).toBe(false);
    });
});

describe('createRateLimiter', () => {
    it('uses Redis only when a connection is given', () => {
        const options = { windowMs: 1000, maxMessages: 1 };
        const redis = {
            client: {},
            ready: Promise.resolve(),
            key: (name: string) => name,
        } as unknown as RedisConnection;

        expect(createRateLimiter(options, redis)).toBeInstanceOf(RedisRateLimiter);
        expect(createRateLimiter(options)).toBeInstanceOf(InMemoryRateLimiter);
    });
});

describe('RedisRateLimiter', () => {
    it('lets the message through when a command fails', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const broken = {
            ready: Promise.resolve(),
            key: (name: string) => name,
            client: {
                eval: () => Promise.reject(new Error('ECONNREFUSED')),
            },
        } as unknown as RedisConnection;

        const limiter = new RedisRateLimiter(broken, { windowMs: 1000, maxMessages: 1 });
        expect(await limiter.consume('u1')).toBe('allowed');
    });

    it('lets the message through at once when Redis was never reachable', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const redis = connectRedis(unreachableRedisUrl());
        try {
            const limiter = new RedisRateLimiter(redis, { windowMs: 1000, maxMessages: 1 });
            expect(await limiter.consume('u1')).toBe('allowed');
            expect(await limiter.consume('u1')).toBe('allowed');
        } finally {
            await redis.close();
        }
    });
});

// Its own database (12) and key prefix: only this suite's keys are ever written or deleted.
const url = testRedisUrl(2);

describe.skipIf(!url)('RedisRateLimiter (integration)', () => {
    let redis: RedisConnection;

    beforeAll(async () => {
        redis = connectRedis(url ?? '', { keyPrefix: testKeyPrefix('ratelimit') });
        await redis.ready;
    });

    afterAll(async () => {
        await deleteKeys(redis.client, testKeyPrefix('ratelimit'));
        await redis.close();
    });

    it('shares the count between instances and expires it with the window', async () => {
        const contact = `contact-${String(Date.now())}`;
        const options = { windowMs: 60_000, maxMessages: 2 };
        const first = new RedisRateLimiter(redis, options);
        const second = new RedisRateLimiter(redis, options);

        expect(await first.consume(contact)).toBe('allowed');
        expect(await second.consume(contact)).toBe('allowed');
        expect(await first.consume(contact)).toBe('limited');
        expect(await second.consume(contact)).toBe('still_limited');
        const ttl = await redis.client.pTTL(redis.key(`ratelimit:${contact}`));
        expect(ttl).toBeGreaterThan(55_000);
        expect(ttl).toBeLessThanOrEqual(60_000);
    });

    it('does not record attempts past the first rejection', async () => {
        const contact = `contact-flood-${String(Date.now())}`;
        const limiter = new RedisRateLimiter(redis, { windowMs: 60_000, maxMessages: 1 });

        expect(await limiter.consume(contact)).toBe('allowed');
        expect(await limiter.consume(contact)).toBe('limited');
        expect(await limiter.consume(contact)).toBe('still_limited');
        expect(await limiter.consume(contact)).toBe('still_limited');
        expect(await redis.client.zCard(redis.key(`ratelimit:${contact}`))).toBe(2);
    });

    it('forgets hits older than the window', async () => {
        const contact = `contact-old-${String(Date.now())}`;
        // A window long enough that two back-to-back calls never straddle it on a slow runner.
        const limiter = new RedisRateLimiter(redis, { windowMs: 500, maxMessages: 1 });

        expect(await limiter.consume(contact)).toBe('allowed');
        expect(await limiter.consume(contact)).toBe('limited');
        await new Promise((resolve) => setTimeout(resolve, 600));
        expect(await limiter.consume(contact)).toBe('allowed');
    });
});
