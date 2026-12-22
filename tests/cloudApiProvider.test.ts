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
    splitText,
    retryAfterMs,
} from '../src/messaging/cloudApiProvider.ts';
import { InMemoryRateLimiter } from '../src/middlewares/rateLimiter.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';

// Sample payload from Meta's documentation ("messages" webhook, text type).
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
    let bot: ReturnType<typeof createBot>;

    beforeEach(async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => graphOk());
        provider = new CloudApiProvider({ ...credentials, fetch: fetchMock });
        bot = createBot(provider, {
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
        await bot.stop();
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

    it('answers the webhook verification challenge with the right token', async () => {
        const query =
            'hub.mode=subscribe&hub.verify_token=token-de-verificacao&hub.challenge=1158201444';
        const response = await fetch(`${baseUrl}/webhook?${query}`);
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('1158201444');
    });

    it('refuses verification when hub.mode is not subscribe', async () => {
        const query =
            'hub.mode=unsubscribe&hub.verify_token=token-de-verificacao&hub.challenge=1158201444';
        const response = await fetch(`${baseUrl}/webhook?${query}`);
        expect(response.status).toBe(403);
    });

    it('acknowledges the webhook before the reply is sent', async () => {
        let release: (response: Response) => void = () => undefined;
        fetchMock.mockImplementationOnce(
            () =>
                new Promise<Response>((resolve) => {
                    release = resolve;
                }),
        );

        const response = await postWebhook(fixture, sign(fixture));

        expect(response.status).toBe(200);
        await waitForGraphCalls(1);
        release(graphOk());
        await provider.drain();
    });

    it('logs failed deliveries with the error code only', async () => {
        const payload = JSON.stringify({
            object: 'whatsapp_business_account',
            entry: [
                {
                    changes: [
                        {
                            field: 'messages',
                            value: {
                                metadata: { phone_number_id: credentials.phoneNumberId },
                                statuses: [
                                    { status: 'delivered', recipient_id: '5511999999999' },
                                    {
                                        status: 'failed',
                                        recipient_id: '5511999999999',
                                        errors: [{ code: 131047, title: 'Re-engagement message' }],
                                    },
                                ],
                            },
                        },
                    ],
                },
            ],
        });

        expect((await postWebhook(payload, sign(payload))).status).toBe(200);

        const logged = vi.mocked(console.warn).mock.calls.map(([line]) => String(line));
        const failures = logged.filter((line) => line.includes('cloud_delivery_failed'));
        expect(failures).toHaveLength(1);
        expect(failures[0]).toContain('131047');
        expect(failures[0]).not.toContain('5511999999999');
    });

    it("does not answer messages sent to the app's other numbers", async () => {
        const other = fixture.replaceAll(credentials.phoneNumberId, '999999999999999');
        expect(other).not.toBe(fixture);

        expect((await postWebhook(other, sign(other))).status).toBe(200);
        await provider.drain();

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("does not log failed deliveries of the app's other numbers", async () => {
        const payload = JSON.stringify({
            object: 'whatsapp_business_account',
            entry: [
                {
                    changes: [
                        {
                            field: 'messages',
                            value: {
                                metadata: { phone_number_id: '999999999999999' },
                                statuses: [{ status: 'failed', errors: [{ code: 131026 }] }],
                            },
                        },
                    ],
                },
            ],
        });

        await postWebhook(payload, sign(payload));

        const logged = vi.mocked(console.warn).mock.calls.map(([line]) => String(line));
        expect(logged.some((line) => line.includes('cloud_delivery_failed'))).toBe(false);
    });

    it('stays silent on system events such as a number change', async () => {
        const system = JSON.stringify({
            object: 'whatsapp_business_account',
            entry: [
                {
                    changes: [
                        {
                            field: 'messages',
                            value: {
                                metadata: { phone_number_id: credentials.phoneNumberId },
                                messages: [
                                    { from: '5511999999999', id: 'wamid.sys', type: 'system' },
                                ],
                            },
                        },
                    ],
                },
            ],
        });

        expect((await postWebhook(system, sign(system))).status).toBe(200);
        await provider.drain();

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses verification with a wrong token (403)', async () => {
        const query = 'hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1158201444';
        const response = await fetch(`${baseUrl}/webhook?${query}`);
        expect(response.status).toBe(403);
    });

    it('answers 503 while stopped, so Meta delivers the event again later', async () => {
        await provider.stop();
        const response = await postWebhook(fixture, sign(fixture));
        expect(response.status).toBe(503);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects a POST with an invalid signature (403) and does not process it', async () => {
        const response = await postWebhook(fixture, sign(fixture, 'outro-segredo'));
        expect(response.status).toBe(403);

        const unsigned = await postWebhook(fixture);
        expect(unsigned.status).toBe(403);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("converts Meta's sample payload and replies through the Graph API", async () => {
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

    it('ignores a redelivery of the same event', async () => {
        await postWebhook(fixture, sign(fixture));
        await postWebhook(fixture, sign(fixture));
        await provider.drain();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("accepts signed bodies up to Meta's 3 MB and refuses larger ones with 413", async () => {
        const big = JSON.stringify({
            object: 'whatsapp_business_account',
            pad: 'x'.repeat(2_000_000),
        });
        expect((await postWebhook(big, sign(big))).status).toBe(200);

        const response = await postWebhook('x'.repeat(3 * 1024 * 1024 + 1), sign('x'));
        expect(response.status).toBe(413);
    });

    it('refuses a request without a well-formed signature before reading its body', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        for (const signature of [undefined, 'sha256=abc', 'md5=x']) {
            const response = await postWebhook(fixture, signature);
            expect(response.status).toBe(403);
        }
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses invalid JSON with 400', async () => {
        const response = await postWebhook('{ quebrado', sign('{ quebrado'));
        expect(response.status).toBe(400);
    });

    it('reports the provider in /ready', async () => {
        const response = await fetch(`${baseUrl}/ready`);
        expect(await response.json()).toMatchObject({ status: 'ready', provider: 'cloud' });
    });

    it('surfaces Graph API errors to the bot, which logs the failure', async () => {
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

    it('flags media as unsupported and ignores reactions and the first-open event', () => {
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
        const welcome = structuredClone(reaction);
        const message = welcome.entry[0]?.changes[0]?.value.messages[0] as Record<string, unknown>;
        message.type = 'request_welcome';
        delete message.reaction;
        expect(extractMessages(welcome)).toEqual([]);
    });

    it('keeps only messages sent to the configured number', () => {
        const forNumber = (phoneNumberId: string) => ({
            object: 'whatsapp_business_account',
            entry: [
                {
                    changes: [
                        {
                            field: 'messages',
                            value: {
                                metadata: { phone_number_id: phoneNumberId },
                                messages: [
                                    {
                                        from: '1',
                                        id: phoneNumberId,
                                        type: 'text',
                                        text: { body: 'oi' },
                                    },
                                ],
                            },
                        },
                    ],
                },
            ],
        });
        const both = {
            object: 'whatsapp_business_account',
            entry: [...forNumber('111').entry, ...forNumber('222').entry],
        };
        expect(extractMessages(both, '111').map(({ id }) => id)).toEqual(['111']);
        expect(extractMessages(both).map(({ id }) => id)).toEqual(['111', '222']);
    });

    it('ignores messages from other objects and other webhook fields', () => {
        const text = { from: '1', id: 'w9', type: 'text', text: { body: 'oi' } };
        const wrap = (object: string, field: string) => ({
            object,
            entry: [{ changes: [{ field, value: { messages: [text] } }] }],
        });
        expect(extractMessages(wrap('whatsapp_business_account', 'messages'))).toHaveLength(1);
        expect(extractMessages(wrap('page', 'messages'))).toEqual([]);
        expect(extractMessages(wrap('whatsapp_business_account', 'account_update'))).toEqual([]);
    });

    it("flags Meta's own unsupported type and unknown interactive replies", () => {
        const single = (message: Record<string, unknown>) => ({
            object: 'whatsapp_business_account',
            entry: [{ changes: [{ field: 'messages', value: { messages: [message] } }] }],
        });
        expect(extractMessages(single({ from: '1', id: 'w3', type: 'unsupported' }))).toEqual([
            { from: '1', id: 'w3', body: '', unsupportedType: 'unsupported' },
        ]);
        const flowReply = single({
            from: '1',
            id: 'w4',
            type: 'interactive',
            interactive: { type: 'nfm_reply', nfm_reply: { response_json: '{}' } },
        });
        expect(extractMessages(flowReply)).toEqual([
            { from: '1', id: 'w4', body: '', unsupportedType: 'interactive' },
        ]);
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
        Array.from({ length: count }, (_, index) => ({
            id: String(index + 1),
            title: `${title.slice(0, title.length - String(index).length)}${String(index)}`,
        }));
    const titled = (...titles: string[]) =>
        titles.map((title, index) => ({ id: String(index + 1), title }));

    it('uses reply buttons for up to 3 short options', () => {
        expect(interactiveMenuPayload('Escolha', titled('Reservar', 'Preços', 'Falar'))).toEqual({
            type: 'button',
            body: { text: 'Escolha' },
            action: {
                buttons: ['Reservar', 'Preços', 'Falar'].map((title, index) => ({
                    type: 'reply',
                    reply: { id: String(index + 1), title },
                })),
            },
        });
    });

    it('accepts exactly the Cloud API maximums', () => {
        const body = 'x'.repeat(1024);
        expect(interactiveMenuPayload(body, choices(3, 'b'.repeat(20)))).toMatchObject({
            type: 'button',
        });
        expect(interactiveMenuPayload(body, choices(10, 'r'.repeat(24)))).toMatchObject({
            type: 'list',
        });
    });

    it('falls back to text for blank bodies and blank, padded or repeated titles', () => {
        expect(interactiveMenuPayload('  ', titled('A', 'B'))).toBeUndefined();
        expect(interactiveMenuPayload('Escolha', titled('A', 'A'))).toBeUndefined();
        expect(interactiveMenuPayload('Escolha', titled('A', ' B'))).toBeUndefined();
        expect(interactiveMenuPayload('Escolha', titled('A', ''))).toBeUndefined();
    });

    it('falls back to text when an option key is longer than Meta allows as an id', () => {
        const long = [{ id: 'k'.repeat(201), title: 'Opção' }];
        expect(interactiveMenuPayload('Escolha', long)).toMatchObject({ type: 'button' });
        const tooLongForRows = [...long, ...titled('2', '3', '4')];
        expect(interactiveMenuPayload('Escolha', tooLongForRows)).toBeUndefined();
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
    it('accepts only the HMAC-SHA256 signature of the raw body', () => {
        const body = Buffer.from('{"a":1}');
        expect(isValidSignature(body, sign('{"a":1}'), credentials.appSecret)).toBe(true);
        expect(isValidSignature(body, sign('{"a": 1}'), credentials.appSecret)).toBe(false);
        expect(isValidSignature(body, 'sha256=curta', credentials.appSecret)).toBe(false);
        expect(isValidSignature(body, undefined, credentials.appSecret)).toBe(false);
    });
});

describe('cloudCredentialsFromConfig', () => {
    it('lists every missing variable', () => {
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
            'MESSAGING_PROVIDER=cloud requires: CLOUD_API_PHONE_NUMBER_ID, CLOUD_API_APP_SECRET.',
        );
    });
});

describe('CloudApiProvider Graph API retries', () => {
    const graphError = (status: number, headers: Record<string, string> = {}, code?: number) =>
        new Response(JSON.stringify({ error: { code } }), { status, headers });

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

    it('splits texts longer than Meta accepts into several messages', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => graphOk());
        const { provider } = makeProvider(fetchMock);

        await provider.sendText('5511999999999', `${'a'.repeat(4000)}\n\n${'b'.repeat(500)}`);

        const bodies = fetchMock.mock.calls.map(
            ([, init]) =>
                (JSON.parse(init?.body as string) as { text: { body: string } }).text.body,
        );
        expect(bodies).toEqual(['a'.repeat(4000), 'b'.repeat(500)]);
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

    it.each([4, 80007, 130429, 131056])(
        'retries the rate-limit code %i, which Meta sends with HTTP 400',
        async (code) => {
            const fetchMock = vi
                .fn<typeof fetch>()
                .mockResolvedValueOnce(graphError(400, {}, code))
                .mockResolvedValueOnce(graphOk());
            const { provider, sleep } = makeProvider(fetchMock);

            await provider.sendText('5511999999999', 'oi');

            expect(fetchMock).toHaveBeenCalledTimes(2);
            expect(sleep).toHaveBeenCalledOnce();
        },
    );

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

    it('aborts an attempt that hangs past the timeout and retries with a fresh signal', async () => {
        const hang: typeof fetch = (_url, init) =>
            new Promise((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                    reject(init.signal?.reason as Error);
                });
            });
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockImplementationOnce(hang)
            .mockResolvedValue(graphOk());
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const provider = new CloudApiProvider({
            ...credentials,
            fetch: fetchMock,
            sleep: async () => undefined,
            retry: { attempts: 2, baseDelayMs: 1, timeoutMs: 20 },
        });

        await provider.sendText('5511999999999', 'oi');

        expect(fetchMock).toHaveBeenCalledTimes(2);
        const [first, second] = fetchMock.mock.calls.map(([, init]) => init?.signal);
        expect(first?.aborted).toBe(true);
        expect(second).not.toBe(first);
    });

    it('throws the last status once every attempt failed, without waiting after it', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => graphError(503));
        const { provider, sleep } = makeProvider(fetchMock);

        await expect(provider.sendText('5511999999999', 'oi')).rejects.toMatchObject({
            status: 503,
        });
        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(sleep).toHaveBeenCalledTimes(2);
    });

    it('gives up at once when Retry-After asks for longer than 30 s', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValue(graphError(429, { 'retry-after': '120' }));
        const { provider, sleep } = makeProvider(fetchMock);

        await expect(provider.sendText('5511999999999', 'oi')).rejects.toMatchObject({
            status: 429,
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('sends the menu as text when Meta rejects the interactive message', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(graphError(400))
            .mockResolvedValueOnce(graphOk());
        const { provider } = makeProvider(fetchMock);

        await provider.sendMenu('5511999999999', 'Escolha:\n1 - A\n2 - B', [
            { id: '1', title: 'A' },
            { id: '2', title: 'B' },
        ]);

        const bodies = fetchMock.mock.calls.map(
            ([, init]) => JSON.parse(init?.body as string) as { type: string },
        );
        expect(bodies.map(({ type }) => type)).toEqual(['interactive', 'text']);
    });

    it.each([100, 131008, 131009])(
        'sends the menu as text after the format error %i',
        async (code) => {
            const fetchMock = vi
                .fn<typeof fetch>()
                .mockResolvedValueOnce(graphError(400, {}, code))
                .mockResolvedValueOnce(graphOk());
            const { provider } = makeProvider(fetchMock);

            await provider.sendMenu('5511999999999', 'Escolha', [{ id: '1', title: 'A' }]);

            expect(fetchMock).toHaveBeenCalledTimes(2);
        },
    );

    it.each([
        ['an auth error', 401, undefined],
        ['the 24-hour window', 400, 131047],
        ['an undeliverable number', 400, 131026],
        ['a blocked account', 400, 368],
        ['a spam restriction', 400, 131048],
    ])('does not repeat the menu as text after %s', async (_name, status, code) => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockImplementation(async () => graphError(status, {}, code));
        const { provider } = makeProvider(fetchMock);

        await expect(
            provider.sendMenu('5511999999999', 'Escolha', [{ id: '1', title: 'A' }]),
        ).rejects.toMatchObject({ status, code });
        expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('does not fall back to text when the interactive send failed for a transient reason', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => graphError(503));
        const { provider } = makeProvider(fetchMock);

        await expect(
            provider.sendMenu('5511999999999', 'Escolha', [{ id: '1', title: 'A' }]),
        ).rejects.toMatchObject({ status: 503 });
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });
});

describe('retryAfterMs', () => {
    it('reads seconds and HTTP dates', () => {
        const now = Date.parse('2026-12-21T12:00:00Z');
        expect(retryAfterMs('3', now)).toBe(3000);
        expect(retryAfterMs('Mon, 21 Dec 2026 12:00:05 GMT', now)).toBe(5000);
        expect(retryAfterMs('3600', now)).toBe(3_600_000);
    });

    it('ignores missing, past or invalid values', () => {
        const now = Date.parse('2026-12-21T12:00:00Z');
        expect(retryAfterMs(null, now)).toBeUndefined();
        expect(retryAfterMs('', now)).toBeUndefined();
        expect(retryAfterMs('-1', now)).toBeUndefined();
        expect(retryAfterMs('soon', now)).toBeUndefined();
    });
});

describe('CloudApiProvider without a handler', () => {
    it('answers 503 until the bot registers, so Meta delivers the event again later', async () => {
        const provider = new CloudApiProvider({ ...credentials, fetch: vi.fn<typeof fetch>() });
        await provider.start();
        const server = startHttpServer({ port: 0, routes: provider.routes });
        await once(server, 'listening');
        const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/webhook`;
        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'x-hub-signature-256': sign(fixture) },
                body: fixture,
            });
            expect(response.status).toBe(503);
        } finally {
            await closeHttpServer(server);
            await provider.stop();
        }
    });
});

describe('splitText', () => {
    it('keeps short texts whole', () => {
        expect(splitText('oi', 10)).toEqual(['oi']);
        expect(splitText('', 10)).toEqual(['']);
    });

    it('prefers line and word breaks and never passes the limit', () => {
        const text = `${'a'.repeat(6)}\n${'b'.repeat(6)} ${'c'.repeat(3)}`;
        const parts = splitText(text, 10);
        expect(parts).toEqual(['aaaaaa', 'bbbbbb ccc']);
        expect(splitText('x'.repeat(9) + '😀', 10)).toEqual(['x'.repeat(9), '😀']);
        // A line break in the first half of the window would leave a tiny part: cut at a word.
        expect(splitText(`ab\n${'c'.repeat(4)} ${'d'.repeat(6)}`, 10)).toEqual([
            'ab\ncccc',
            'dddddd',
        ]);
        expect(splitText('x'.repeat(25), 10)).toEqual([
            'x'.repeat(10),
            'x'.repeat(10),
            'x'.repeat(5),
        ]);
    });
});
