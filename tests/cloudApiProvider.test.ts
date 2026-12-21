import crypto from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBot } from '../src/bot.ts';
import { loadFlow } from '../src/config/flowLoader.ts';
import { closeHttpServer, startHttpServer } from '../src/http/server.ts';
import type { CloudApiCredentials } from '../src/messaging/cloudApiProvider.ts';
import {
    CloudApiProvider,
    cloudCredentialsFromConfig,
    extractMessages,
    interactiveMenuPayload,
    isValidSignature,
    retryAfterMs,
} from '../src/messaging/cloudApiProvider.ts';
import { InMemoryRateLimiter } from '../src/middlewares/rateLimiter.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';

// Payload de exemplo da documentação da Meta (webhook "messages", tipo text).
const fixture = readFileSync(
    new URL('./fixtures/cloud-text-message.json', import.meta.url),
    'utf8',
);
const payload = JSON.parse(fixture) as unknown;

const credentials: CloudApiCredentials = {
    accessToken: 'token-de-teste',
    phoneNumberId: '106540352242922',
    appSecret: 'segredo-do-app',
    verifyToken: 'token-de-verificacao',
    graphApiVersion: 'v26.0',
    webhookPath: '/webhook',
};

function sign(body: string, secret = credentials.appSecret): string {
    return `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
}

const graphOk = () => new Response(JSON.stringify({ messages: [{ id: 'wamid.resposta' }] }));

describe('CloudApiProvider', () => {
    let server: http.Server;
    let baseUrl: string;
    let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
    let provider: CloudApiProvider;

    beforeEach(async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => graphOk());
        provider = new CloudApiProvider({ ...credentials, fetch: fetchMock });
        const bot = createBot(provider, {
            flow: loadFlow('config/flows/default.json'),
            sessions: new InMemorySessionStore(),
            leads: new MemoryLeadStore(),
            rateLimiter: new InMemoryRateLimiter({ windowMs: 1000, maxMessages: 100 }),
        });
        await bot.start();
        server = startHttpServer({ port: 0, getStatus: bot.status, routes: provider.routes });
        await once(server, 'listening');
        baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    });

    afterEach(async () => {
        await closeHttpServer(server);
        vi.restoreAllMocks();
    });

    function postWebhook(body: string, signature?: string): Promise<Response> {
        const headers: Record<string, string> = { 'content-type': 'application/json' };
        if (signature) headers['x-hub-signature-256'] = signature;
        return fetch(`${baseUrl}/webhook`, { method: 'POST', headers, body });
    }

    async function waitForGraphCalls(count: number): Promise<void> {
        await vi.waitFor(() => {
            expect(fetchMock).toHaveBeenCalledTimes(count);
        });
    }

    it('responde ao desafio de verificação do webhook com o token certo', async () => {
        const query =
            'hub.mode=subscribe&hub.verify_token=token-de-verificacao&hub.challenge=1158201444';
        const response = await fetch(`${baseUrl}/webhook?${query}`);
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('1158201444');
    });

    it('recusa a verificação com token errado (403)', async () => {
        const query = 'hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1158201444';
        const response = await fetch(`${baseUrl}/webhook?${query}`);
        expect(response.status).toBe(403);
    });

    it('rejeita um POST com assinatura inválida (403) e não processa a mensagem', async () => {
        const response = await postWebhook(fixture, sign(fixture, 'outro-segredo'));
        expect(response.status).toBe(403);

        const unsigned = await postWebhook(fixture);
        expect(unsigned.status).toBe(403);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('converte o payload de exemplo da Meta e responde pela Graph API', async () => {
        const response = await postWebhook(fixture, sign(fixture));
        expect(response.status).toBe(200);

        await waitForGraphCalls(1);
        const [url, init] = fetchMock.mock.calls[0] ?? [];
        expect(url).toBe('https://graph.facebook.com/v26.0/106540352242922/messages');
        expect(init?.headers).toMatchObject({ authorization: 'Bearer token-de-teste' });
        const body = JSON.parse(init?.body as string) as Record<string, unknown>;
        expect(body).toMatchObject({
            messaging_product: 'whatsapp',
            to: '16505551234',
            type: 'text',
            text: { body: expect.stringContaining('Para começar') as unknown },
        });
    });

    function textPayload(id: string, body: string): string {
        const copy = JSON.parse(fixture) as {
            entry: {
                changes: { value: { messages: { id: string; text: { body: string } }[] } }[];
            }[];
        };
        const message = copy.entry[0]?.changes[0]?.value.messages[0];
        if (message) {
            message.id = id;
            message.text.body = body;
        }
        return JSON.stringify(copy);
    }

    function graphBody(call: number): Record<string, unknown> {
        return JSON.parse(fetchMock.mock.calls[call]?.[1]?.body as string) as Record<
            string,
            unknown
        >;
    }

    it('shows labelled menus as reply buttons and follows the tapped button', async () => {
        const hello = textPayload('wamid.oi', 'oi');
        await postWebhook(hello, sign(hello));
        await waitForGraphCalls(1);
        expect(graphBody(0)).toMatchObject({
            type: 'interactive',
            interactive: {
                type: 'button',
                action: {
                    buttons: [
                        { type: 'reply', reply: { id: '1', title: 'Informações' } },
                        { type: 'reply', reply: { id: '2', title: 'Contato' } },
                        { type: 'reply', reply: { id: '3', title: 'Encerrar' } },
                    ],
                },
            },
        });

        const tap = readFileSync(
            new URL('./fixtures/cloud-button-reply.json', import.meta.url),
            'utf8',
        );
        await postWebhook(tap, sign(tap));
        await waitForGraphCalls(2);
        expect(JSON.stringify(graphBody(1))).toContain('Contato');
    });

    it('answers a photo with the text-only notice', async () => {
        const photo = readFileSync(
            new URL('./fixtures/cloud-image-message.json', import.meta.url),
            'utf8',
        );
        await postWebhook(photo, sign(photo));
        await waitForGraphCalls(1);
        expect(graphBody(0)).toMatchObject({
            type: 'text',
            text: { body: expect.stringContaining('só entendo mensagens de texto') as unknown },
        });
    });

    it('ignora a reentrega do mesmo evento', async () => {
        await postWebhook(fixture, sign(fixture));
        await postWebhook(fixture, sign(fixture));
        await waitForGraphCalls(1);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('recusa corpos acima de 1 MB com 413', async () => {
        const response = await postWebhook('x'.repeat(1024 * 1024 + 1), sign('x'));
        expect(response.status).toBe(413);
    });

    it('recusa JSON inválido com 400', async () => {
        const response = await postWebhook('{ quebrado', sign('{ quebrado'));
        expect(response.status).toBe(400);
    });

    it('informa o provider no /ready', async () => {
        const response = await fetch(`${baseUrl}/ready`);
        expect(await response.json()).toMatchObject({ status: 'ready', provider: 'cloud' });
    });

    it('propaga erro da Graph API para o bot, que registra a falha', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        fetchMock.mockImplementation(async () => new Response('{"error":{}}', { status: 401 }));

        await postWebhook(fixture, sign(fixture));

        await vi.waitFor(() => {
            expect(errorSpy).toHaveBeenCalled();
        });
        expect(String(errorSpy.mock.calls[0]?.[0])).toContain('Graph API answered 401');
    });
});

const readFixture = (name: string): unknown =>
    JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

describe('extractMessages', () => {
    it('reads text messages from the messages field', () => {
        expect(extractMessages(payload)).toEqual([
            expect.objectContaining({
                from: '16505551234',
                body: 'Does it come in another color?',
            }),
        ]);
    });

    it('reads taps on reply buttons and list rows as the option id', () => {
        expect(extractMessages(readFixture('cloud-button-reply'))).toEqual([
            expect.objectContaining({ from: '16505551234', body: '2' }),
        ]);
        expect(extractMessages(readFixture('cloud-list-reply'))).toEqual([
            expect.objectContaining({ body: '3' }),
        ]);
    });

    it('reads template quick replies by payload, falling back to the text', () => {
        const quickReply = (button: Record<string, string>) => ({
            object: 'whatsapp_business_account',
            entry: [
                {
                    changes: [
                        {
                            field: 'messages',
                            value: { messages: [{ from: '1', id: 'w1', type: 'button', button }] },
                        },
                    ],
                },
            ],
        });
        expect(extractMessages(quickReply({ payload: 'menu', text: 'Ver menu' }))[0]?.body).toBe(
            'menu',
        );
        expect(extractMessages(quickReply({ text: 'Ver menu' }))[0]?.body).toBe('Ver menu');
    });

    it('flags media as unsupported and ignores reactions', () => {
        expect(extractMessages(readFixture('cloud-image-message'))).toEqual([
            expect.objectContaining({ body: '', unsupportedType: 'image' }),
        ]);
        const reaction = {
            object: 'whatsapp_business_account',
            entry: [
                {
                    changes: [
                        {
                            field: 'messages',
                            value: {
                                messages: [
                                    {
                                        from: '1',
                                        id: 'w2',
                                        type: 'reaction',
                                        reaction: { emoji: '👍' },
                                    },
                                ],
                            },
                        },
                    ],
                },
            ],
        };
        expect(extractMessages(reaction)).toEqual([]);
    });

    it('ignores delivery statuses, other objects and malformed payloads', () => {
        const statuses = {
            object: 'whatsapp_business_account',
            entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'x' }] } }] }],
        };
        expect(extractMessages(statuses)).toEqual([]);
        expect(extractMessages({ object: 'page', entry: [] })).toEqual([]);
        expect(extractMessages(null)).toEqual([]);
    });
});

describe('interactiveMenuPayload', () => {
    const choices = (count: number, title = 'Opção') =>
        Array.from({ length: count }, (_, index) => ({ id: String(index + 1), title }));

    it('uses reply buttons for up to 3 short options', () => {
        expect(interactiveMenuPayload('Escolha', choices(3))).toEqual({
            type: 'button',
            body: { text: 'Escolha' },
            action: {
                buttons: [1, 2, 3].map((n) => ({
                    type: 'reply',
                    reply: { id: String(n), title: 'Opção' },
                })),
            },
        });
    });

    it('uses a list for up to 10 options or titles longer than a button allows', () => {
        expect(interactiveMenuPayload('Escolha', choices(4))).toMatchObject({ type: 'list' });
        expect(interactiveMenuPayload('Escolha', choices(2, 'x'.repeat(21)))).toMatchObject({
            type: 'list',
            action: { button: 'Ver opções', sections: [{ rows: choices(2, 'x'.repeat(21)) }] },
        });
    });

    it('falls back to text past the Cloud API limits', () => {
        expect(interactiveMenuPayload('Escolha', choices(11))).toBeUndefined();
        expect(interactiveMenuPayload('Escolha', choices(2, 'x'.repeat(25)))).toBeUndefined();
        expect(interactiveMenuPayload('x'.repeat(1025), choices(2))).toBeUndefined();
        expect(interactiveMenuPayload('Escolha', [])).toBeUndefined();
    });
});

describe('isValidSignature', () => {
    it('aceita só a assinatura HMAC-SHA256 do corpo cru', () => {
        const body = Buffer.from('{"a":1}');
        expect(isValidSignature(body, sign('{"a":1}'), credentials.appSecret)).toBe(true);
        expect(isValidSignature(body, sign('{"a": 1}'), credentials.appSecret)).toBe(false);
        expect(isValidSignature(body, 'sha256=curta', credentials.appSecret)).toBe(false);
        expect(isValidSignature(body, undefined, credentials.appSecret)).toBe(false);
    });
});

describe('cloudCredentialsFromConfig', () => {
    it('lista todas as variáveis que faltam', () => {
        expect(() =>
            cloudCredentialsFromConfig({
                cloud: {
                    accessToken: 'x',
                    phoneNumberId: undefined,
                    appSecret: undefined,
                    verifyToken: 'y',
                    graphApiVersion: 'v26.0',
                    webhookPath: '/webhook',
                },
            }),
        ).toThrow(
            'MESSAGING_PROVIDER=cloud exige as variáveis: CLOUD_API_PHONE_NUMBER_ID, CLOUD_API_APP_SECRET.',
        );
    });
});

describe('CloudApiProvider Graph API retries', () => {
    const graphError = (status: number, headers: Record<string, string> = {}) =>
        new Response('{"error":{}}', { status, headers });

    function makeProvider(
        fetchMock: typeof fetch,
        sleep = vi.fn(async (_ms: number) => undefined),
    ) {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const provider = new CloudApiProvider({
            ...credentials,
            fetch: fetchMock,
            sleep,
            retry: { attempts: 3, baseDelayMs: 100, timeoutMs: 5000 },
        });
        return { provider, sleep };
    }

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('retries 5xx with exponential backoff and succeeds', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(graphError(503))
            .mockResolvedValueOnce(graphError(500))
            .mockResolvedValueOnce(graphOk());
        const { provider, sleep } = makeProvider(fetchMock);

        await provider.sendText('5511999999999', 'oi');

        expect(fetchMock).toHaveBeenCalledTimes(3);
        const delays = sleep.mock.calls.map(([ms]) => ms);
        expect(delays[0]).toBeGreaterThanOrEqual(100);
        expect(delays[0]).toBeLessThanOrEqual(120);
        expect(delays[1]).toBeGreaterThanOrEqual(200);
        expect(delays[1]).toBeLessThanOrEqual(240);
    });

    it('waits for the Retry-After Meta sends on 429', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(graphError(429, { 'retry-after': '2' }))
            .mockResolvedValueOnce(graphOk());
        const { provider, sleep } = makeProvider(fetchMock);

        await provider.sendText('5511999999999', 'oi');

        expect(sleep).toHaveBeenCalledWith(2000);
    });

    it('does not retry other 4xx, which mean the request is wrong', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(graphError(400));
        const { provider, sleep } = makeProvider(fetchMock);

        await expect(provider.sendText('5511999999999', 'oi')).rejects.toMatchObject({
            name: 'GraphApiError',
            status: 400,
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('retries network errors and timeouts, then gives up with the last error', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockRejectedValueOnce(new TypeError('fetch failed'))
            .mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));
        const { provider } = makeProvider(fetchMock);

        await expect(provider.sendText('5511999999999', 'oi')).rejects.toThrow(
            'Graph API request failed: The operation timed out.',
        );
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('gives every attempt its own timeout signal', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(graphOk());
        const { provider } = makeProvider(fetchMock);

        await provider.sendText('5511999999999', 'oi');

        expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    });
});

describe('retryAfterMs', () => {
    it('reads seconds and HTTP dates, capped at 30 s', () => {
        const now = Date.parse('2026-12-21T12:00:00Z');
        expect(retryAfterMs('3', now)).toBe(3000);
        expect(retryAfterMs('Mon, 21 Dec 2026 12:00:05 GMT', now)).toBe(5000);
        expect(retryAfterMs('3600', now)).toBe(30_000);
    });

    it('ignores missing, past or invalid values', () => {
        const now = Date.parse('2026-12-21T12:00:00Z');
        expect(retryAfterMs(null, now)).toBeUndefined();
        expect(retryAfterMs('', now)).toBeUndefined();
        expect(retryAfterMs('-1', now)).toBeUndefined();
        expect(retryAfterMs('soon', now)).toBeUndefined();
    });
});
