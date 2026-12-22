import dotenv from 'dotenv';
import { createBot } from './bot.ts';
import { loadConfig } from './config.ts';
import { startHttpServer } from './http/server.ts';
import { createShutdown } from './lifecycle.ts';
import { createProvider } from './messaging/index.ts';
import { configureLogger } from './middlewares/logger.ts';
import { connectRedis } from './utils/redisConnection.ts';

// Composition root: the only place that reads the environment, picks the channel,
// starts the HTTP server and handles shutdown.
dotenv.config({ quiet: true });
const config = loadConfig();
configureLogger(config.logging);

// One Redis client for sessions, webhook deduplication and rate limiting.
const redis =
    config.session.driver === 'redis'
        ? connectRedis(config.session.redisUrl, { keyPrefix: config.session.redisKeyPrefix })
        : undefined;
const provider = createProvider(config, { redis });
const bot = createBot(provider, { config, redis });
const server = startHttpServer({
    port: config.http.port,
    host: config.http.host,
    getStatus: bot.status,
    routes: [...(provider.routes ?? []), ...bot.routes],
});
// Without its port the bot has no webhook, /health or /metrics: exit so the platform restarts it.
server.once('error', () => {
    process.exit(1);
});

const shutdown = createShutdown({
    server,
    bot,
    redis,
    exit: (code) => process.exit(code),
});

process.once('SIGINT', (signal) => void shutdown(signal));
process.once('SIGTERM', (signal) => void shutdown(signal));

await bot.start();
