import { once } from 'node:events';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import { createBot } from '../src/bot.ts';
import { defaultConfig } from '../src/config.ts';
import { loadFlow, validateFlow } from '../src/config/flowLoader.ts';
import type { Lead, LeadStore } from '../src/domain/types.ts';
import { createAdminRoutes } from '../src/http/adminApi.ts';
import { ADMIN_PAGE_CSP } from '../src/http/adminPage.ts';
import { closeHttpServer, startHttpServer } from '../src/http/server.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { PostgresLeadStore } from '../src/utils/postgresLeadStore.ts';
import { createTestSchema, testDatabaseUrl } from './helpers.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { FakeProvider } from './fakeProvider.ts';

const TOKEN = 'test-admin-token-0123456789abcdef';
const NOW = Date.parse('2026-12-21T15:00:00.000Z');

const lead: Lead = {
    id: '00000000-0000-4000-8000-000000000401',
    flowId: 'pousada-serra-verde',
    contactId: '5511900000401@c.us',
    createdAt: '2026-12-21T14:00:00.000Z',
    name: 'Ana',
};

let server: http.Server | null = null;

afterEach(async () => {
    await closeHttpServer(server);
    server = null;
});

async function serve(leads: LeadStore = new MemoryLeadStore()) {
    const sessions = new InMemorySessionStore({ ttlMs: 2 * 60 * 60 * 1000 });
    server = startHttpServer({
        port: 0,
        routes: createAdminRoutes({ token: TOKEN, leads, sessions, now: () => NOW }),
    });
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const get = (path: string, token: string | null = TOKEN) =>
        fetch(`http://127.0.0.1:${port}${path}`, {
            headers: token === null ? {} : { authorization: `Bearer ${token}` },
        });
    return { get, sessions, leads };
}

