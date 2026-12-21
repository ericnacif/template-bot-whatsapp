import type { Config } from '../config.ts';
import { CloudApiProvider, cloudCredentialsFromConfig } from './cloudApiProvider.ts';
import type { MessagingProvider } from './provider.ts';
import { WwebjsProvider } from './wwebjsProvider.ts';

/** Escolhe o canal de mensagens por `MESSAGING_PROVIDER` (`wwebjs` ou `cloud`). */
export function createProvider(
    config: Pick<Config, 'messaging' | 'cloud' | 'whatsapp' | 'reconnect'>,
): MessagingProvider {
    switch (config.messaging.provider) {
        case 'cloud':
            return new CloudApiProvider(cloudCredentialsFromConfig(config));
        case 'wwebjs':
            return new WwebjsProvider({
                browserPath: config.whatsapp.browserPath,
                ...config.reconnect,
            });
    }
}
