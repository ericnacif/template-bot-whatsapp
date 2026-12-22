import { logWarn } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';
import type { RedisConnection } from '../utils/redisConnection.ts';

/**
 * Meta delivers webhooks at least once, so the same message id can arrive twice: after a
 * slow response, a restart or on another instance behind the load balancer.
 */
export interface MessageDeduplicator {
    /** Returns `true` only the first time `id` is claimed, across every instance sharing it. */
    claim(id: string): Promise<boolean>;
}

/** Remembers the most recent ids of this process. Enough for a single instance. */
export class InMemoryDeduplicator implements MessageDeduplicator {
    private readonly seen = new Set<string>();
    private readonly limit: number;

    constructor(limit = 1000) {
        this.limit = limit;
    }

    async claim(id: string): Promise<boolean> {
        if (this.seen.has(id)) return false;
        this.seen.add(id);
        if (this.seen.size > this.limit) {
            const oldest = this.seen.values().next().value;
            if (oldest !== undefined) this.seen.delete(oldest);
        }
        return true;
    }
}

/** Meta retries a failed delivery for up to a few days; a day covers every realistic resend. */
export const DEFAULT_TTL_SECONDS = 24 * 60 * 60;

/**
 * Claims ids with `SET NX`, so restarts and parallel instances agree on what was handled.
 * If Redis is unavailable the message is processed anyway: a rare duplicate reply is better
 * than silently dropping a customer's message.
 */
export class RedisDeduplicator implements MessageDeduplicator {
    private readonly redis: RedisConnection;
    private readonly ttlSeconds: number;

    constructor(redis: RedisConnection, ttlSeconds = DEFAULT_TTL_SECONDS) {
        this.redis = redis;
        this.ttlSeconds = ttlSeconds;
    }

    async claim(id: string): Promise<boolean> {
        try {
            await this.redis.ready;
            const result = await this.redis.client.set(this.redis.key(`webhook:seen:${id}`), '1', {
                condition: 'NX',
                expiration: { type: 'EX', value: this.ttlSeconds },
            });
            return result === 'OK';
        } catch (error) {
            logWarn('dedup_unavailable', { error: errorMessage(error) });
            return true;
        }
    }
}
