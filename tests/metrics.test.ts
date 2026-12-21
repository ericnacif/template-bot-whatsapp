import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createBot } from '../src/bot.ts';
import { loadFlow } from '../src/config/flowLoader.ts';
import { closeHttpServer, startHttpServer } from '../src/http/server.ts';
import { InMemoryRateLimiter } from '../src/middlewares/rateLimiter.ts';
import { BotMetrics } from '../src/observability/metrics.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { FakeProvider } from './fakeProvider.ts';
import { makeMessage } from './helpers.ts';

const flow = loadFlow('examples/pousada/flow.json');

function setup() {
    const provider = new FakeProvider();
    const sessions = new InMemorySessionStore({ ttlMs: 60 * 60 * 1000 });
    const metrics = new BotMetrics({
        countActiveHandoffs: async () => (await sessions.activeHandoffs(Date.now())).length,
        processMetrics: false,
    });
    const bot = createBot(provider, {
        flow,
        sessions,
        metrics,
        leads: new MemoryLeadStore(),
        rateLimiter: new InMemoryRateLimiter({ windowMs: 60_000, maxMessages: 6 }),
    });
    return { bot, provider, metrics };
}

/** Lê o valor de uma série no texto de exposição do Prometheus. */
function sample(exposition: string, series: string): number | undefined {
    const line = exposition.split('\n').find((item) => item.startsWith(`${series} `));
    return line === undefined ? undefined : Number(line.slice(series.length + 1));
}

async function say(provider: FakeProvider, from: string, ...bodies: string[]): Promise<void> {
    for (const body of bodies) await provider.deliver(makeMessage(body, from));
}

describe('métricas Prometheus', () => {
    it('conta mensagens, leads, rate limit e atendimentos humanos de uma conversa', async () => {
        const { provider, metrics } = setup();
        const guest = '5511900000101@c.us';
        const other = '5511900000102@c.us';

        await say(provider, guest, 'oi', '2', 'Ana', '10/03/2030', '12/03/2030', '2');
        await say(provider, guest, 'falar com atendente');
        await say(provider, other, 'oi', 'atendente');

        const text = await metrics.registry.metrics();
        expect(sample(text, 'whatsapp_bot_messages_received_total')).toBe(9);
        expect(sample(text, 'whatsapp_bot_messages_rate_limited_total')).toBe(1);
        expect(sample(text, 'whatsapp_bot_messages_failed_total')).toBe(0);
        expect(sample(text, 'whatsapp_bot_leads_saved_total{flow="pousada-serra-verde"}')).toBe(1);
        expect(sample(text, 'whatsapp_bot_handoffs_active')).toBe(1);
        expect(sample(text, 'whatsapp_bot_message_processing_seconds_count')).toBe(8);
    });

    it('conta falhas de processamento', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const metrics = new BotMetrics({
            countActiveHandoffs: async () => 0,
            processMetrics: false,
        });
        const provider = new FakeProvider();
        createBot(provider, {
            flow,
            metrics,
            sessions: new InMemorySessionStore(),
            leads: new MemoryLeadStore(),
            router: vi.fn().mockRejectedValue(new Error('falha')),
        });

        await provider.deliver(makeMessage('oi', '5511900000103@c.us'));

        expect(sample(await metrics.registry.metrics(), 'whatsapp_bot_messages_failed_total')).toBe(
            1,
        );
        errorSpy.mockRestore();
    });

    it('mantém a coleta de pé quando a contagem de handoffs falha', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const metrics = new BotMetrics({
            countActiveHandoffs: () => Promise.reject(new Error('redis fora do ar')),
            processMetrics: false,
        });

        const text = await metrics.registry.metrics();

        expect(sample(text, 'whatsapp_bot_handoffs_active')).toBe(0);
        expect(String(errorSpy.mock.calls[0]?.[0])).toContain('metrics_handoffs_failed');
        errorSpy.mockRestore();
    });

    it('serve /metrics no formato de texto do Prometheus, com métricas do processo', async () => {
        const provider = new FakeProvider();
        const bot = createBot(provider, {
            flow,
            sessions: new InMemorySessionStore(),
            leads: new MemoryLeadStore(),
        });
        await say(provider, '5511900000104@c.us', 'oi');
        const server = startHttpServer({ port: 0, routes: bot.routes });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;

        try {
            const response = await fetch(`http://127.0.0.1:${port}/metrics`);
            const body = await response.text();

            expect(response.status).toBe(200);
            expect(response.headers.get('content-type')).toContain('text/plain');
            expect(body).toContain('# TYPE whatsapp_bot_messages_received_total counter');
            expect(sample(body, 'whatsapp_bot_messages_received_total')).toBe(1);
            expect(body).toContain('whatsapp_bot_process_resident_memory_bytes');
            expect(body).not.toContain('5511900000104');
        } finally {
            await closeHttpServer(server);
        }
    });

    it('requires METRICS_TOKEN as a bearer token when it is set', async () => {
        const token = 'm'.repeat(32);
        const metrics = new BotMetrics({
            countActiveHandoffs: async () => 0,
            processMetrics: false,
            token,
        });
        const server = startHttpServer({ port: 0, routes: [metrics.route] });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;
        const scrape = (headers: Record<string, string> = {}) =>
            fetch(`http://127.0.0.1:${String(port)}/metrics`, { headers });

        try {
            const anonymous = await scrape();
            expect(anonymous.status).toBe(401);
            expect(anonymous.headers.get('www-authenticate')).toBe('Bearer');
            expect((await scrape({ authorization: 'Bearer wrong' })).status).toBe(401);

            const authorized = await scrape({ authorization: `Bearer ${token}` });
            expect(authorized.status).toBe(200);
            expect(await authorized.text()).toContain('whatsapp_bot_messages_received_total');
        } finally {
            await closeHttpServer(server);
        }
    });

    it('rejects a METRICS_TOKEN shorter than 24 characters', () => {
        expect(
            () => new BotMetrics({ countActiveHandoffs: async () => 0, token: 'short' }),
        ).toThrow('METRICS_TOKEN must be at least 24 characters long.');
    });
});
