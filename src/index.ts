import dotenv from 'dotenv';
import { createBot } from './bot.ts';
import { loadConfig } from './config.ts';
import { closeHttpServer, startHttpServer } from './http/server.ts';
import { createProvider } from './messaging/index.ts';
import { configureLogger, logError, logWarn } from './middlewares/logger.ts';
import { errorMessage } from './utils/errors.ts';

// Composition root: the only place that reads the environment, picks the channel,
// starts the HTTP server and handles shutdown.
dotenv.config({ quiet: true });
const config = loadConfig();
configureLogger(config.logging);

const provider = createProvider(config);
const bot = createBot(provider, { config });
const server = startHttpServer({
    port: config.http.port,
    getStatus: bot.status,
    routes: [...(provider.routes ?? []), ...bot.routes],
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
    logWarn('shutting_down', { signal });
    try {
        await bot.stop();
        await closeHttpServer(server);
    } catch (error) {
        logError('shutdown_failed', { error: errorMessage(error) });
    } finally {
        process.exit(0);
    }
}

process.once('SIGINT', (signal) => void shutdown(signal));
process.once('SIGTERM', (signal) => void shutdown(signal));

await bot.start();
