import { createAiProvider } from './ai/index.ts';
import type { AiProvider } from './ai/provider.ts';
import { defaultConfig } from './config.ts';
import type { Config } from './config.ts';
import { loadFlow } from './config/flowLoader.ts';
import type { IncomingMessage, LeadStore, SessionStore } from './domain/types.ts';
import { createRouter } from './flows/router.ts';
import type { MessageRouter } from './flows/router.ts';
import type { Flow } from './flows/types.ts';
import { createAdminRoutes } from './http/adminApi.ts';
import type { HealthStatus, HttpRoute } from './http/server.ts';
import type { MessagingProvider } from './messaging/provider.ts';
import { anonymizeUserId, logError, logWarn } from './middlewares/logger.ts';
import { BotMetrics } from './observability/metrics.ts';
import type { RateLimiter } from './middlewares/rateLimiter.ts';
import { createRateLimiter } from './middlewares/rateLimiter.ts';
import { errorMessage } from './utils/errors.ts';
import { KeyedQueue } from './utils/keyedQueue.ts';
import { createLeadStore } from './utils/leadStore.ts';
import { MESSAGES } from './utils/messages.ts';
import type { RedisConnection } from './utils/redisConnection.ts';
import { createSessionStore } from './utils/sessionStore.ts';

const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

/** Tudo é opcional: o que não for informado é criado a partir da configuração. */
export interface BotDependencies {
    config: Config;
    flow: Flow;
    sessions: SessionStore;
    leads: LeadStore;
    rateLimiter: RateLimiter;
    router: MessageRouter;
    metrics: BotMetrics;
    /** Provedor dos nodes `ai_reply`; `undefined` desliga a IA. */
    ai: AiProvider | undefined;
    /** Shared Redis client, used by the Redis drivers instead of opening their own. */
    redis: RedisConnection | undefined;
}

export interface Bot {
    start: () => Promise<void>;
    stop: () => Promise<void>;
    status: () => HealthStatus;
    /** Rotas HTTP do bot, como o `/metrics`. */
    routes: readonly HttpRoute[];
}

/**
 * Monta o bot sobre um canal de mensagens.
 *
 * Cada mensagem passa por: filtro → rate limit → fila por contato → router →
 * resposta de erro, se algo falhar. Filtros próprios do canal (grupos, status)
 * ficam no adaptador. Mensagens do mesmo contato são processadas
 * em ordem; contatos diferentes, em paralelo.
 */
export function createBot(
    provider: MessagingProvider,
    overrides: Partial<BotDependencies> = {},
): Bot {
    const config = overrides.config ?? defaultConfig;
    const sessions = overrides.sessions ?? createSessionStore(config, overrides.redis);
    const leads = overrides.leads ?? createLeadStore(config);
    const rateLimiter =
        overrides.rateLimiter ?? createRateLimiter(config.rateLimit, overrides.redis);
    const metrics =
        overrides.metrics ??
        new BotMetrics({
            token: config.metrics.token,
            countActiveHandoffs: async () => (await sessions.activeHandoffs(Date.now())).length,
        });
    const router =
        overrides.router ??
        createRouter({
            flow: overrides.flow ?? loadFlow(config.bot.flowFile),
            sessions,
            leads,
            ai: 'ai' in overrides ? overrides.ai : createAiProvider(config),
            onLeadSaved: (lead) => {
                metrics.leadSaved(lead.flowId);
            },
        });
    const queue = new KeyedQueue();
    let sweepTimer: NodeJS.Timeout | null = null;

    async function replySafely(message: IncomingMessage, text: string): Promise<void> {
        try {
            await message.reply(text);
        } catch {
            /* o canal falhou ao responder; o motivo original já foi registrado */
        }
    }

    async function process(message: IncomingMessage): Promise<void> {
        const userHash = anonymizeUserId(message.from);
        const stopTimer = metrics.startProcessingTimer();
        try {
            await router(message);
        } catch (error) {
            metrics.messageFailed();
            logError('message_processing_failed', {
                userHash,
                error: errorMessage(error),
                stack: error instanceof Error ? error.stack : undefined,
            });
            await replySafely(message, MESSAGES.error);
        } finally {
            stopTimer();
        }
    }

    async function handle(message: IncomingMessage): Promise<void> {
        const empty = message.body.trim() === '' && message.unsupportedType === undefined;
        if (message.fromMe || empty) return;
        metrics.messageReceived();

        if (!(await rateLimiter.allow(message.from))) {
            metrics.messageRateLimited();
            logWarn('rate_limited', { userHash: anonymizeUserId(message.from) });
            await replySafely(message, MESSAGES.rateLimited);
            return;
        }

        await queue.enqueue(message.from, () => process(message));
    }

    provider.onMessage(handle);

    const routes: HttpRoute[] = [metrics.route];
    if (config.admin.apiToken !== undefined) {
        routes.push(...createAdminRoutes({ token: config.admin.apiToken, leads, sessions }));
    }

    return {
        start: async () => {
            sweepTimer ??= setInterval(() => {
                void sessions.sweep();
                rateLimiter.sweep();
            }, SWEEP_INTERVAL_MS);
            sweepTimer.unref();
            await leads.init?.();
            await provider.start();
        },

        stop: async () => {
            if (sweepTimer) clearInterval(sweepTimer);
            sweepTimer = null;
            await provider.stop();
            await sessions.disconnect?.();
            await leads.close?.();
        },

        status: () => ({
            ready: provider.isReady(),
            provider: provider.name,
            queueSize: queue.size(),
        }),

        routes,
    };
}
