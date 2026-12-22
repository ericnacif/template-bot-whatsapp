import { describe, expect, it, vi } from 'vitest';
import { once } from 'node:events';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import type http from 'node:http';
import {
    BusyError,
    ByteBudget,
    closeHttpServer,
    PayloadTooLargeError,
    readBody,
    startHttpServer,
} from '../src/http/server.ts';

describe('health server', () => {
    it('separates liveness from WhatsApp readiness', async () => {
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

    it('reports a channel that is up while Redis is down as not ready', async () => {
        const server = startHttpServer({
            port: 0,
            getStatus: () => ({ ready: false, channelReady: true, redis: 'disconnected' }),
        });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;

        try {
            const response = await fetch(`http://127.0.0.1:${String(port)}/ready`);
            expect(response.status).toBe(503);
            expect(await response.json()).toMatchObject({
                whatsapp: 'connected',
                redis: 'disconnected',
            });
        } finally {
            await closeHttpServer(server);
        }
    });

    it('answers 400 to a target that is not a valid URL instead of crashing', async () => {
        const server = startHttpServer({ port: 0 });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;

        try {
            const socket = net.connect(port, '127.0.0.1');
            await once(socket, 'connect');
            socket.write('GET http://[bad HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
            let raw = '';
            socket.on('data', (chunk: Buffer) => {
                raw += chunk.toString();
            });
            await once(socket, 'close');
            expect(raw).toMatch(/^HTTP\/1\.1 400/);

            const health = await fetch(`http://127.0.0.1:${String(port)}/health`);
            expect(health.status).toBe(200);
        } finally {
            await closeHttpServer(server);
        }
    });

    it('cuts connections that are still busy after the shutdown deadline', async () => {
        const server = startHttpServer({
            port: 0,
            routes: [{ method: 'GET', path: '/slow', handle: () => new Promise(() => undefined) }],
        });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;
        const pending = fetch(`http://127.0.0.1:${String(port)}/slow`).catch(() => 'cut');
        await new Promise((resolve) => setTimeout(resolve, 20));

        await closeHttpServer(server, { forceAfterMs: 20 });

        expect(await pending).toBe('cut');
    });

    it('answers 404 for unknown routes', async () => {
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

    it('serves extra routes and answers 500 when one fails', async () => {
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
            await closeHttpServer(server);
        }
    });
});

describe('readBody', () => {
    const request = (chunks: string[], headers: Record<string, string> = {}) =>
        Object.assign(Readable.from(chunks.map((chunk) => Buffer.from(chunk))), {
            headers,
        }) as unknown as http.IncomingMessage;

    it('refuses a declared Content-Length over the limit without reading', async () => {
        await expect(readBody(request(['x'], { 'content-length': '11' }), 10)).rejects.toBeInstanceOf(
            PayloadTooLargeError,
        );
    });

    it('shares a memory budget between bodies and gives the bytes back afterwards', async () => {
        const budget = new ByteBudget(8);
        expect(budget.take(5)).toBe(true);

        await expect(readBody(request(['abcd']), 100, budget)).rejects.toBeInstanceOf(BusyError);
        expect(budget.usedBytes).toBe(5);

        budget.give(5);
        const body = await readBody(request(['abc', 'def']), 100, budget);
        expect(body.toString()).toBe('abcdef');
        expect(budget.usedBytes).toBe(0);
    });

    it('limits how long a client may take to send its request', () => {
        const server = startHttpServer({ port: 0, host: '127.0.0.1' });
        expect(server.headersTimeout).toBe(10_000);
        expect(server.requestTimeout).toBe(30_000);
        server.close();
    });
});
