import http from 'node:http';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createShutdown } from '../src/lifecycle.ts';

async function listening(): Promise<http.Server> {
    const server = http.createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
}

describe('createShutdown', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('closes the server, then the bot, then Redis, and exits with 0', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const order: string[] = [];
        const server = await listening();
        server.on('close', () => order.push('server'));
        const exit = vi.fn((code: number) => order.push(`exit ${String(code)}`));
        const shutdown = createShutdown({
            server,
            bot: { stop: async () => void order.push('bot') },
            redis: { close: async () => void order.push('redis') },
            exit,
        });

        await shutdown('SIGTERM');
        await shutdown('SIGINT');

        expect(order).toEqual(['server', 'bot', 'redis', 'exit 0']);
        expect(exit).toHaveBeenCalledOnce();
    });

    it('exits with 1 when a step fails', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const exit = vi.fn();
        const shutdown = createShutdown({
            server: await listening(),
            bot: { stop: () => Promise.reject(new Error('fila travada')) },
            exit,
        });

        await shutdown('SIGTERM');

        expect(exit).toHaveBeenCalledWith(1);
    });

    it('exits with 1 at the deadline when a step hangs', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const server = await listening();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const exit = vi.fn();
        const shutdown = createShutdown({
            server,
            bot: { stop: () => new Promise<void>(() => undefined) },
            exit,
            deadlineMs: 1000,
        });

        void shutdown('SIGTERM');
        await vi.advanceTimersByTimeAsync(1000);

        expect(exit).toHaveBeenCalledWith(1);
    });
});
