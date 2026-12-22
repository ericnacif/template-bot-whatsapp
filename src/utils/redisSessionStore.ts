import type { ActiveHandoff, Session, SessionStore } from '../domain/types.ts';
import type { RedisClient, RedisConnection } from './redisConnection.ts';
import { connectRedis } from './redisConnection.ts';
import { anonymizeUserId, logWarn } from '../middlewares/logger.ts';

/** Sorted set of contacts with a person; the score is when the bot answers again. */
const HANDOFFS_KEY = 'handoffs';

function isSession(value: unknown): value is Session {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { step?: unknown }).step === 'string'
    );
}

/**
 * Sessions persisted in Redis, with native expiry (TTL).
 * Same interface as InMemorySessionStore: flows do not know which driver is in use.
 *
 * Human handoffs also go in a sorted set, to list and count them without
 * scanning the session keys.
 */
export class RedisSessionStore implements SessionStore {
    private readonly ttlSeconds: number;
    private readonly connection: RedisConnection;
    private readonly ownedConnection: RedisConnection | undefined;

    /**
     * Pass `connection` to share a client (it stays open on `disconnect`), or `url` to let the
     * store open and close its own.
     */
    constructor(
        options: ({ connection: RedisConnection } | { url: string; keyPrefix?: string }) & {
            ttlMs: number;
        },
    ) {
        this.ownedConnection =
            'url' in options
                ? connectRedis(options.url, { keyPrefix: options.keyPrefix ?? '' })
                : undefined;
        const connection = 'connection' in options ? options.connection : this.ownedConnection;
        if (!connection) throw new Error('RedisSessionStore needs a connection or a url.');
        this.connection = connection;
        this.ttlSeconds = Math.max(1, Math.round(options.ttlMs / 1000));
    }

    private get client(): RedisClient {
        return this.connection.client;
    }

    private key(userId: string): string {
        return this.connection.key(`session:${userId}`);
    }

    private get handoffsKey(): string {
        return this.connection.key(HANDOFFS_KEY);
    }

    async get(userId: string): Promise<Session> {
        await this.connection.ready;
        const raw = await this.client.get(this.key(userId));
        if (!raw) return this.set(userId, { step: 'idle' });
        try {
            const parsed: unknown = JSON.parse(raw);
            if (isSession(parsed)) return parsed;
        } catch {
            /* handled below */
        }
        // A corrupt or outdated value would fail every message until it expired: start over.
        logWarn('session_invalid', { userHash: anonymizeUserId(userId) });
        return this.set(userId, { step: 'idle' });
    }

    async set(userId: string, data: Session): Promise<Session> {
        await this.connection.ready;
        const handoff = data.step === 'human_handoff' && data.handoffUntil !== undefined;
        // During a handoff the bot stays silent and writes nothing, so the key must outlive it.
        const ttlSeconds =
            handoff && data.handoffUntil !== undefined
                ? Math.max(this.ttlSeconds, Math.ceil((data.handoffUntil - Date.now()) / 1000))
                : this.ttlSeconds;
        const transaction = this.client.multi().set(this.key(userId), JSON.stringify(data), {
            expiration: { type: 'EX', value: ttlSeconds },
        });
        if (handoff && data.handoffUntil !== undefined) {
            transaction.zAdd(this.handoffsKey, { score: data.handoffUntil, value: userId });
        } else {
            transaction.zRem(this.handoffsKey, userId);
        }
        await transaction.exec();
        return data;
    }

    async reset(userId: string): Promise<void> {
        await this.connection.ready;
        await this.client.multi().del(this.key(userId)).zRem(this.handoffsKey, userId).exec();
    }

    async activeHandoffs(now: number): Promise<ActiveHandoff[]> {
        await this.connection.ready;
        await this.client.zRemRangeByScore(this.handoffsKey, '-inf', now);
        const entries = await this.client.zRangeWithScores(this.handoffsKey, `(${now}`, '+inf', {
            BY: 'SCORE',
        });
        return entries.map(({ value, score }) => ({ contactId: value, until: score }));
    }

    /** Redis expires the keys through TTL; nothing to sweep. */
    async sweep(): Promise<void> {
        await this.connection.ready;
    }

    async disconnect(): Promise<void> {
        await this.ownedConnection?.close();
    }
}
