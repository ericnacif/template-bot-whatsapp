import { config } from '../config.ts';
import type { Config } from '../config.ts';
import type { Session, SessionStore } from '../domain/types.ts';
import { RedisSessionStore } from './redisSessionStore.ts';

interface Entry {
    data: Session;
    updatedAt: number;
}

/**
 * Sessões em memória com expiração (TTL).
 *
 * Bom para desenvolvimento e para uma única instância. Para sobreviver a
 * reinícios ou rodar várias instâncias, use o driver Redis (mesma interface).
 */
export class InMemorySessionStore implements SessionStore {
    readonly ttlMs: number;
    private readonly sessions = new Map<string, Entry>();

    constructor({ ttlMs = config.session.ttlMs }: { ttlMs?: number } = {}) {
        this.ttlMs = ttlMs;
    }

    /** Retorna a sessão do usuário, criando uma nova se não existir ou se expirou. */
    async get(userId: string): Promise<Session> {
        const now = Date.now();
        const existing = this.sessions.get(userId);

        if (existing && now - existing.updatedAt <= this.ttlMs) {
            existing.updatedAt = now;
            return existing.data;
        }

        const data: Session = { step: 'idle' };
        this.sessions.set(userId, { data, updatedAt: now });
        return data;
    }

    /** Persiste o estado da sessão e renova o TTL. */
    async set(userId: string, data: Session): Promise<Session> {
        this.sessions.set(userId, { data, updatedAt: Date.now() });
        return data;
    }

    async reset(userId: string): Promise<void> {
        this.sessions.delete(userId);
    }

    /** Remove sessões expiradas, evitando crescimento indefinido de memória. */
    async sweep(): Promise<void> {
        const now = Date.now();
        for (const [userId, entry] of this.sessions) {
            if (now - entry.updatedAt > this.ttlMs) {
                this.sessions.delete(userId);
            }
        }
    }
}

/** Cria o store de sessão conforme `SESSION_DRIVER`. */
export function createSessionStore({ session }: Pick<Config, 'session'> = config): SessionStore {
    if (session.driver === 'redis') {
        return new RedisSessionStore({ url: session.redisUrl, ttlMs: session.ttlMs });
    }
    return new InMemorySessionStore({ ttlMs: session.ttlMs });
}
