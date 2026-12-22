import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WwebjsClient } from '../src/messaging/wwebjsProvider.ts';
import { systemBrowserPath, WwebjsProvider } from '../src/messaging/wwebjsProvider.ts';
import type { IncomingMessage } from '../src/domain/types.ts';
import { makeMessage } from './helpers.ts';

/** Mimics whatsapp-web.js's Client: events, initialize and destroy only. */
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
    });

    it('becomes ready on the ready event and delivers messages to the handler', async () => {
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

    it('takes in no new messages once shutdown begins, since WhatsApp Web never resends them', async () => {
        const handler = vi.fn().mockResolvedValue(undefined);
        provider.onMessage(handler);
        await provider.start();

        provider.stopIntake();
        client.emit('message', makeMessage('oi'));
        expect(handler).not.toHaveBeenCalled();

        await provider.start();
        client.emit('message', makeMessage('oi'));
        expect(handler).toHaveBeenCalledOnce();
    });

    it('flags media as unsupported, even with a caption, and replies through the original', async () => {
        const handler = vi.fn().mockResolvedValue(undefined);
        provider.onMessage(handler);
        await provider.start();

        const image = { ...makeMessage('1'), type: 'image' };
        client.emit('message', image);

        const forwarded = handler.mock.calls[0]?.[0] as IncomingMessage;
        expect(forwarded).toMatchObject({ body: '', unsupportedType: 'image' });
        await forwarded.reply('só texto');
        expect(image.reply).toHaveBeenCalledWith('só texto');

        client.emit('message', { ...makeMessage('oi'), type: 'chat' });
        expect(handler.mock.calls[1]?.[0]).toMatchObject({ body: 'oi' });
        expect(handler.mock.calls[1]?.[0]).not.toHaveProperty('unsupportedType');
    });

    it('flags types it does not know, such as albums and video notes, and drops system events', async () => {
        const handler = vi.fn().mockResolvedValue(undefined);
        provider.onMessage(handler);
        await provider.start();

        client.emit('message', { ...makeMessage(''), type: 'album' });
        client.emit('message', { ...makeMessage(''), type: 'ptv' });
        client.emit('message', { ...makeMessage(''), type: 'e2e_notification' });
        client.emit('message', { ...makeMessage(''), type: 'revoked' });
        client.emit('message', { ...makeMessage('2'), type: 'list_response' });

        expect(
            handler.mock.calls.map(
                ([message]) => (message as { unsupportedType?: string }).unsupportedType,
            ),
        ).toEqual(['album', 'ptv', undefined]);
        expect(handler.mock.calls[2]?.[0]).toMatchObject({ body: '2' });
    });

    it('does not forward status posts or broadcasts, even as media', async () => {
        const handler = vi.fn().mockResolvedValue(undefined);
        provider.onMessage(handler);
        await provider.start();

        client.emit('message', { ...makeMessage('oi'), isStatus: true });
        client.emit('message', { ...makeMessage('oi'), broadcast: true });
        client.emit('message', { ...makeMessage(''), type: 'image', isStatus: true });

        expect(handler).not.toHaveBeenCalled();
    });

    it('does not forward groups, status updates or own messages', async () => {
        const handler = vi.fn().mockResolvedValue(undefined);
        provider.onMessage(handler);
        await provider.start();

        client.emit('message', makeMessage('oi', '123@g.us'));
        client.emit('message', makeMessage('oi', 'status@broadcast'));
        client.emit('message', { ...makeMessage('oi'), fromMe: true });

        expect(handler).not.toHaveBeenCalled();
    });

    it('reconnects with exponential backoff up to the limit', async () => {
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

    it('resets to the initial delay after connecting and reconnects on drop', async () => {
        client.initialize.mockRejectedValueOnce(new Error('falha 1'));
        client.initialize.mockRejectedValueOnce(new Error('falha 2'));
        await provider.start();
        await vi.advanceTimersByTimeAsync(1000); // second attempt fails; the next wait is 2000
        await vi.advanceTimersByTimeAsync(2000); // third attempt succeeds
        expect(client.initialize).toHaveBeenCalledTimes(3);
        client.emit('ready');

        client.emit('disconnected', 'NAVIGATION');
        expect(provider.isReady()).toBe(false);

        await vi.advanceTimersByTimeAsync(999);
        expect(client.initialize).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(1);
        expect(client.initialize).toHaveBeenCalledTimes(4);
    });

    it('closes the old browser before every reconnection attempt', async () => {
        const order: string[] = [];
        client.initialize.mockImplementation(async () => {
            order.push('initialize');
        });
        client.destroy.mockImplementation(async () => {
            order.push('destroy');
        });
        await provider.start();
        client.emit('disconnected', 'LOGOUT');
        await vi.advanceTimersByTimeAsync(1000);

        expect(order).toEqual(['initialize', 'destroy', 'initialize']);
    });

    it('still reconnects when closing the old browser fails', async () => {
        client.destroy.mockRejectedValueOnce(new Error('já fechado'));
        await provider.start();
        client.emit('disconnected', 'LOGOUT');
        await vi.advanceTimersByTimeAsync(1000);

        expect(client.initialize).toHaveBeenCalledTimes(2);
    });

    it('never runs two initializations at once', async () => {
        let finish: () => void = () => undefined;
        client.initialize.mockImplementationOnce(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                }),
        );
        void provider.start();
        client.emit('disconnected', 'NAVIGATION');
        await vi.advanceTimersByTimeAsync(1000);

        expect(client.initialize).toHaveBeenCalledTimes(1);
        finish();
    });

    it('marks itself not ready on authentication failure', async () => {
        await provider.start();
        client.emit('ready');
        client.emit('auth_failure');
        expect(provider.isReady()).toBe(false);
    });

    it('stops reconnecting and destroys the client on stop', async () => {
        client.initialize.mockRejectedValue(new Error('sem navegador'));
        await provider.start();

        await provider.stop();
        await provider.stop();
        await vi.advanceTimersByTimeAsync(10_000);

        expect(client.initialize).toHaveBeenCalledTimes(1);
        expect(client.destroy).toHaveBeenCalledOnce();
    });

    it('shows the QR code in the terminal', () => {
        client.emit('qr', 'codigo-qr');
        expect(console.log).toHaveBeenCalled();
    });
});

describe('systemBrowserPath', () => {
    it('uses the configured path when there is one', () => {
        expect(systemBrowserPath({ PUPPETEER_EXECUTABLE_PATH: '/opt/chrome' })).toBe('/opt/chrome');
    });

    it('leaves the choice to Puppeteer when it may download its own browser', () => {
        expect(systemBrowserPath({ PUPPETEER_EXECUTABLE_PATH: '' })).toBeUndefined();
    });

    it('falls back to the system Chromium in the image, even when the path came empty', () => {
        const env = { PUPPETEER_SKIP_DOWNLOAD: 'true', PUPPETEER_EXECUTABLE_PATH: '' };
        expect(systemBrowserPath(env, () => true)).toBe('/usr/bin/chromium');
        expect(systemBrowserPath(env, () => false)).toBeUndefined();
    });
});
