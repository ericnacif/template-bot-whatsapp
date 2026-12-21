import { describe, expect, it, vi } from 'vitest';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { closeHttpServer, startHttpServer } from '../src/http/server.ts';

describe('health server', () => {
    it('separa liveness de readiness do WhatsApp', async () => {
        let ready = false;
        const server = startHttpServer({ port: 0, getStatus: () => ({ ready, queueSize: 2 }) });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;

        try {
            const health = await fetch(`http://127.0.0.1:${port}/health`);
            expect(health.status).toBe(200);

            const unavailable = await fetch(`http://127.0.0.1:${port}/ready`);
            expect(unavailable.status).toBe(503);
            expect(await unavailable.json()).toMatchObject({ queueSize: 2 });

            ready = true;
            const available = await fetch(`http://127.0.0.1:${port}/ready`);
            expect(available.status).toBe(200);
        } finally {
            await closeHttpServer(server);
        }
    });

    it('responde 404 para rotas desconhecidas', async () => {
        const server = startHttpServer({ port: 0 });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;

        try {
            const response = await fetch(`http://127.0.0.1:${port}/missing`);
            expect(response.status).toBe(404);
        } finally {
            await closeHttpServer(server);
        }
    });

    it('serve rotas extras e responde 500 se uma delas falhar', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const server = startHttpServer({
            port: 0,
            routes: [
                {
                    method: 'GET',
                    path: '/ok',
                    handle: (_request, response) => {
                        response.end('ok');
                    },
                },
                {
                    method: 'POST',
                    path: '/falha',
                    handle: () => Promise.reject(new Error('quebrou')),
                },
            ],
        });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;

        try {
            expect(await (await fetch(`http://127.0.0.1:${port}/ok?x=1`)).text()).toBe('ok');
            const failed = await fetch(`http://127.0.0.1:${port}/falha`, { method: 'POST' });
            expect(failed.status).toBe(500);
            expect(String(errorSpy.mock.calls[0]?.[0])).toContain('http_route_failed');
            const wrongMethod = await fetch(`http://127.0.0.1:${port}/ok`, { method: 'POST' });
            expect(wrongMethod.status).toBe(404);
        } finally {
            errorSpy.mockRestore();
            await closeHttpServer(server);
        }
    });
});
