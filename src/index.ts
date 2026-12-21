import dotenv from 'dotenv';
import { createBot } from './bot.ts';
import { loadConfig } from './config.ts';
import { closeHttpServer, startHttpServer } from './http/server.ts';
import { createProvider } from './messaging/index.ts';
import { configureLogger, logError, logWarn } from './middlewares/logger.ts';
import { errorMessage } from './utils/errors.ts';
import { connectRedis } from './utils/redisConnection.ts';

// Composition root: the only place that reads the environment, picks the channel,
// starts the HTTP server and handles shutdown.
dotenv.config({ quiet: true });
const config = loadConfig();
configureLogger(config.logging);

// One Redis client for sessions, webhook deduplication and rate limiting.
const redis = config.session.driver === 'redis' ? connectRedis(config.session.redisUrl) : undefined;
const provider = createProvider(config, { redis });
const bot = createBot(provider, { config, redis });
const server = startHttpServer({
    port: config.http.port,
    getStatus: bot.status,
    routes: [...(provider.routes ?? []), ...bot.routes],
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
    logWarn('shutting_down', { signal });
    try {
        // Stop taking webhooks first (Meta retries them later), then finish queued messages,
        // then close the channel and the stores.
        await closeHttpServer(server);
        await bot.stop();
        await redis?.close();
    } catch (error) {
        logError('shutdown_failed', { error: errorMessage(error) });
    } finally {
        process.exit(0);
    }
}

process.once('SIGINT', (signal) => void shutdown(signal));
process.once('SIGTERM', (signal) => void shutdown(signal));

await bot.start();
