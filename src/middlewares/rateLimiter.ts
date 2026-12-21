import { config } from '../config.ts';

/**
 * Rate limiter por usuário, com janela deslizante em memória.
 * Evita que uma pessoa dispare muitos fluxos em sequência (flood).
 */
export class RateLimiter {
    readonly windowMs: number;
    readonly maxMessages: number;
    readonly hits = new Map<string, number[]>();

    constructor({
        windowMs = config.rateLimit.windowMs,
        maxMessages = config.rateLimit.maxMessages,
    }: { windowMs?: number; maxMessages?: number } = {}) {
        this.windowMs = windowMs;
        this.maxMessages = maxMessages;
    }

    /** Registra uma tentativa e informa se o usuário está dentro do limite. */
    allow(userId: string): boolean {
        const now = Date.now();
        const windowStart = now - this.windowMs;

        const recent = (this.hits.get(userId) ?? []).filter((ts) => ts > windowStart);
        recent.push(now);
        this.hits.set(userId, recent);

        return recent.length <= this.maxMessages;
    }

    /** Remove usuários sem atividade recente, para o Map não crescer indefinidamente. */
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

export const rateLimiter = new RateLimiter();
