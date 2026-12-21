import crypto from 'node:crypto';
import type http from 'node:http';
import type { Config } from '../config.ts';
import type { IncomingMessage } from '../domain/types.ts';
import type { HttpRoute } from '../http/server.ts';
import { PayloadTooLargeError, readBody, sendJson, sendText } from '../http/server.ts';
import { anonymizeUserId, logDebug, logError, logWarn } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';
import type { MessageHandler, MessagingProvider } from './provider.ts';

const GRAPH_API_URL = 'https://graph.facebook.com';
const MAX_BODY_BYTES = 1024 * 1024;
const SEEN_MESSAGE_LIMIT = 1000;

export interface CloudApiCredentials {
    accessToken: string;
    phoneNumberId: string;
    appSecret: string;
    verifyToken: string;
    graphApiVersion: string;
    webhookPath: string;
}

export interface CloudApiProviderOptions extends CloudApiCredentials {
    /** Permite trocar o `fetch` nos testes. */
    fetch?: typeof fetch;
}

/** Mensagem de texto como chega no webhook (`entry[].changes[].value.messages[]`). */
interface CloudTextMessage {
    from: string;
    id: string;
    type: 'text';
    text: { body: string };
}

/** Lê e confere as credenciais da Cloud API, com um erro claro para cada uma que faltar. */
export function cloudCredentialsFromConfig({ cloud }: Pick<Config, 'cloud'>): CloudApiCredentials {
    const required = {
        accessToken: ['CLOUD_API_ACCESS_TOKEN', cloud.accessToken],
        phoneNumberId: ['CLOUD_API_PHONE_NUMBER_ID', cloud.phoneNumberId],
        appSecret: ['CLOUD_API_APP_SECRET', cloud.appSecret],
        verifyToken: ['CLOUD_API_VERIFY_TOKEN', cloud.verifyToken],
    } as const;
    const missing = Object.values(required)
        .filter(([, value]) => !value)
        .map(([name]) => name);
    if (missing.length > 0) {
        throw new Error(`MESSAGING_PROVIDER=cloud exige as variáveis: ${missing.join(', ')}.`);
    }
    return {
        accessToken: cloud.accessToken ?? '',
        phoneNumberId: cloud.phoneNumberId ?? '',
        appSecret: cloud.appSecret ?? '',
        verifyToken: cloud.verifyToken ?? '',
        graphApiVersion: cloud.graphApiVersion,
        webhookPath: cloud.webhookPath,
    };
}

