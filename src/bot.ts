import { createAiProvider } from './ai/index.ts';
import type { AiProvider } from './ai/provider.ts';
import { defaultConfig } from './config.ts';
import type { Config } from './config.ts';
import { loadFlow } from './config/flowLoader.ts';
import type { IncomingMessage, LeadStore, SessionStore } from './domain/types.ts';
import { DEFAULT_HANDOFF_MINUTES } from './flows/configurableFlow.ts';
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
import type { ContactLock } from './utils/contactLock.ts';
import { createContactLock } from './utils/contactLock.ts';
import { createLeadStore } from './utils/leadStore.ts';
import { MESSAGES } from './utils/messages.ts';
import type { RedisConnection } from './utils/redisConnection.ts';
import { createSessionStore } from './utils/sessionStore.ts';

const SWEEP_INTERVAL_MS = 5 * 60 * 1000;
/** How long `stop()` waits for messages already in the queue before closing the stores. */
export const DEFAULT_DRAIN_TIMEOUT_MS = 8000;

/** Everything is optional: whatever is not given is built from the configuration. */
export interface BotDependencies {
    config: Config;
    flow: Flow;
    sessions: SessionStore;
    leads: LeadStore;
    rateLimiter: RateLimiter;
    router: MessageRouter;
    metrics: BotMetrics;
    /** Provider for `ai_reply` nodes; `undefined` turns AI off. */
    ai: AiProvider | undefined;
    /** Shared Redis client, used by the Redis drivers instead of opening their own. */
    redis: RedisConnection | undefined;
    /** How long `stop()` waits for queued messages; defaults to 8 seconds. */
    drainTimeoutMs: number;
    /** Serializes a contact's messages across instances; a Redis lock when `redis` is given. */
    contactLock: ContactLock;
}

export interface Bot {
    start: () => Promise<void>;
    stop: () => Promise<void>;
    status: () => HealthStatus;
    /** The bot's HTTP routes, such as `/metrics`. */
    routes: readonly HttpRoute[];
}

/**
 * Builds the bot on top of a messaging channel.
 *
 * Each message goes through: filter → rate limit → per-contact queue → router →
 * error reply, if anything fails. Channel-specific filters (groups, status)
 * live in the adapter. Messages from the same contact are processed in order;
 * different contacts, in parallel.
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
    // A test that injects its own router needs no flow file.
    const flow = overrides.flow ?? (overrides.router ? undefined : loadFlow(config.bot.flowFile));
    const router =
        overrides.router ??
        createRouter({
            flow: flow ?? loadFlow(config.bot.flowFile),
            sessions,
            leads,
            ai: 'ai' in overrides ? overrides.ai : createAiProvider(config),
            onLeadSaved: (lead) => {
                metrics.leadSaved(lead.flowId);
            },
        });
    const queue = new KeyedQueue();
    const contactLock = overrides.contactLock ?? createContactLock(overrides.redis);
    /** Messages between the channel and the queue (rate limit check), so shutdown waits for them. */
    const inFlight = new Set<Promise<void>>();
    let sweepTimer: NodeJS.Timeout | null = null;

    async function replySafely(message: IncomingMessage, text: string): Promise<void> {
        try {
            await message.reply(text);
        } catch {
            /* the channel failed to reply; the original cause was already logged */
        }
    }

    /** Whether a person is handling the contact; a failed lookup counts as no. */
    async function inHandoff(contact: string): Promise<boolean> {
        try {
            const session = await sessions.get(contact);
            return session.step === 'human_handoff' && (session.handoffUntil ?? 0) > Date.now();
        } catch {
            return false;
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

        const verdict = await rateLimiter.consume(message.from);
        if (verdict !== 'allowed') {
            metrics.messageRateLimited();
            logWarn('rate_limited', { userHash: anonymizeUserId(message.from) });
            // One notice per burst: answering every extra message would feed the flood. A contact
            // talking to a person gets none: the bot stays silent during a handoff.
            if (verdict === 'limited' && !(await inHandoff(message.from))) {
                await replySafely(message, MESSAGES.rateLimited);
            }
            return;
        }

        await queue.enqueue(message.from, () =>
            contactLock.run(message.from, () => process(message)),
        );
    }

    provider.onMessage((message) => {
        const task = handle(message);
        inFlight.add(task);
        return task.finally(() => inFlight.delete(task));
    });

    /** Everything accepted so far, from the channel to the end of processing. */
    async function idle(): Promise<void> {
        do {
            await provider.drain?.();
            await Promise.allSettled([...inFlight]);
            await queue.idle();
        } while (inFlight.size > 0 || queue.size() > 0);
    }

    const routes: HttpRoute[] = [metrics.route];
    if (config.admin.apiToken !== undefined) {
        routes.push(
            ...createAdminRoutes({
                token: config.admin.apiToken,
                leads,
                sessions,
                handoffMinutes: flow?.handoff?.durationMinutes ?? DEFAULT_HANDOFF_MINUTES,
            }),
        );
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
            provider.stopIntake?.();
            if (sweepTimer) clearInterval(sweepTimer);
            sweepTimer = null;
            // Finish what contacts are waiting for before the stores go away, within a limit.
            const drainTimeoutMs = overrides.drainTimeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
            let drainTimer: NodeJS.Timeout | undefined;
            const drained = await Promise.race([
                idle().then(() => true),
                new Promise<boolean>((resolve) => {
                    drainTimer = setTimeout(() => resolve(false), drainTimeoutMs);
                }),
            ]);
            clearTimeout(drainTimer);
            if (!drained) logWarn('shutdown_drain_timeout', { queueSize: queue.size() });
            await provider.stop();
            await sessions.disconnect?.();
            await leads.close?.();
        },

        status: () => {
            const channelReady = provider.isReady();
            const redis = overrides.redis;
            const redisReady = redis?.isReady() ?? true;
            return {
                ready: channelReady && redisReady,
                provider: provider.name,
                channelReady,
                ...(redis ? { redis: redisReady ? 'connected' : 'disconnected' } : {}),
                queueSize: queue.size(),
            } satisfies HealthStatus;
        },

        routes,
    };
}
