import { createClient } from 'redis';
import { logError, logInfo } from '../middlewares/logger.ts';
import { errorMessage } from './errors.ts';

/** Longest pause between reconnection attempts while Redis is down. */
const MAX_RECONNECT_DELAY_MS = 5000;

function createRedisClient(url: string) {
    return createClient({
        url,
        // Commands fail at once while disconnected instead of queueing forever, so callers
        // that fail open (deduplication, rate limiting) actually get the chance to.
        disableOfflineQueue: true,
        socket: {
            connectTimeout: 5000,
            reconnectStrategy: (retries: number) =>
                Math.min(100 * 2 ** retries, MAX_RECONNECT_DELAY_MS),
        },
    });
}

export type RedisClient = ReturnType<typeof createRedisClient>;

/** One Redis client shared by sessions, webhook deduplication and rate limiting. */
export interface RedisConnection {
    readonly client: RedisClient;
    /**
     * Settles once the first connection attempt succeeds or fails. It never rejects: while
     * Redis is down, commands are refused and the client keeps reconnecting in the background.
     */
    readonly ready: Promise<void>;
    /** Whether commands can be sent right now. */
    isReady(): boolean;
    /** Prefixes a key with `REDIS_KEY_PREFIX`, so several bots can share one Redis. */
    key(name: string): string;
    close(): Promise<void>;
}

export function connectRedis(
    url: string,
    { keyPrefix = '' }: { keyPrefix?: string } = {},
): RedisConnection {
    const client = createRedisClient(url);
    let firstAttemptDone: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
        firstAttemptDone = resolve;
    });

    client.on('ready', () => {
        logInfo('redis_connected');
        firstAttemptDone();
    });
    client.on('error', (error: unknown) => {
        logError('redis_error', { error: errorMessage(error) });
        firstAttemptDone();
    });
    client.connect().catch((error: unknown) => {
        logError('redis_connect_failed', { error: errorMessage(error) });
        firstAttemptDone();
    });

    return {
        client,
        ready,
        isReady: () => client.isReady,
        key: (name) => `${keyPrefix}${name}`,
        close: async () => {
            try {
                if (client.isReady) {
                    await client.close();
                } else if (client.isOpen) {
                    // Still trying to (re)connect: there is nothing to flush, so stop at once.
                    client.destroy();
                }
            } catch (error) {
                logError('redis_disconnect_failed', { error: errorMessage(error) });
            }
        },
    };
}
