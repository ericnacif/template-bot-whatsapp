import crypto from 'node:crypto';
import type http from 'node:http';
import type { Config } from '../config.ts';
import type { IncomingMessage, MenuChoice } from '../domain/types.ts';
import type { HttpRoute } from '../http/server.ts';
import {
    BusyError,
    ByteBudget,
    PayloadTooLargeError,
    readBody,
    requestUrl,
    sendJson,
    sendText,
} from '../http/server.ts';
import { anonymizeUserId, logDebug, logError, logWarn } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';
import type { MessageDeduplicator } from './deduplicator.ts';
import { InMemoryDeduplicator } from './deduplicator.ts';
import type { MessageHandler, MessagingProvider } from './provider.ts';

const GRAPH_API_URL = 'https://graph.facebook.com';
/** Meta's documented maximum: "Webhook payloads can be up to 3 MB." */
const MAX_BODY_BYTES = 3 * 1024 * 1024;
/**
 * Memory for webhook bodies being read at once. The signature can only be checked on the whole
 * body, so anyone can send one: past this, new requests get a 503 (Meta retries those) instead
 * of the process growing until it is killed.
 */
const MAX_BUFFERED_BYTES = 8 * MAX_BODY_BYTES;
/** `X-Hub-Signature-256` as Meta sends it. */
const SIGNATURE_HEADER = /^sha256=[0-9a-f]{64}$/i;
/**
 * Longest wait honored from a `Retry-After` header. Meta asking for more means the retry
 * would fail too, so the send gives up instead of stalling the contact's queue.
 */
const MAX_RETRY_AFTER_MS = 30_000;

export interface CloudApiCredentials {
    accessToken: string;
    phoneNumberId: string;
    appSecret: string;
    verifyToken: string;
    graphApiVersion: string;
    webhookPath: string;
}

/** How a Graph API call is retried. */
export interface GraphRetryPolicy {
    /** Total attempts, the first one included. */
    attempts: number;
    /** Wait before the second attempt; it doubles after each failure (plus jitter). */
    baseDelayMs: number;
    /** Each attempt is aborted after this long. */
    timeoutMs: number;
}

export const DEFAULT_RETRY_POLICY: GraphRetryPolicy = {
    attempts: 3,
    baseDelayMs: 500,
    timeoutMs: 10_000,
};

export interface CloudApiProviderOptions extends CloudApiCredentials {
    /** Swaps `fetch` in tests. */
    fetch?: typeof fetch;
    /** Defaults to an in-memory set; use the Redis one with several instances. */
    deduplicator?: MessageDeduplicator;
    retry?: Partial<GraphRetryPolicy>;
    /** Swaps the wait between retries in tests. */
    sleep?: (ms: number) => Promise<void>;
}

/** Error from the Graph API, with the HTTP status when there was a response. */
export class GraphApiError extends Error {
    readonly status: number | undefined;
    /** Meta's own error code (`error.code` in the body), when the response had one. */
    readonly code: number | undefined;

    constructor(message: string, status?: number, code?: number) {
        super(message);
        this.name = 'GraphApiError';
        this.status = status;
        this.code = code;
    }
}

