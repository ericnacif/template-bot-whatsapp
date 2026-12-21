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
    extractTextMessages,
    isValidSignature,
} from '../src/messaging/cloudApiProvider.ts';
import { RateLimiter } from '../src/middlewares/rateLimiter.ts';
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
            rateLimiter: new RateLimiter({ windowMs: 1000, maxMessages: 100 }),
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
        expect(String(errorSpy.mock.calls[0]?.[0])).toContain('Graph API respondeu 401');
    });
});

describe('extractTextMessages', () => {
    it('lê só mensagens de texto do campo messages', () => {
        expect(extractTextMessages(payload)).toEqual([
            expect.objectContaining({
                from: '16505551234',
                text: { body: 'Does it come in another color?' },
            }),
        ]);
    });

    it('ignora status de entrega, outros objetos e payloads malformados', () => {
        const statuses = {
            object: 'whatsapp_business_account',
            entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'x' }] } }] }],
        };
        expect(extractTextMessages(statuses)).toEqual([]);
        expect(extractTextMessages({ object: 'page', entry: [] })).toEqual([]);
        expect(extractTextMessages(null)).toEqual([]);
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
