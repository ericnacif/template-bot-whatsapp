import qrcode from 'qrcode-terminal';
import wwebjs from 'whatsapp-web.js';
import { config } from './config.ts';
import type { IncomingMessage } from './domain/types.ts';
import { handleMessage } from './flows/router.ts';
import { closeHealthServer, startHealthServer } from './health/server.ts';
import { anonymizeUserId, logError, logInfo, logWarn } from './middlewares/logger.ts';
import { rateLimiter } from './middlewares/rateLimiter.ts';
import { errorMessage } from './utils/errors.ts';
import { KeyedQueue } from './utils/keyedQueue.ts';
import { shouldIgnore } from './utils/messageFilter.ts';
import { MESSAGES } from './utils/messages.ts';
import { sessionStore } from './utils/sessionStore.ts';

const { Client, LocalAuth } = wwebjs;

const messageQueue = new KeyedQueue();
let whatsappReady = false;
let shuttingDown = false;
let initializing = false;
let reconnectTimer: NodeJS.Timeout | null = null;
let reconnectDelay = config.reconnect.initialDelayMs;

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        headless: true,
        executablePath: config.whatsapp.browserPath,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
    },
});

client.on('qr', (qr: string) => {
    console.log('\n📱 Escaneie o QR Code abaixo com o seu WhatsApp:\n');
    qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
    whatsappReady = true;
    reconnectDelay = config.reconnect.initialDelayMs;
    logInfo('client_ready');
    console.log('✅ Bot conectado e pronto para atender!');
});

client.on('auth_failure', () => {
    whatsappReady = false;
    logError('auth_failure');
    console.error('❌ Falha na autenticação. Delete a pasta .wwebjs_auth e tente novamente.');
});

client.on('disconnected', (reason: string) => {
    whatsappReady = false;
    logWarn('client_disconnected', { reason });
    scheduleReconnect();
});

const healthServer = config.health.enabled
    ? startHealthServer({
          getStatus: () => ({ ready: whatsappReady, queueSize: messageQueue.size() }),
      })
    : null;

async function processMessage(message: IncomingMessage): Promise<void> {
    if (shouldIgnore(message)) return;

    if (!rateLimiter.allow(message.from)) {
        logWarn('rate_limited', { userHash: anonymizeUserId(message.from) });
        try {
            await message.reply(MESSAGES.rateLimited);
        } catch {
            /* ignora falha ao avisar sobre limite */
        }
        return;
    }

    try {
        await handleMessage(message);
    } catch (error) {
        logError('message_processing_failed', {
            userHash: anonymizeUserId(message.from),
            error: errorMessage(error),
            stack: error instanceof Error ? error.stack : undefined,
        });
        try {
            await message.reply(MESSAGES.error);
        } catch {
            /* não conseguiu avisar o usuário; já registramos o erro original */
        }
    }
}

client.on('message', (message: IncomingMessage) => {
    messageQueue
        .enqueue(message.from, () => processMessage(message))
        .catch((error: unknown) => {
            logError('message_queue_failed', {
                userHash: anonymizeUserId(message.from),
                error: errorMessage(error),
            });
        });
});

// Limpa periodicamente sessões e registros antigos para evitar vazamento de memória.
const sweepInterval = setInterval(
    () => {
        void sessionStore.sweep();
        rateLimiter.sweep();
    },
    5 * 60 * 1000,
);
sweepInterval.unref();

async function initializeClient(): Promise<void> {
    if (initializing || shuttingDown) return;
    initializing = true;

    try {
        await client.initialize();
    } catch (error) {
        logError('client_initialize_failed', { error: errorMessage(error) });
        scheduleReconnect();
    } finally {
        initializing = false;
    }
}

function scheduleReconnect(): void {
    if (shuttingDown || reconnectTimer) return;
    const delayMs = reconnectDelay;
    logWarn('client_reconnect_scheduled', { delayMs });

    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void initializeClient();
    }, delayMs);
    reconnectTimer.unref();
    reconnectDelay = Math.min(reconnectDelay * 2, config.reconnect.maxDelayMs);
}

async function shutdown(signal: NodeJS.Signals): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logWarn('shutting_down', { signal });
    clearInterval(sweepInterval);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    try {
        await client.destroy();
        await sessionStore.disconnect?.();
        await closeHealthServer(healthServer);
    } catch (error) {
        logError('shutdown_failed', { error: errorMessage(error) });
    } finally {
        process.exit(0);
    }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

void initializeClient();