/** Reads `error.code` from a Graph API error body. */
function graphErrorCode(body: string): number | undefined {
    try {
        const parsed: unknown = JSON.parse(body);
        const code = isRecord(parsed) && isRecord(parsed.error) ? parsed.error.code : undefined;
        return typeof code === 'number' ? code : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Meta's codes for a request that is fine but must wait: app (4), account (80007) and
 * throughput (130429) rate limits, and too many messages to the same contact (131056). They
 * come with HTTP 400, so the status alone does not say the send should be retried.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes
 */
const RATE_LIMIT_CODES = new Set([4, 80007, 130429, 131056]);

/**
 * Codes for a malformed request: unsupported parameter or length (100), missing (131008) or
 * invalid (131009) parameter. Only these mean that the same menu as plain text can go through;
 * a rate limit, an unreachable number or a blocked account would fail as text too.
 */
const FORMAT_ERROR_CODES = new Set([100, 131008, 131009]);

/** Whether Meta refused the interactive message for its format. */
function isFormatRejection(error: unknown): error is GraphApiError {
    return (
        error instanceof GraphApiError &&
        error.status === 400 &&
        (error.code === undefined || FORMAT_ERROR_CODES.has(error.code))
    );
}

/** 429, 5xx and Meta's rate-limit codes are transient; other 4xx mean the request is wrong. */
function isRetryable(status: number, code: number | undefined): boolean {
    return status === 429 || status >= 500 || (code !== undefined && RATE_LIMIT_CODES.has(code));
}

/** `Retry-After` in seconds or as an HTTP date; `undefined` when absent or invalid. */
export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
    if (header === null || header.trim() === '') return undefined;
    const seconds = Number(header);
    const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
    if (!Number.isFinite(ms) || ms < 0) return undefined;
    return ms;
}

const defaultSleep = (ms: number) =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });

/** A webhook message reduced to what the bot needs (`entry[].changes[].value.messages[]`). */
export interface CloudInboundMessage {
    from: string;
    id: string;
    /** What the contact typed, or the id of the button or list row they tapped. */
    body: string;
    /** Original `type` of a message the bot cannot read, such as `image` or `audio`. */
    unsupportedType?: string;
}

/** Limits from the Cloud API reference for interactive messages. */
const INTERACTIVE_LIMITS = {
    bodyLength: 1024,
    buttons: 3,
    buttonTitleLength: 20,
    listRows: 10,
    rowTitleLength: 24,
    buttonIdLength: 256,
    rowIdLength: 200,
} as const;
const LIST_BUTTON_TEXT = 'Ver opções';

/**
 * Picks how to show a menu: up to 3 short options as reply buttons, up to 10 as a list, and
 * plain text past the limits (the menu text always lists the options as well).
 */
export function interactiveMenuPayload(
    body: string,
    choices: readonly MenuChoice[],
): Record<string, unknown> | undefined {
    const limits = INTERACTIVE_LIMITS;
    if (body.trim() === '' || body.length > limits.bodyLength || choices.length === 0) {
        return undefined;
    }
    // Meta rejects blank, padded or repeated titles; the plain-text menu has no such limits.
    const titles = choices.map(({ title }) => title);
    const clean = titles.every((title) => title !== '' && title.trim() === title);
    if (!clean || new Set(titles).size !== titles.length) return undefined;
    const fits = (titleMax: number, idMax: number) =>
        choices.every(({ id, title }) => title.length <= titleMax && id.length <= idMax);

    if (choices.length <= limits.buttons && fits(limits.buttonTitleLength, limits.buttonIdLength)) {
        return {
            type: 'button',
            body: { text: body },
            action: {
                buttons: choices.map(({ id, title }) => ({ type: 'reply', reply: { id, title } })),
            },
        };
    }
    if (choices.length <= limits.listRows && fits(limits.rowTitleLength, limits.rowIdLength)) {
        return {
            type: 'list',
            body: { text: body },
            action: { button: LIST_BUTTON_TEXT, sections: [{ rows: choices }] },
        };
    }
    return undefined;
}

/** Reads and checks the Cloud API credentials, with a clear error for each missing one. */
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
        throw new Error(`MESSAGING_PROVIDER=cloud requires: ${missing.join(', ')}.`);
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

/** Checks `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret) in constant time. */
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

function stringField(value: unknown, key: string): string | undefined {
    return isRecord(value) && typeof value[key] === 'string' ? value[key] : undefined;
}

