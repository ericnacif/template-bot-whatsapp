import qrcode from 'qrcode-terminal';
import wwebjs from 'whatsapp-web.js';
import { defaultConfig } from '../config.ts';
import type { IncomingMessage } from '../domain/types.ts';
import { logError, logInfo, logWarn } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';
import { shouldIgnore } from '../utils/messageFilter.ts';
import type { MessageHandler, MessagingProvider } from './provider.ts';

/** Parte do `Client` do whatsapp-web.js que o adaptador usa; permite testar sem navegador. */
export interface WwebjsClient {
    on(event: 'qr', listener: (qr: string) => void): unknown;
    on(event: 'ready' | 'auth_failure', listener: () => void): unknown;
    on(event: 'disconnected', listener: (reason: string) => void): unknown;
    on(event: 'message', listener: (message: IncomingMessage) => void): unknown;
    initialize(): Promise<void>;
    destroy(): Promise<void>;
}

export interface WwebjsProviderOptions {
    client?: WwebjsClient;
    /** Chromium used by Puppeteer when `client` is not given (the system one in containers). */
    browserPath?: string | undefined;
    initialDelayMs?: number;
    maxDelayMs?: number;
}

function createDefaultClient(browserPath: string | undefined): WwebjsClient {
    return new wwebjs.Client({
        authStrategy: new wwebjs.LocalAuth(),
        puppeteer: {
            headless: true,
            executablePath: browserPath,
            args: ['--no-sandbox', '--disable-setuid-sandbox'],
        },
    });
}

/**
 * Adaptador para o WhatsApp Web (whatsapp-web.js): QR Code no terminal,
 * sessão local persistida e reconexão com backoff exponencial.
 */
export class WwebjsProvider implements MessagingProvider {
    readonly name = 'wwebjs';

    private readonly client: WwebjsClient;
    private readonly initialDelayMs: number;
    private readonly maxDelayMs: number;
    private handler: MessageHandler | null = null;
    private ready = false;
    private stopped = false;
    private initializing = false;
    private reconnectTimer: NodeJS.Timeout | null = null;
    private reconnectDelay: number;

    constructor({
        browserPath,
        client = createDefaultClient(browserPath),
        initialDelayMs = defaultConfig.reconnect.initialDelayMs,
        maxDelayMs = defaultConfig.reconnect.maxDelayMs,
    }: WwebjsProviderOptions = {}) {
        this.client = client;
        this.initialDelayMs = initialDelayMs;
        this.maxDelayMs = maxDelayMs;
        this.reconnectDelay = initialDelayMs;
        this.bindEvents();
    }

    onMessage(handler: MessageHandler): void {
        this.handler = handler;
    }

    async start(): Promise<void> {
        this.stopped = false;
        await this.initialize();
    }

    async stop(): Promise<void> {
        if (this.stopped) return;
        this.stopped = true;
        this.ready = false;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        await this.client.destroy();
    }

    isReady(): boolean {
        return this.ready;
    }

    private bindEvents(): void {
        this.client.on('qr', (qr) => {
            console.log('\n📱 Escaneie o QR Code abaixo com o seu WhatsApp:\n');
            qrcode.generate(qr, { small: true });
        });

        this.client.on('ready', () => {
            this.ready = true;
            this.reconnectDelay = this.initialDelayMs;
            logInfo('client_ready', { provider: this.name });
        });

        this.client.on('auth_failure', () => {
            this.ready = false;
            logError('auth_failure', {
                hint: 'Apague a pasta .wwebjs_auth e escaneie o QR Code de novo.',
            });
        });

        this.client.on('disconnected', (reason) => {
            this.ready = false;
            logWarn('client_disconnected', { reason });
            this.scheduleReconnect();
        });

        // Grupos, status, canais e mensagens próprias não são conversas com clientes.
        this.client.on('message', (message) => {
            if (shouldIgnore(message)) return;
            void this.handler?.(message);
        });
    }

    private async initialize(): Promise<void> {
        if (this.initializing || this.stopped) return;
        this.initializing = true;
        try {
            await this.client.initialize();
        } catch (error) {
            logError('client_initialize_failed', { error: errorMessage(error) });
            this.scheduleReconnect();
        } finally {
            this.initializing = false;
        }
    }

    private scheduleReconnect(): void {
        if (this.stopped || this.reconnectTimer) return;
        const delayMs = this.reconnectDelay;
        logWarn('client_reconnect_scheduled', { delayMs });

        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            void this.initialize();
        }, delayMs);
        this.reconnectTimer.unref();
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxDelayMs);
    }
}
