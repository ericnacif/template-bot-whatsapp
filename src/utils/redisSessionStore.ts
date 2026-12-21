import type { ActiveHandoff, Session, SessionStore } from '../domain/types.ts';
import type { RedisClient, RedisConnection } from './redisConnection.ts';
import { connectRedis } from './redisConnection.ts';

/** Sorted set com os contatos em atendimento humano; o score é quando o bot volta a responder. */
const HANDOFFS_KEY = 'handoffs';

/**
 * Sessões persistidas em Redis, com expiração nativa (TTL).
 * Mesma interface do InMemorySessionStore: os fluxos não sabem qual driver está em uso.
 *
 * Os atendimentos humanos ficam também num sorted set, para listar e contar sem
 * varrer as chaves de sessão.
 */
export class RedisSessionStore implements SessionStore {
    private readonly ttlMs: number;
    private readonly ttlSeconds: number;
    private readonly client: RedisClient;
    private readonly ready: Promise<void>;
    private readonly ownedConnection: RedisConnection | undefined;

    /**
     * Pass `connection` to share a client (it stays open on `disconnect`), or `url` to let the
     * store open and close its own.
     */
    constructor(options: ({ connection: RedisConnection } | { url: string }) & { ttlMs: number }) {
        this.ownedConnection = 'url' in options ? connectRedis(options.url) : undefined;
        const connection = 'connection' in options ? options.connection : this.ownedConnection;
        if (!connection) throw new Error('RedisSessionStore needs a connection or a url.');
        this.client = connection.client;
        this.ready = connection.ready;
        this.ttlSeconds = Math.max(1, Math.round(options.ttlMs / 1000));
        this.ttlMs = this.ttlSeconds * 1000;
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
        const transaction = this.client.multi().set(this.key(userId), JSON.stringify(data), {
            expiration: { type: 'EX', value: this.ttlSeconds },
        });
        if (data.step === 'human_handoff' && data.handoffUntil !== undefined) {
            // A sessão pode expirar antes do fim do handoff; vale o que vier primeiro.
            const until = Math.min(data.handoffUntil, Date.now() + this.ttlMs);
            transaction.zAdd(HANDOFFS_KEY, { score: until, value: userId });
        } else {
            transaction.zRem(HANDOFFS_KEY, userId);
        }
        await transaction.exec();
        return data;
    }

    async reset(userId: string): Promise<void> {
        await this.ready;
        await this.client.multi().del(this.key(userId)).zRem(HANDOFFS_KEY, userId).exec();
    }

    async activeHandoffs(now: number): Promise<ActiveHandoff[]> {
        await this.ready;
        await this.client.zRemRangeByScore(HANDOFFS_KEY, '-inf', now);
        const entries = await this.client.zRangeWithScores(HANDOFFS_KEY, `(${now}`, '+inf', {
            BY: 'SCORE',
        });
        return entries.map(({ value, score }) => ({ contactId: value, until: score }));
    }

    /** O Redis expira as chaves sozinho via TTL; nada a varrer. */
    async sweep(): Promise<void> {
        await this.ready;
    }

    async disconnect(): Promise<void> {
        await this.ownedConnection?.close();
    }
}
