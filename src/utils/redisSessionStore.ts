import { createClient } from 'redis';
import { config } from '../config.ts';
import type { Session, SessionStore } from '../domain/types.ts';
import { logError, logInfo } from '../middlewares/logger.ts';
import { errorMessage } from './errors.ts';

/**
 * Sessões persistidas em Redis, com expiração nativa (TTL).
 * Mesma interface do InMemorySessionStore: os fluxos não sabem qual driver está em uso.
 */
export class RedisSessionStore implements SessionStore {
    private readonly ttlSeconds: number;
    private readonly client: ReturnType<typeof createClient>;
    private readonly ready: Promise<void>;

    constructor({
        url = config.session.redisUrl,
        ttlMs = config.session.ttlMs,
    }: { url?: string; ttlMs?: number } = {}) {
        this.ttlSeconds = Math.max(1, Math.round(ttlMs / 1000));
        this.client = createClient({ url });
        this.client.on('error', (error: unknown) =>
            logError('redis_error', { error: errorMessage(error) }),
        );
        this.ready = this.client
            .connect()
            .then(() => logInfo('redis_connected'))
            .catch((error: unknown) =>
                logError('redis_connect_failed', { error: errorMessage(error) }),
            );
    }

    private key(userId: string): string {
        return `session:${userId}`;
    }

    async get(userId: string): Promise<Session> {
        await this.ready;
        const raw = await this.client.get(this.key(userId));
        if (!raw) return this.set(userId, { step: 'idle' });
        return JSON.parse(raw) as Session;
    }

    async set(userId: string, data: Session): Promise<Session> {
        await this.ready;
        await this.client.set(this.key(userId), JSON.stringify(data), {
            expiration: { type: 'EX', value: this.ttlSeconds },
        });
        return data;
    }

    async reset(userId: string): Promise<void> {
        await this.ready;
        await this.client.del(this.key(userId));
    }

    /** O Redis expira as chaves sozinho via TTL; nada a varrer. */
    async sweep(): Promise<void> {
        await this.ready;
    }

    async disconnect(): Promise<void> {
        try {
            await this.client.close();
        } catch (error) {
            logError('redis_disconnect_failed', { error: errorMessage(error) });
        }
    }
}
