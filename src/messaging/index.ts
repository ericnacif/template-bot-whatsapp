import type { Config } from '../config.ts';
import type { RedisConnection } from '../utils/redisConnection.ts';
import { CloudApiProvider, cloudCredentialsFromConfig } from './cloudApiProvider.ts';
import { InMemoryDeduplicator, RedisDeduplicator } from './deduplicator.ts';
import type { MessagingProvider } from './provider.ts';
import { WwebjsProvider } from './wwebjsProvider.ts';

/**
 * Picks the messaging channel from `MESSAGING_PROVIDER` (`wwebjs` or `cloud`). With a Redis
 * connection, Cloud API webhook deduplication is shared by every instance.
 */
export function createProvider(
    config: Pick<Config, 'messaging' | 'cloud' | 'whatsapp' | 'reconnect'>,
    { redis }: { redis?: RedisConnection | undefined } = {},
): MessagingProvider {
    switch (config.messaging.provider) {
        case 'cloud':
            return new CloudApiProvider({
                ...cloudCredentialsFromConfig(config),
                deduplicator: redis ? new RedisDeduplicator(redis) : new InMemoryDeduplicator(),
            });
        case 'wwebjs':
            return new WwebjsProvider({
                browserPath: config.whatsapp.browserPath,
                ...config.reconnect,
            });
    }
}
