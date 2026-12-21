import { createBot } from './bot.ts';
import { config } from './config.ts';
import { closeHealthServer, startHealthServer } from './health/server.ts';
import { WwebjsProvider } from './messaging/wwebjsProvider.ts';
import { logError, logWarn } from './middlewares/logger.ts';
import { errorMessage } from './utils/errors.ts';

// Ponto de montagem: escolhe o canal, liga o health check e trata o desligamento.
const bot = createBot(new WwebjsProvider());
const health = config.health.enabled ? startHealthServer({ getStatus: bot.status }) : null;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
    logWarn('shutting_down', { signal });
    try {
        await bot.stop();
        await closeHealthServer(health);
    } catch (error) {
        logError('shutdown_failed', { error: errorMessage(error) });
    } finally {
        process.exit(0);
    }
}

process.once('SIGINT', (signal) => void shutdown(signal));
process.once('SIGTERM', (signal) => void shutdown(signal));

await bot.start();