/** Reads the body of a text, a reply button / list row tap or a template quick reply. */
function readMessage(value: unknown): CloudInboundMessage | undefined {
    if (!isRecord(value)) return undefined;
    const from = stringField(value, 'from');
    const id = stringField(value, 'id');
    const type = stringField(value, 'type');
    if (from === undefined || id === undefined || type === undefined) return undefined;

    let body: string | undefined;
    if (type === 'text') {
        body = stringField(value.text, 'body');
    } else if (type === 'interactive' && isRecord(value.interactive)) {
        const { interactive } = value;
        if (interactive.type === 'button_reply') body = stringField(interactive.button_reply, 'id');
        else if (interactive.type === 'list_reply')
            body = stringField(interactive.list_reply, 'id');
        else return { from, id, body: '', unsupportedType: 'interactive' };
    } else if (type === 'button') {
        body = stringField(value.button, 'payload') ?? stringField(value.button, 'text');
    } else if (type === 'reaction' || type === 'system' || type === 'request_welcome') {
        // Reactions, system notices (such as a number change) and the event Meta sends when a
        // contact opens the chat for the first time: nobody typed anything, so no answer.
        return undefined;
    } else {
        return { from, id, body: '', unsupportedType: type };
    }
    return body === undefined ? undefined : { from, id, body };
}

/**
 * Reads the messages of a Cloud API webhook payload: texts, taps on reply buttons and list
 * rows (as their id, so a button `1` works like typing `1`) and template quick replies.
 * Media, locations, contacts, other interactive replies and the messages Meta itself cannot
 * represent (`unsupported`) come back flagged with `unsupportedType`. Delivery statuses,
 * reactions and system notices are ignored.
 *
 * A webhook belongs to the Meta app, so it also receives events for every other number on the
 * app; with `phoneNumberId`, only messages sent to that number are returned.
 */
export function extractMessages(payload: unknown, phoneNumberId?: string): CloudInboundMessage[] {
    if (!isRecord(payload) || payload.object !== 'whatsapp_business_account') return [];
    return asArray(payload.entry)
        .flatMap((entry) => (isRecord(entry) ? asArray(entry.changes) : []))
        .filter((change) => isRecord(change) && change.field === 'messages')
        .flatMap((change) => {
            if (!isRecord(change) || !isRecord(change.value)) return [];
            const target = stringField(change.value.metadata, 'phone_number_id');
            if (phoneNumberId !== undefined && target !== phoneNumberId) {
                logDebug('cloud_message_other_number');
                return [];
            }
            return asArray(change.value.messages);
        })
        .map(readMessage)
        .filter((message) => message !== undefined);
}

/**
 * Logs replies Meta could not deliver (status `failed`), with Meta's error code and title only:
 * no phone number, no text. Other statuses (sent, delivered, read) are ignored, and so are
 * statuses of the app's other numbers when `phoneNumberId` is given.
 */
export function logFailedDeliveries(payload: unknown, phoneNumberId?: string): void {
    if (!isRecord(payload) || payload.object !== 'whatsapp_business_account') return;
    for (const entry of asArray(payload.entry)) {
        for (const change of isRecord(entry) ? asArray(entry.changes) : []) {
            if (!isRecord(change) || change.field !== 'messages' || !isRecord(change.value))
                continue;
            const target = stringField(change.value.metadata, 'phone_number_id');
            if (phoneNumberId !== undefined && target !== phoneNumberId) continue;
            for (const status of asArray(change.value.statuses)) {
                if (!isRecord(status) || status.status !== 'failed') continue;
                const [error] = asArray(status.errors);
                logWarn('cloud_delivery_failed', {
                    code: isRecord(error) ? error.code : undefined,
                    title: isRecord(error) ? error.title : undefined,
                });
            }
        }
    }
}

/** Meta rejects text messages longer than this. */
export const MAX_TEXT_LENGTH = 4096;

/**
 * Splits a text into parts of at most `limit` characters, preferring paragraph, line and word
 * breaks, so a long answer arrives as several messages instead of being rejected.
 */
export function splitText(text: string, limit: number): string[] {
    const parts: string[] = [];
    let rest = text;
    while (rest.length > limit) {
        const window = rest.slice(0, limit);
        let cut = window.lastIndexOf('\n');
        if (cut < limit / 2) cut = window.lastIndexOf(' ');
        if (cut < limit / 2) {
            cut = limit;
            // Never split an emoji (a surrogate pair) in half.
            if (/[\uD800-\uDBFF]/.test(window.charAt(cut - 1))) cut -= 1;
        }
        parts.push(rest.slice(0, cut).trimEnd());
        rest = rest.slice(cut).trimStart();
    }
    if (rest !== '' || parts.length === 0) parts.push(rest);
    return parts;
}

