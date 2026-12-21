import { createClient } from 'redis';
import { defaultConfig } from '../config.ts';
import type { ActiveHandoff, Session, SessionStore } from '../domain/types.ts';
import { logError, logInfo } from '../middlewares/logger.ts';
import { errorMessage } from './errors.ts';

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
    private readonly client: ReturnType<typeof createClient>;
    private readonly ready: Promise<void>;

    constructor({
        url = defaultConfig.session.redisUrl,
        ttlMs = defaultConfig.session.ttlMs,
    }: { url?: string; ttlMs?: number } = {}) {
        this.ttlSeconds = Math.max(1, Math.round(ttlMs / 1000));
        this.ttlMs = this.ttlSeconds * 1000;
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
        try {
            await this.client.close();
        } catch (error) {
            logError('redis_disconnect_failed', { error: errorMessage(error) });
        }
    }
}
