import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../src/config.ts';
import { CloudApiProvider } from '../src/messaging/cloudApiProvider.ts';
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
    it('usa a Cloud API quando MESSAGING_PROVIDER=cloud e expõe o webhook', () => {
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

    it('usa o whatsapp-web.js por padrão', () => {
        const provider = createProvider({
            ...defaultConfig,
            messaging: { provider: 'wwebjs' },
            cloud,
        });
        expect(provider).toBeInstanceOf(WwebjsProvider);
        expect(provider.routes).toBeUndefined();
    });
});
