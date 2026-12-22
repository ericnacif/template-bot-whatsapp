import { existsSync } from 'node:fs';
import qrcode from 'qrcode-terminal';
import wwebjs from 'whatsapp-web.js';
import { defaultConfig } from '../config.ts';
import type { IncomingMessage } from '../domain/types.ts';
import { logError, logInfo, logWarn } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';
import { shouldIgnore } from '../utils/messageFilter.ts';
import type { MessageHandler, MessagingProvider } from './provider.ts';
import { installPuppeteerCompat } from './puppeteerCompat.ts';

/** A whatsapp-web.js message: the bot's fields plus its `type` (`chat` for text). */
export type WwebjsMessage = IncomingMessage & { readonly type?: string };

/** Where Debian (and the Docker image) installs Chromium. */
const SYSTEM_CHROMIUM = '/usr/bin/chromium';

/** Types whose `body` is what the contact typed or tapped. */
const TEXT_TYPES = new Set(['chat', 'buttons_response', 'list_response', 'template_button_reply']);

/** Events WhatsApp delivers as messages that nobody typed: never answered. */
const SYSTEM_TYPES = new Set([
    'revoked',
    'unknown',
    'reaction',
    'protocol',
    'ciphertext',
    'debug',
    'call_log',
    'e2e_notification',
    'notification',
    'notification_template',
    'broadcast_notification',
    'group_notification',
    'gp2',
]);

/**
 * Text passes as it is; system events are dropped (`undefined`); anything else a person sends
 * (media, albums, video notes, events, polls, types WhatsApp adds later) is flagged like on the
 * Cloud API, so the bot says it only reads text and a caption is never taken as a choice.
 */
function toIncoming(message: WwebjsMessage): IncomingMessage | undefined {
    if (message.type === undefined || TEXT_TYPES.has(message.type)) return message;
    if (SYSTEM_TYPES.has(message.type)) return undefined;
    return {
        from: message.from,
        body: '',
        unsupportedType: message.type,
        ...(message.fromMe === undefined ? {} : { fromMe: message.fromMe }),
        ...(message.isStatus === undefined ? {} : { isStatus: message.isStatus }),
        ...(message.broadcast === undefined ? {} : { broadcast: message.broadcast }),
        reply: (text) => message.reply(text),
    };
}

/** The part of whatsapp-web.js's `Client` the adapter uses; lets tests run without a browser. */
export interface WwebjsClient {
    on(event: 'qr', listener: (qr: string) => void): unknown;
    on(event: 'ready' | 'auth_failure', listener: () => void): unknown;
    on(event: 'disconnected', listener: (reason: string) => void): unknown;
    on(event: 'message', listener: (message: WwebjsMessage) => void): unknown;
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

/**
 * The system Chromium when Puppeteer was told not to download its own (the Docker image sets
 * PUPPETEER_SKIP_DOWNLOAD and installs /usr/bin/chromium). Elsewhere Puppeteer picks its own.
 */
export function systemBrowserPath(
    env: NodeJS.ProcessEnv = process.env,
    exists: (path: string) => boolean = existsSync,
): string | undefined {
    if (env.PUPPETEER_EXECUTABLE_PATH) return env.PUPPETEER_EXECUTABLE_PATH;
    if (env.PUPPETEER_SKIP_DOWNLOAD !== 'true') return undefined;
    return exists(SYSTEM_CHROMIUM) ? SYSTEM_CHROMIUM : undefined;
}

function createDefaultClient(browserPath: string | undefined): WwebjsClient {
    installPuppeteerCompat();
    // An empty value (an `.env` line with nothing after `=`, passed by Compose's env_file)
    // replaces the image's path, and Puppeteer reads `''` as "use my own Chrome", which the
    // image never downloads. Treat empty as unset and fall back to the system browser.
    if (process.env.PUPPETEER_EXECUTABLE_PATH === '') delete process.env.PUPPETEER_EXECUTABLE_PATH;
    return new wwebjs.Client({
        authStrategy: new wwebjs.LocalAuth(),
        // The default cache folder (./.wwebjs_cache) is not writable by the image's user, and
        // whatsapp-web.js writes it right after the QR scan; a failure there stops `ready`.
        // Keep it next to the session, in the volume the bot already owns.
        webVersionCache: { type: 'local', path: '.wwebjs_auth/web-cache' },
        puppeteer: {
            headless: true,
            executablePath: browserPath ?? systemBrowserPath(),
            args: ['--no-sandbox', '--disable-setuid-sandbox'],
        },
    });
}

/**
 * Adapter for WhatsApp Web (whatsapp-web.js): QR code in the terminal,
 * a persisted local session and reconnection with exponential backoff.
 */
export class WwebjsProvider implements MessagingProvider {
    readonly name = 'wwebjs';

    private readonly client: WwebjsClient;
    private readonly initialDelayMs: number;
    private readonly maxDelayMs: number;
    private handler: MessageHandler | null = null;
    private ready = false;
    private stopped = false;
    private intakeStopped = false;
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
        this.intakeStopped = false;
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

    stopIntake(): void {
        this.intakeStopped = true;
    }

    private bindEvents(): void {
        this.client.on('qr', (qr) => {
            console.log('\n📱 Scan the QR code below with WhatsApp (Linked devices):\n');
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
                hint: 'Delete the .wwebjs_auth folder and scan the QR code again.',
            });
        });

        this.client.on('disconnected', (reason) => {
            this.ready = false;
            logWarn('client_disconnected', { reason });
            this.scheduleReconnect();
        });

        // Groups, status updates, channels and our own messages are not customer conversations.
        this.client.on('message', (raw) => {
            const message = toIncoming(raw);
            if (!message || shouldIgnore(message)) return;
            if (this.intakeStopped) {
                logWarn('message_ignored_shutting_down');
                return;
            }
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

    /**
     * whatsapp-web.js leaves Chromium running after a logout or a failed `initialize()`;
     * starting again without closing it would launch a second browser on the same profile.
     */
    private async reconnect(): Promise<void> {
        if (this.stopped) return;
        try {
            await this.client.destroy();
        } catch (error) {
            logWarn('client_destroy_failed', { error: errorMessage(error) });
        }
        await this.initialize();
    }

    private scheduleReconnect(): void {
        if (this.stopped || this.reconnectTimer) return;
        const delayMs = this.reconnectDelay;
        logWarn('client_reconnect_scheduled', { delayMs });

        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            void this.reconnect();
        }, delayMs);
        this.reconnectTimer.unref();
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxDelayMs);
    }
}
