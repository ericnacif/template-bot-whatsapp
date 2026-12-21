import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    InMemoryRateLimiter,
    RedisRateLimiter,
    createRateLimiter,
} from '../src/middlewares/rateLimiter.ts';
import type { RedisConnection } from '../src/utils/redisConnection.ts';
import { connectRedis } from '../src/utils/redisConnection.ts';
import { redisDatabaseUrl } from './helpers.ts';

describe('InMemoryRateLimiter', () => {
    it('allows messages within the limit', async () => {
        const limiter = new InMemoryRateLimiter({ windowMs: 1000, maxMessages: 3 });
        expect(await limiter.allow('u1')).toBe(true);
        expect(await limiter.allow('u1')).toBe(true);
        expect(await limiter.allow('u1')).toBe(true);
    });

    it('blocks once the limit is exceeded within the window', async () => {
        const limiter = new InMemoryRateLimiter({ windowMs: 1000, maxMessages: 2 });
        expect(await limiter.allow('u1')).toBe(true);
        expect(await limiter.allow('u1')).toBe(true);
        expect(await limiter.allow('u1')).toBe(false);
    });

    it('keeps a separate limit per contact', async () => {
        const limiter = new InMemoryRateLimiter({ windowMs: 1000, maxMessages: 1 });
        expect(await limiter.allow('u1')).toBe(true);
        expect(await limiter.allow('u2')).toBe(true);
        expect(await limiter.allow('u1')).toBe(false);
    });

    it('sweeps contacts with no recent activity', async () => {
        // With a negative window, every hit is already old.
        const limiter = new InMemoryRateLimiter({ windowMs: -1, maxMessages: 5 });
        await limiter.allow('u1');
        expect(limiter.hits.has('u1')).toBe(true);
        limiter.sweep();
        expect(limiter.hits.has('u1')).toBe(false);
    });
});

describe('createRateLimiter', () => {
    it('uses Redis only when a connection is given', () => {
        const options = { windowMs: 1000, maxMessages: 1 };
        const redis = { client: {}, ready: Promise.resolve() } as unknown as RedisConnection;

        expect(createRateLimiter(options, redis)).toBeInstanceOf(RedisRateLimiter);
        expect(createRateLimiter(options)).toBeInstanceOf(InMemoryRateLimiter);
    });
});

describe('RedisRateLimiter', () => {
    it('lets the message through when Redis fails', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const broken = {
            ready: Promise.resolve(),
            client: {
                multi: () => {
                    throw new Error('ECONNREFUSED');
                },
            },
        } as unknown as RedisConnection;

        const limiter = new RedisRateLimiter(broken, { windowMs: 1000, maxMessages: 1 });
        expect(await limiter.allow('u1')).toBe(true);
        vi.restoreAllMocks();
    });
});

// Database 2, so the session store tests (which flush database 0) cannot interfere.
const url = process.env.REDIS_URL && redisDatabaseUrl(process.env.REDIS_URL, 2);

describe.skipIf(!url)('RedisRateLimiter (integration)', () => {
    let redis: RedisConnection;

    beforeAll(async () => {
        redis = connectRedis(url ?? '');
        await redis.ready;
    });

    afterAll(async () => {
        await redis.close();
    });

    it('shares the count between instances and expires it with the window', async () => {
        const contact = `contact-${String(Date.now())}`;
        const options = { windowMs: 60_000, maxMessages: 2 };
        const first = new RedisRateLimiter(redis, options);
        const second = new RedisRateLimiter(redis, options);

        expect(await first.allow(contact)).toBe(true);
        expect(await second.allow(contact)).toBe(true);
        expect(await first.allow(contact)).toBe(false);
        expect(await redis.client.pTTL(`ratelimit:${contact}`)).toBeGreaterThan(0);
    });

    it('forgets hits older than the window', async () => {
        const contact = `contact-old-${String(Date.now())}`;
        const limiter = new RedisRateLimiter(redis, { windowMs: 50, maxMessages: 1 });

        expect(await limiter.allow(contact)).toBe(true);
        expect(await limiter.allow(contact)).toBe(false);
        await new Promise((resolve) => setTimeout(resolve, 80));
        expect(await limiter.allow(contact)).toBe(true);
    });
});
