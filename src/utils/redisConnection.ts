import { createClient } from 'redis';
import { logError, logInfo } from '../middlewares/logger.ts';
import { errorMessage } from './errors.ts';

function createRedisClient(url: string) {
    return createClient({ url });
}

export type RedisClient = ReturnType<typeof createRedisClient>;

/** One Redis client shared by sessions, webhook deduplication and rate limiting. */
export interface RedisConnection {
    readonly client: RedisClient;
    /** Resolves once the first connection attempt ends; commands issued earlier are queued. */
    readonly ready: Promise<void>;
    close(): Promise<void>;
}

export function connectRedis(url: string): RedisConnection {
    const client = createRedisClient(url);
    client.on('error', (error: unknown) => {
        logError('redis_error', { error: errorMessage(error) });
    });
    const ready = client
        .connect()
        .then(() => {
            logInfo('redis_connected');
        })
        .catch((error: unknown) => {
            logError('redis_connect_failed', { error: errorMessage(error) });
        });

    return {
        client,
        ready,
        close: async () => {
            try {
                await ready;
                if (client.isOpen) await client.close();
            } catch (error) {
                logError('redis_disconnect_failed', { error: errorMessage(error) });
            }
        },
    };
}
