import crypto from 'node:crypto';
import { logWarn } from './logger.ts';
import { errorMessage } from '../utils/errors.ts';
import type { RedisConnection } from '../utils/redisConnection.ts';

/**
 * Per-contact sliding-window rate limit, so one person cannot fire flows in a loop (flood).
 */
export interface RateLimiter {
    /** Records an attempt and tells whether the contact is still within the limit. */
    allow(userId: string): Promise<boolean>;
    /** Drops contacts with no recent activity. A no-op where the store expires keys itself. */
    sweep(): void;
}

export interface RateLimitOptions {
    windowMs: number;
    maxMessages: number;
}

/** Counts in this process only. With several instances, each one would count separately. */
export class InMemoryRateLimiter implements RateLimiter {
    readonly windowMs: number;
    readonly maxMessages: number;
    readonly hits = new Map<string, number[]>();

    constructor({ windowMs, maxMessages }: RateLimitOptions) {
        this.windowMs = windowMs;
        this.maxMessages = maxMessages;
    }

    async allow(userId: string): Promise<boolean> {
        const now = Date.now();
        const windowStart = now - this.windowMs;

        const recent = (this.hits.get(userId) ?? []).filter((ts) => ts > windowStart);
        recent.push(now);
        this.hits.set(userId, recent);

        return recent.length <= this.maxMessages;
    }

    sweep(): void {
        const windowStart = Date.now() - this.windowMs;
        for (const [userId, timestamps] of this.hits) {
            const recent = timestamps.filter((ts) => ts > windowStart);
            if (recent.length === 0) {
                this.hits.delete(userId);
            } else {
                this.hits.set(userId, recent);
            }
        }
    }
}

/**
 * The same sliding window in a Redis sorted set per contact (score = timestamp), updated in
 * one MULTI, so every instance shares the count. Keys expire with the window.
 *
 * If Redis fails the message is allowed: the limit protects against floods, and turning it
 * into an outage for every customer would be worse.
 */
export class RedisRateLimiter implements RateLimiter {
    private readonly redis: RedisConnection;
    private readonly windowMs: number;
    private readonly maxMessages: number;

    constructor(redis: RedisConnection, { windowMs, maxMessages }: RateLimitOptions) {
        this.redis = redis;
        this.windowMs = windowMs;
        this.maxMessages = maxMessages;
    }

    async allow(userId: string): Promise<boolean> {
        const key = `ratelimit:${userId}`;
        const now = Date.now();
        try {
            await this.redis.ready;
            const [, , count] = await this.redis.client
                .multi()
                .zRemRangeByScore(key, '-inf', now - this.windowMs)
                .zAdd(key, { score: now, value: `${String(now)}-${crypto.randomUUID()}` })
                .zCard(key)
                .pExpire(key, this.windowMs)
                .exec();
            return Number(count) <= this.maxMessages;
        } catch (error) {
            logWarn('rate_limit_unavailable', { error: errorMessage(error) });
            return true;
        }
    }

    sweep(): void {
        // Keys expire with the window; nothing to sweep.
    }
}

/** Shares the limit through Redis when a connection is given, in memory otherwise. */
export function createRateLimiter(options: RateLimitOptions, redis?: RedisConnection): RateLimiter {
    return redis ? new RedisRateLimiter(redis, options) : new InMemoryRateLimiter(options);
}
