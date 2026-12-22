import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../src/config.ts';
import { CloudApiProvider } from '../src/messaging/cloudApiProvider.ts';
import { InMemoryDeduplicator, RedisDeduplicator } from '../src/messaging/deduplicator.ts';
import type { RedisConnection } from '../src/utils/redisConnection.ts';
import { createProvider } from '../src/messaging/index.ts';
import { WwebjsProvider } from '../src/messaging/wwebjsProvider.ts';

const cloud = {
    accessToken: 'token',
    phoneNumberId: '123',
    appSecret: 'secret',
    verifyToken: 'verify',
    graphApiVersion: 'v26.0',
    webhookPath: '/webhook',
};

describe('createProvider', () => {
    it('uses the Cloud API when MESSAGING_PROVIDER=cloud and exposes the webhook', () => {
        const provider = createProvider({
            ...defaultConfig,
            messaging: { provider: 'cloud' },
            cloud,
        });
        expect(provider).toBeInstanceOf(CloudApiProvider);
        expect(provider.routes?.map((route) => `${route.method} ${route.path}`)).toEqual([
            'GET /webhook',
            'POST /webhook',
        ]);
    });

    it('uses whatsapp-web.js by default', () => {
        const provider = createProvider({
            ...defaultConfig,
            messaging: { provider: 'wwebjs' },
            cloud,
        });
        expect(provider).toBeInstanceOf(WwebjsProvider);
        expect(provider.routes).toBeUndefined();
    });

    it('shares webhook deduplication through Redis when a connection is given', () => {
        const config = { ...defaultConfig, messaging: { provider: 'cloud' as const }, cloud };
        const redis = {
            client: {},
            ready: Promise.resolve(),
            key: (name: string) => name,
        } as unknown as RedisConnection;
        const dedupOf = (provider: unknown) => (provider as { deduplicator: unknown }).deduplicator;

        expect(dedupOf(createProvider(config, { redis }))).toBeInstanceOf(RedisDeduplicator);
        expect(dedupOf(createProvider(config))).toBeInstanceOf(InMemoryDeduplicator);
    });
});
