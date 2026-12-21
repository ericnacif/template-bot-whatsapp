import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WwebjsClient } from '../src/messaging/wwebjsProvider.ts';
import { WwebjsProvider } from '../src/messaging/wwebjsProvider.ts';
import { makeMessage } from './helpers.ts';

/** Imita o Client do whatsapp-web.js: só eventos, initialize e destroy. */
class FakeClient extends EventEmitter implements WwebjsClient {
    initialize = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    destroy = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
}

describe('WwebjsProvider', () => {
    let client: FakeClient;
    let provider: WwebjsProvider;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        client = new FakeClient();
        provider = new WwebjsProvider({ client, initialDelayMs: 1000, maxDelayMs: 4000 });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('fica pronto no evento ready e entrega mensagens ao handler', async () => {
        const handler = vi.fn().mockResolvedValue(undefined);
        provider.onMessage(handler);
        await provider.start();

        expect(provider.isReady()).toBe(false);
        client.emit('ready');
        expect(provider.isReady()).toBe(true);

        const message = makeMessage('oi');
        client.emit('message', message);
        expect(handler).toHaveBeenCalledWith(message);
    });

    it('não repassa grupos, status nem mensagens próprias', async () => {
        const handler = vi.fn().mockResolvedValue(undefined);
        provider.onMessage(handler);
        await provider.start();

        client.emit('message', makeMessage('oi', '123@g.us'));
        client.emit('message', makeMessage('oi', 'status@broadcast'));
        client.emit('message', { ...makeMessage('oi'), fromMe: true });

        expect(handler).not.toHaveBeenCalled();
    });

    it('reconecta com backoff exponencial até o limite', async () => {
        client.initialize.mockRejectedValue(new Error('sem navegador'));
        await provider.start();
        expect(client.initialize).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1000);
        expect(client.initialize).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(2000);
        expect(client.initialize).toHaveBeenCalledTimes(3);

        await vi.advanceTimersByTimeAsync(4000);
        await vi.advanceTimersByTimeAsync(4000);
        expect(client.initialize).toHaveBeenCalledTimes(5);
    });

    it('volta ao atraso inicial depois de conectar e reconecta ao cair', async () => {
        await provider.start();
        client.emit('ready');

        client.emit('disconnected', 'NAVIGATION');
        expect(provider.isReady()).toBe(false);

        await vi.advanceTimersByTimeAsync(1000);
        expect(client.initialize).toHaveBeenCalledTimes(2);
    });

    it('marca como não pronto em falha de autenticação', async () => {
        await provider.start();
        client.emit('ready');
        client.emit('auth_failure');
        expect(provider.isReady()).toBe(false);
    });

    it('para de reconectar e destrói o cliente no stop', async () => {
        client.initialize.mockRejectedValue(new Error('sem navegador'));
        await provider.start();

        await provider.stop();
        await provider.stop();
        await vi.advanceTimersByTimeAsync(10_000);

        expect(client.initialize).toHaveBeenCalledTimes(1);
        expect(client.destroy).toHaveBeenCalledOnce();
    });

    it('mostra o QR Code no terminal', () => {
        client.emit('qr', 'codigo-qr');
        expect(console.log).toHaveBeenCalled();
    });
});
