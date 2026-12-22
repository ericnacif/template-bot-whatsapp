import crypto from 'node:crypto';
import { logWarn } from '../middlewares/logger.ts';
import { errorMessage } from './errors.ts';
import type { RedisConnection } from './redisConnection.ts';

/**
 * Runs one contact's messages one at a time across instances. Within a process the per-contact
 * queue already does this; with several instances behind a load balancer, two webhooks from
 * the same contact can land on different instances and race on the same session.
 */
export interface ContactLock {
    run<T>(contactId: string, task: () => Promise<T>): Promise<T>;
}

/** One instance: the per-contact queue is enough. */
export const noContactLock: ContactLock = {
    run: (_contactId, task) => task(),
};

const RELEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0
`;

export interface RedisContactLockOptions {
    /** The lock expires on its own after this long, in case an instance dies holding it. */
    ttlMs?: number;
    /** How long to wait for another instance before processing anyway. */
    waitMs?: number;
    retryMs?: number;
}

/**
 * `SET NX PX` with a random token, released only by its owner. If Redis fails or the wait runs
 * out, the message is processed anyway: a rare race is better than a contact with no answer.
 */
export class RedisContactLock implements ContactLock {
    private readonly redis: RedisConnection;
    private readonly ttlMs: number;
    private readonly waitMs: number;
    private readonly retryMs: number;

    constructor(
        redis: RedisConnection,
        { ttlMs = 60_000, waitMs = 15_000, retryMs = 50 }: RedisContactLockOptions = {},
    ) {
        this.redis = redis;
        this.ttlMs = ttlMs;
        this.waitMs = waitMs;
        this.retryMs = retryMs;
    }

    async run<T>(contactId: string, task: () => Promise<T>): Promise<T> {
        const key = this.redis.key(`lock:contact:${contactId}`);
        const token = crypto.randomUUID();
        const acquired = await this.acquire(key, token);
        try {
            return await task();
        } finally {
            if (acquired) await this.release(key, token);
        }
    }

    private async acquire(key: string, token: string): Promise<boolean> {
        const deadline = Date.now() + this.waitMs;
        try {
            await this.redis.ready;
            for (;;) {
                const result = await this.redis.client.set(key, token, {
                    condition: 'NX',
                    expiration: { type: 'PX', value: this.ttlMs },
                });
                if (result === 'OK') return true;
                if (Date.now() >= deadline) {
                    logWarn('contact_lock_timeout');
                    return false;
                }
                await new Promise((resolve) => setTimeout(resolve, this.retryMs));
            }
        } catch (error) {
            logWarn('contact_lock_unavailable', { error: errorMessage(error) });
            return false;
        }
    }

    private async release(key: string, token: string): Promise<void> {
        try {
            await this.redis.client.eval(RELEASE_SCRIPT, { keys: [key], arguments: [token] });
        } catch (error) {
            logWarn('contact_lock_release_failed', { error: errorMessage(error) });
        }
    }
}

export function createContactLock(redis?: RedisConnection): ContactLock {
    return redis ? new RedisContactLock(redis) : noContactLock;
}