describe('Admin read API', () => {
    it('answers 401 without a token or with a wrong one, leaking no data', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { get } = await serve();

        for (const token of [null, 'errado', `${TOKEN}x`]) {
            const response = await get('/api/leads', token);
            expect(response.status).toBe(401);
            expect(response.headers.get('www-authenticate')).toBe('Bearer');
            expect(await response.json()).toEqual({ error: 'unauthorized' });
        }
        expect((await get('/api/handoffs', null)).status).toBe(401);
    });

    it('lists leads with the token, with a limit and a flow filter', async () => {
        const leads = new MemoryLeadStore();
        await leads.save(lead);
        await leads.save({
            ...lead,
            id: 'other',
            flowId: 'default',
            createdAt: new Date(NOW).toISOString(),
        });
        const { get } = await serve(leads);

        const response = await get('/api/leads?flow=pousada-serra-verde');
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toEqual({ leads: [lead] });

        expect(
            ((await (await get('/api/leads?limit=1')).json()) as { leads: Lead[] }).leads,
        ).toHaveLength(1);
        for (const limit of ['0', '201', 'abc', '1.5']) {
            expect((await get(`/api/leads?limit=${limit}`)).status).toBe(400);
        }
    });

    it('returns the newest 50 leads when no limit is given', async () => {
        const leads = new MemoryLeadStore();
        for (let index = 0; index < 60; index += 1) {
            const minute = String(index).padStart(2, '0');
            await leads.save({
                ...lead,
                id: `lead-${minute}`,
                createdAt: `2026-12-21T10:${minute}:00.000Z`,
            });
        }
        const { get } = await serve(leads);

        const body = (await (await get('/api/leads')).json()) as { leads: Lead[] };
        expect(body.leads).toHaveLength(50);
        expect(body.leads[0]?.id).toBe('lead-59');
    });

    it('lists the active human handoffs', async () => {
        const { get, sessions } = await serve();
        await sessions.set('5511900000402@c.us', {
            step: 'human_handoff',
            handoffUntil: NOW + 30 * 60_000,
        });
        await sessions.set('5511900000403@c.us', { step: 'main_menu' });

        const response = await get('/api/handoffs');

        expect(await response.json()).toEqual({
            generatedAt: '2026-12-21T15:00:00.000Z',
            handoffs: [
                {
                    contactId: '5511900000402@c.us',
                    until: '2026-12-21T15:30:00.000Z',
                    durationMinutes: 60,
                },
            ],
        });
    });

    it('reports a longer handoff than the default with its own length', async () => {
        const { get, sessions } = await serve();
        await sessions.set('5511900000404@c.us', {
            step: 'human_handoff',
            handoffUntil: NOW + 90 * 60_000,
        });

        const body = (await (await get('/api/handoffs')).json()) as {
            handoffs: { durationMinutes: number }[];
        };

        expect(body.handoffs[0]?.durationMinutes).toBe(90);
    });

    it("uses the flow's handoff length in the bot's admin routes", async () => {
        const flow = validateFlow({
            id: 'f',
            initialStep: 'a',
            handoff: { durationMinutes: 30 },
            nodes: { a: { type: 'message', message: 'm' } },
        });
        const sessions = new InMemorySessionStore();
        await sessions.set('5511900000405@c.us', {
            step: 'human_handoff',
            handoffUntil: Date.now() + 10 * 60_000,
        });
        const bot = createBot(new FakeProvider(), {
            flow,
            sessions,
            leads: new MemoryLeadStore(),
            config: { ...defaultConfig, admin: { apiToken: TOKEN } },
        });
        server = startHttpServer({ port: 0, routes: bot.routes });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;

        const response = await fetch(`http://127.0.0.1:${String(port)}/api/handoffs`, {
            headers: { authorization: `Bearer ${TOKEN}` },
        });
        const body = (await response.json()) as { handoffs: { durationMinutes: number }[] };

        expect(body.handoffs[0]?.durationMinutes).toBe(30);
        expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    });

    it('serves the panel without a token, under a strict CSP and with no embedded data', async () => {
        const leads = new MemoryLeadStore();
        await leads.save(lead);
        const { get } = await serve(leads);

        const response = await get('/admin', null);
        const html = await response.text();

        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('text/html');
        expect(response.headers.get('content-security-policy')).toBe(ADMIN_PAGE_CSP);
        expect(ADMIN_PAGE_CSP).toContain("default-src 'none'");
        expect(ADMIN_PAGE_CSP).toMatch(/script-src 'sha256-[\w+/=]+'/);
        expect(response.headers.get('x-frame-options')).toBe('DENY');
        expect(html).toContain('Painel de atendimento');
        expect(html).not.toContain('innerHTML');
        expect(html).not.toContain('5511900000401');
    });

    it('rejects a token that is too short', () => {
        expect(() =>
            createAdminRoutes({
                token: 'curto',
                leads: new MemoryLeadStore(),
                sessions: new InMemorySessionStore(),
            }),
        ).toThrow('at least 24 characters');
    });

    it('joins the bot routes only when ADMIN_API_TOKEN is set', () => {
        const flow = loadFlow('config/flows/default.json');
        const deps = { flow, leads: new MemoryLeadStore(), sessions: new InMemorySessionStore() };
        const paths = (apiToken: string | undefined) =>
            createBot(new FakeProvider(), {
                ...deps,
                config: { ...defaultConfig, admin: { apiToken } },
            }).routes.map((route) => route.path);

        expect(paths(undefined)).toEqual(['/metrics']);
        expect(paths(TOKEN)).toEqual(['/metrics', '/api/leads', '/api/handoffs', '/admin']);
    });
});

// Integration: the API reads from a real PostgreSQL when TEST_DATABASE_URL is set (CI starts one).
const connectionString = testDatabaseUrl();

describe.skipIf(!connectionString)('Admin read API with PostgreSQL (integration)', () => {
    it('lists leads stored in Postgres', async () => {
        // Own schema: test files run in parallel against the same database.
        const admin = new pg.Pool({ connectionString });
        const schema = await createTestSchema(connectionString ?? '', admin);
        const store = new PostgresLeadStore({ connectionString: schema.url });
        try {
            await store.save(lead);
            const { get } = await serve(store);

            expect((await get('/api/leads', null)).status).toBe(401);
            expect(await (await get('/api/leads')).json()).toEqual({ leads: [lead] });
        } finally {
            await store.close();
            await schema.drop();
            await admin.end();
        }
    });
});
