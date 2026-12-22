import crypto from 'node:crypto';
import { logWarn } from './logger.ts';
import { errorMessage } from '../utils/errors.ts';
import type { RedisConnection } from '../utils/redisConnection.ts';

/**
 * Per-contact sliding-window rate limit, so one person cannot fire flows in a loop (flood).
 */
export interface RateLimiter {
    /**
     * Records an attempt. `limited` is the first one over the limit in the current window
     * (worth a notice); `still_limited` the ones after it.
     */
    consume(userId: string): Promise<RateLimitVerdict>;
    /** Drops contacts with no recent activity. A no-op where the store expires keys itself. */
    sweep(): void;
}

export type RateLimitVerdict = 'allowed' | 'limited' | 'still_limited';

export interface RateLimitOptions {
    windowMs: number;
    maxMessages: number;
}

function verdict(attempts: number, maxMessages: number): RateLimitVerdict {
    if (attempts <= maxMessages) return 'allowed';
    return attempts === maxMessages + 1 ? 'limited' : 'still_limited';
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

    async consume(userId: string): Promise<RateLimitVerdict> {
        const now = Date.now();
        const windowStart = now - this.windowMs;

        const recent = (this.hits.get(userId) ?? []).filter((ts) => ts > windowStart);
        // Past the first rejection nothing more is recorded: someone who keeps typing gets back
        // in once the window has passed, and the list never grows beyond maxMessages + 1.
        if (recent.length > this.maxMessages) {
            this.hits.set(userId, recent);
            return 'still_limited';
        }
        recent.push(now);
        this.hits.set(userId, recent);

        return verdict(recent.length, this.maxMessages);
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
 * Trims the window, then records and counts the attempt, in one round trip. Like the
 * in-memory limiter, nothing is recorded past the first rejection. The clock is Redis's own
 * (`TIME`), so instances with skewed clocks still agree on the window.
 */
const SLIDING_WINDOW_SCRIPT = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local window = tonumber(ARGV[1])
local max = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
if count > max then
    return count + 1
end
redis.call('ZADD', KEYS[1], now, now .. '-' .. ARGV[2])
redis.call('PEXPIRE', KEYS[1], window)
return count + 1
`;

/**
 * The same sliding window in a Redis sorted set per contact (score = timestamp), so every
 * instance shares the count. Keys expire with the window.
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

    async consume(userId: string): Promise<RateLimitVerdict> {
        try {
            await this.redis.ready;
            const count = await this.redis.client.eval(SLIDING_WINDOW_SCRIPT, {
                keys: [this.redis.key(`ratelimit:${userId}`)],
                arguments: [String(this.windowMs), crypto.randomUUID(), String(this.maxMessages)],
            });
            return verdict(Number(count), this.maxMessages);
        } catch (error) {
            logWarn('rate_limit_unavailable', { error: errorMessage(error) });
            return 'allowed';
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
