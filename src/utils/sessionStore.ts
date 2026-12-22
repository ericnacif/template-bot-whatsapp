import { defaultConfig } from '../config.ts';
import type { Config } from '../config.ts';
import type { ActiveHandoff, Session, SessionStore } from '../domain/types.ts';
import type { RedisConnection } from './redisConnection.ts';
import { RedisSessionStore } from './redisSessionStore.ts';

interface Entry {
    data: Session;
    updatedAt: number;
}

/**
 * In-memory sessions with expiry (TTL).
 *
 * Good for development and a single instance. To survive restarts or run
 * several instances, use the Redis driver (same interface).
 */
export class InMemorySessionStore implements SessionStore {
    readonly ttlMs: number;
    private readonly sessions = new Map<string, Entry>();

    constructor({ ttlMs = defaultConfig.session.ttlMs }: { ttlMs?: number } = {}) {
        this.ttlMs = ttlMs;
    }

    /** A session lasts `ttlMs` after its last write, or until its handoff ends if that is later. */
    private expiresAt({ data, updatedAt }: Entry): number {
        const ttlEnd = updatedAt + this.ttlMs;
        if (data.step === 'human_handoff' && data.handoffUntil !== undefined) {
            return Math.max(ttlEnd, data.handoffUntil);
        }
        return ttlEnd;
    }

    /**
     * Returns the user's session, creating a new one when missing or expired. Reading does not
     * renew it; like the Redis driver, only `set` does.
     */
    async get(userId: string): Promise<Session> {
        const now = Date.now();
        const existing = this.sessions.get(userId);

        if (existing && now <= this.expiresAt(existing)) return existing.data;

        const data: Session = { step: 'idle' };
        this.sessions.set(userId, { data, updatedAt: now });
        return data;
    }

    /** Persists the session state and renews the TTL. */
    async set(userId: string, data: Session): Promise<Session> {
        this.sessions.set(userId, { data, updatedAt: Date.now() });
        return data;
    }

    async reset(userId: string): Promise<void> {
        this.sessions.delete(userId);
    }

    async activeHandoffs(now: number): Promise<ActiveHandoff[]> {
        const active: ActiveHandoff[] = [];
        for (const [contactId, { data }] of this.sessions) {
            if (data.step !== 'human_handoff' || data.handoffUntil === undefined) continue;
            if (data.handoffUntil > now) active.push({ contactId, until: data.handoffUntil });
        }
        return active.sort((a, b) => a.until - b.until);
    }

    /** Removes expired sessions, so memory does not grow forever. */
    async sweep(): Promise<void> {
        const now = Date.now();
        for (const [userId, entry] of this.sessions) {
            if (now > this.expiresAt(entry)) {
                this.sessions.delete(userId);
            }
        }
    }
}

/** Creates the session store for `SESSION_DRIVER`. */
export function createSessionStore(
    { session }: Pick<Config, 'session'>,
    redis?: RedisConnection,
): SessionStore {
    if (session.driver === 'redis') {
        return redis
            ? new RedisSessionStore({ connection: redis, ttlMs: session.ttlMs })
            : new RedisSessionStore({
                  url: session.redisUrl,
                  keyPrefix: session.redisKeyPrefix,
                  ttlMs: session.ttlMs,
              });
    }
    return new InMemorySessionStore({ ttlMs: session.ttlMs });
}