/** Confere `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com o app secret) em tempo constante. */
export function isValidSignature(
    rawBody: Buffer,
    header: string | undefined,
    appSecret: string,
): boolean {
    if (!header?.startsWith('sha256=')) return false;
    const received = Buffer.from(header.slice('sha256='.length), 'hex');
    const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
    return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

function isTextMessage(value: unknown): value is CloudTextMessage {
    return (
        isRecord(value) &&
        value.type === 'text' &&
        typeof value.from === 'string' &&
        typeof value.id === 'string' &&
        isRecord(value.text) &&
        typeof value.text.body === 'string'
    );
}

/**
 * Extrai as mensagens de texto de um payload de webhook da Cloud API.
 * Status de entrega, reações e mídia são ignorados.
 */
export function extractTextMessages(payload: unknown): CloudTextMessage[] {
    if (!isRecord(payload) || payload.object !== 'whatsapp_business_account') return [];
    return asArray(payload.entry)
        .flatMap((entry) => (isRecord(entry) ? asArray(entry.changes) : []))
        .filter((change) => isRecord(change) && change.field === 'messages')
        .flatMap((change) =>
            isRecord(change) && isRecord(change.value) ? asArray(change.value.messages) : [],
        )
        .filter(isTextMessage);
}

/**
 * Adaptador para a WhatsApp Cloud API (API oficial da Meta).
 *
 * Recebe mensagens por webhook HTTP (verificação `GET` e eventos `POST` assinados)
 * e responde pela Graph API. Não usa navegador nem QR Code.
 */
export class CloudApiProvider implements MessagingProvider {
    readonly name = 'cloud';
    readonly routes: readonly HttpRoute[];

    private readonly credentials: CloudApiCredentials;
    private readonly fetch: typeof fetch;
    private readonly seenMessageIds = new Set<string>();
    private handler: MessageHandler | null = null;
    private running = false;

    constructor({ fetch: fetchImpl = globalThis.fetch, ...credentials }: CloudApiProviderOptions) {
        this.credentials = credentials;
        this.fetch = fetchImpl;
        this.routes = [
            {
                method: 'GET',
                path: credentials.webhookPath,
                handle: (request, response) => {
                    this.verifyWebhook(request, response);
                },
            },
            {
                method: 'POST',
                path: credentials.webhookPath,
                handle: (request, response) => this.receiveWebhook(request, response),
            },
        ];
    }

    onMessage(handler: MessageHandler): void {
        this.handler = handler;
    }

    async start(): Promise<void> {
        this.running = true;
    }

    async stop(): Promise<void> {
        this.running = false;
    }

    isReady(): boolean {
        return this.running;
    }

    /** Envia um texto ao contato pela Graph API. */
    async sendText(to: string, body: string): Promise<void> {
        const { graphApiVersion, phoneNumberId, accessToken } = this.credentials;
        const response = await this.fetch(
            `${GRAPH_API_URL}/${graphApiVersion}/${phoneNumberId}/messages`,
            {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${accessToken}`,
                    'content-type': 'application/json',
                },
                body: JSON.stringify({
                    messaging_product: 'whatsapp',
                    recipient_type: 'individual',
                    to,
                    type: 'text',
                    text: { preview_url: false, body },
                }),
            },
        );
        if (!response.ok) {
            const detail = await response.text();
            throw new Error(`Graph API respondeu ${response.status}: ${detail.slice(0, 300)}`);
        }
    }

    /** Verificação do webhook feita pela Meta ao salvar a URL no painel. */
    private verifyWebhook(request: http.IncomingMessage, response: http.ServerResponse): void {
        const params = new URL(request.url ?? '/', 'http://localhost').searchParams;
        const mode = params.get('hub.mode');
        const token = params.get('hub.verify_token') ?? '';
        const challenge = params.get('hub.challenge') ?? '';

        if (mode === 'subscribe' && safeEqual(token, this.credentials.verifyToken)) {
            sendText(response, 200, challenge);
            return;
        }
        logWarn('cloud_webhook_verification_failed');
        sendText(response, 403, 'Forbidden');
    }

    private async receiveWebhook(
        request: http.IncomingMessage,
        response: http.ServerResponse,
    ): Promise<void> {
        let rawBody: Buffer;
        try {
            rawBody = await readBody(request, MAX_BODY_BYTES);
        } catch (error) {
            if (error instanceof PayloadTooLargeError) {
                sendJson(response, 413, { status: 'payload_too_large' });
                return;
            }
            throw error;
        }

        const signature = request.headers['x-hub-signature-256'];
        if (
            !isValidSignature(
                rawBody,
                typeof signature === 'string' ? signature : undefined,
                this.credentials.appSecret,
            )
        ) {
            logWarn('cloud_webhook_invalid_signature');
            sendJson(response, 403, { status: 'invalid_signature' });
            return;
        }

        let payload: unknown;
        try {
            payload = JSON.parse(rawBody.toString('utf8'));
        } catch {
            sendJson(response, 400, { status: 'invalid_json' });
            return;
        }

        // A Meta reenvia eventos sem 200 rápido; o processamento continua depois da resposta.
        sendJson(response, 200, { status: 'received' });
        for (const message of extractTextMessages(payload)) {
            this.dispatch(message);
        }
    }

    private dispatch(cloudMessage: CloudTextMessage): void {
        if (!this.running || !this.handler) return;
        if (this.isDuplicate(cloudMessage.id)) {
            logDebug('cloud_message_duplicate');
            return;
        }

        const message: IncomingMessage = {
            from: cloudMessage.from,
            body: cloudMessage.text.body,
            reply: (text) => this.sendText(cloudMessage.from, text),
        };

        this.handler(message).catch((error: unknown) => {
            logError('cloud_message_failed', {
                userHash: anonymizeUserId(cloudMessage.from),
                error: errorMessage(error),
            });
        });
    }

    /** A Meta pode entregar o mesmo evento mais de uma vez; guarda os últimos ids vistos. */
    private isDuplicate(id: string): boolean {
        if (this.seenMessageIds.has(id)) return true;
        this.seenMessageIds.add(id);
        if (this.seenMessageIds.size > SEEN_MESSAGE_LIMIT) {
            const oldest = this.seenMessageIds.values().next().value;
            if (oldest !== undefined) this.seenMessageIds.delete(oldest);
        }
        return false;
    }
}

function safeEqual(received: string, expected: string): boolean {
    const a = Buffer.from(received);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}
