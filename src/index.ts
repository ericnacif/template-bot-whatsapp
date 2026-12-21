import { createBot } from './bot.ts';
import { config } from './config.ts';
import { closeHttpServer, startHttpServer } from './http/server.ts';
import { createProvider } from './messaging/index.ts';
import { logError, logWarn } from './middlewares/logger.ts';
import { errorMessage } from './utils/errors.ts';

// Ponto de montagem: escolhe o canal, liga o servidor HTTP e trata o desligamento.
const provider = createProvider(config);
const bot = createBot(provider);
const server = startHttpServer({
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