/**
 * Adapter for the WhatsApp Cloud API (Meta's official API).
 *
 * Receives messages on an HTTP webhook (`GET` verification and signed `POST` events)
 * and replies through the Graph API. No browser, no QR code.
 */
export class CloudApiProvider implements MessagingProvider {
    readonly name = 'cloud';
    readonly routes: readonly HttpRoute[];

    private readonly credentials: CloudApiCredentials;
    private readonly fetch: typeof fetch;
    private readonly deduplicator: MessageDeduplicator;
    private readonly retry: GraphRetryPolicy;
    private readonly sleep: (ms: number) => Promise<void>;
    private handler: MessageHandler | null = null;
    private running = false;
    private readonly pending = new Set<Promise<void>>();
    private readonly bodyBudget = new ByteBudget(MAX_BUFFERED_BYTES);

    constructor({
        fetch: fetchImpl = globalThis.fetch,
        deduplicator = new InMemoryDeduplicator(),
        retry,
        sleep = defaultSleep,
        ...credentials
    }: CloudApiProviderOptions) {
        this.credentials = credentials;
        this.fetch = fetchImpl;
        this.deduplicator = deduplicator;
        this.retry = { ...DEFAULT_RETRY_POLICY, ...retry };
        this.sleep = sleep;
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

    /** Waits for acknowledged webhooks that are still being processed. */
    async drain(): Promise<void> {
        while (this.pending.size > 0) {
            await Promise.allSettled([...this.pending]);
        }
    }

    /** Sends a text to the contact through the Graph API, split when it passes Meta's limit. */
    async sendText(to: string, body: string): Promise<void> {
        for (const part of splitText(body, MAX_TEXT_LENGTH)) {
            await this.postMessage({
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type: 'text',
                text: { preview_url: false, body: part },
            });
        }
    }

    /**
     * Sends a menu as reply buttons or a list when it fits, as text otherwise. If Meta rejects
     * the interactive message for its format, the menu goes out as text, which always lists the
     * options.
     */
    async sendMenu(to: string, body: string, choices: readonly MenuChoice[]): Promise<void> {
        const interactive = interactiveMenuPayload(body, choices);
        if (!interactive) {
            await this.sendText(to, body);
            return;
        }
        try {
            await this.postMessage({
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type: 'interactive',
                interactive,
            });
        } catch (error) {
            if (!isFormatRejection(error)) throw error;
            logWarn('interactive_menu_rejected', { status: error.status, code: error.code });
            await this.sendText(to, body);
        }
    }

    /**
     * POSTs to `/{phone-number-id}/messages`, retrying 429, 5xx, Meta's rate-limit codes,
     * timeouts and network errors
     * with exponential backoff (or the `Retry-After` Meta sends). Delivery is at least once:
     * a timed-out request may have gone through, and the retry can repeat that message.
     */
    private async postMessage(payload: Record<string, unknown>): Promise<void> {
        const { graphApiVersion, phoneNumberId, accessToken } = this.credentials;
        const url = `${GRAPH_API_URL}/${graphApiVersion}/${phoneNumberId}/messages`;

        for (let attempt = 1; ; attempt += 1) {
            let error: GraphApiError;
            let waitMs: number | undefined;
            try {
                const response = await this.fetch(url, {
                    method: 'POST',
                    headers: {
                        authorization: `Bearer ${accessToken}`,
                        'content-type': 'application/json',
                    },
                    body: JSON.stringify(payload),
                    signal: AbortSignal.timeout(this.retry.timeoutMs),
                });
                if (response.ok) {
                    // Release the connection for keep-alive; the body is not needed.
                    await response.body?.cancel();
                    return;
                }
                const text = await response.text();
                error = new GraphApiError(
                    `Graph API answered ${String(response.status)}: ${text.slice(0, 300)}`,
                    response.status,
                    graphErrorCode(text),
                );
                if (!isRetryable(response.status, error.code)) throw error;
                waitMs = retryAfterMs(response.headers.get('retry-after'));
                if (waitMs !== undefined && waitMs > MAX_RETRY_AFTER_MS) throw error;
            } catch (caught) {
                if (caught instanceof GraphApiError) throw caught;
                error = new GraphApiError(`Graph API request failed: ${errorMessage(caught)}`);
            }

            if (attempt >= this.retry.attempts) throw error;
            const backoff = this.retry.baseDelayMs * 2 ** (attempt - 1);
            const delay = waitMs ?? backoff + Math.random() * backoff * 0.2;
            logWarn('graph_api_retry', {
                attempt,
                status: error.status,
                delayMs: Math.round(delay),
            });
            await this.sleep(delay);
        }
    }

    /** Webhook verification Meta performs when the URL is saved in the dashboard. */
    private verifyWebhook(request: http.IncomingMessage, response: http.ServerResponse): void {
        const params = requestUrl(request)?.searchParams ?? new URLSearchParams();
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
        // Before start and during shutdown: a 503 makes Meta deliver the event again later,
        // while a 200 followed by a dropped message would lose it for good.
        if (!this.running || !this.handler) {
            sendJson(response, 503, { status: 'not_ready' });
            return;
        }
        // Meta always signs: a request without a well-formed signature is refused before its
        // body is read, so it costs no memory.
        const header = request.headers['x-hub-signature-256'];
        const signature =
            typeof header === 'string' && SIGNATURE_HEADER.test(header) ? header : undefined;
        if (!signature) {
            request.resume();
            logWarn('cloud_webhook_invalid_signature');
            sendJson(response, 403, { status: 'invalid_signature' });
            return;
        }

        let rawBody: Buffer;
        try {
            rawBody = await readBody(request, MAX_BODY_BYTES, this.bodyBudget);
        } catch (error) {
            if (error instanceof PayloadTooLargeError) {
                sendJson(response, 413, { status: 'payload_too_large' });
                return;
            }
            if (error instanceof BusyError) {
                logWarn('cloud_webhook_busy', { bufferedBytes: this.bodyBudget.usedBytes });
                response.setHeader('retry-after', '5');
                sendJson(response, 503, { status: 'busy' });
                return;
            }
            throw error;
        }

        if (!isValidSignature(rawBody, signature, this.credentials.appSecret)) {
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

        // Meta resends events that are not acknowledged quickly, so processing continues
        // after the 200.
        sendJson(response, 200, { status: 'received' });
        logFailedDeliveries(payload, this.credentials.phoneNumberId);
        for (const message of extractMessages(payload, this.credentials.phoneNumberId)) {
            const task = this.dispatch(message);
            this.pending.add(task);
            void task.finally(() => this.pending.delete(task));
        }
    }

    private async dispatch(cloudMessage: CloudInboundMessage): Promise<void> {
        if (!this.running || !this.handler) return;
        // Claimed before processing: a message whose processing fails is not retried, which
        // avoids replying twice when the failure happened after the reply went out.
        if (!(await this.deduplicator.claim(cloudMessage.id))) {
            logDebug('cloud_message_duplicate');
            return;
        }
        const handler = this.handler;

        const { from, body, unsupportedType } = cloudMessage;
        const message: IncomingMessage = {
            from,
            body,
            ...(unsupportedType === undefined ? {} : { unsupportedType }),
            reply: (text) => this.sendText(from, text),
            replyMenu: (text, choices) => this.sendMenu(from, text, choices),
        };

        await handler(message).catch((error: unknown) => {
            logError('cloud_message_failed', {
                userHash: anonymizeUserId(cloudMessage.from),
                error: errorMessage(error),
            });
        });
    }
}

function safeEqual(received: string, expected: string): boolean {
    const a = Buffer.from(received);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}
