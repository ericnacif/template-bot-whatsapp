import { describe, expect, it } from 'vitest';
import { boolFromEnv, enumFromEnv, intFromEnv, loadConfig } from '../src/config.ts';

describe('config helpers', () => {
    it('rejects invalid integers', () => {
        expect(() => intFromEnv('TEST_INTEGER', 10, { env: { TEST_INTEGER: '-1' } })).toThrow(
            /integer/,
        );
        expect(() => intFromEnv('TEST_INTEGER', 10, { env: { TEST_INTEGER: '1.5' } })).toThrow(
            /TEST_INTEGER/,
        );
    });

    it('accepts only explicit booleans', () => {
        expect(boolFromEnv('TEST_BOOLEAN', false, { TEST_BOOLEAN: 'true' })).toBe(true);
        expect(() => boolFromEnv('TEST_BOOLEAN', false, { TEST_BOOLEAN: 'sim' })).toThrow(/true/);
    });

    it('rejects values outside the allowed list', () => {
        expect(() =>
            enumFromEnv('TEST_ENUM', 'memory', ['memory', 'redis'], { TEST_ENUM: 'arquivo' }),
        ).toThrow(/memory/);
    });

    it('treats an empty value as missing', () => {
        expect(intFromEnv('TEST_INTEGER', 10, { env: { TEST_INTEGER: '' } })).toBe(10);
    });
});

describe('loadConfig', () => {
    it('reads only the environment it receives', () => {
        const config = loadConfig({
            SESSION_DRIVER: 'redis',
            SESSION_TTL_MINUTES: '2',
            HTTP_PORT: '0',
            ADMIN_API_TOKEN: 'x'.repeat(32),
        });

        expect(config.session).toEqual({
            driver: 'redis',
            ttlMs: 120_000,
            redisUrl: 'redis://127.0.0.1:6379',
            redisKeyPrefix: '',
        });
        expect(config.http.port).toBe(0);
        expect(config.admin.apiToken).toHaveLength(32);
    });

    it('falls back to defaults with an empty environment', () => {
        const config = loadConfig({});

        expect(config.messaging.provider).toBe('wwebjs');
        expect(config.leads.driver).toBe('file');
        expect(config.logging).toEqual({
            level: 'info',
            includeMessageBody: false,
            hashSecret: '',
        });
    });

    it('keeps HEALTH_PORT as the legacy name of HTTP_PORT', () => {
        expect(loadConfig({ HEALTH_PORT: '8080' }).http.port).toBe(8080);
        expect(loadConfig({ HEALTH_PORT: '8080', HTTP_PORT: '9090' }).http.port).toBe(9090);
    });

    it('ignores a leftover HEALTH_PORT once HTTP_PORT is set, and rejects impossible ports', () => {
        expect(loadConfig({ HEALTH_PORT: 'old', HTTP_PORT: '9090' }).http.port).toBe(9090);
        expect(() => loadConfig({ HTTP_PORT: '70000' })).toThrow(
            'HTTP_PORT must be an integer less than or equal to 65535.',
        );
    });

    it('rejects an unknown channel or session driver', () => {
        expect(() => loadConfig({ MESSAGING_PROVIDER: 'telegram' })).toThrow(/MESSAGING_PROVIDER/);
        expect(() => loadConfig({ SESSION_DRIVER: 'file' })).toThrow(/SESSION_DRIVER/);
    });

    it('reads the rate limit and the metrics token', () => {
        const config = loadConfig({
            RATE_LIMIT_WINDOW_SECONDS: '5',
            RATE_LIMIT_MAX_MESSAGES: '7',
            METRICS_TOKEN: 'm'.repeat(24),
        });
        expect(config.rateLimit).toEqual({ windowMs: 5000, maxMessages: 7 });
        expect(config.metrics.token).toBe('m'.repeat(24));
    });
});

describe('CLOUD_API_WEBHOOK_PATH', () => {
    it('accepts a URL path and defaults to /webhook', () => {
        expect(loadConfig({}).cloud.webhookPath).toBe('/webhook');
        expect(loadConfig({ CLOUD_API_WEBHOOK_PATH: '/meta/webhook-1' }).cloud.webhookPath).toBe(
            '/meta/webhook-1',
        );
    });

    it('refuses a path without the leading slash, which no request would ever match', () => {
        expect(() => loadConfig({ CLOUD_API_WEBHOOK_PATH: 'webhook' })).toThrow(
            'must be a URL path starting with "/"',
        );
    });

    it("refuses a path that would hide one of the bot's own routes", () => {
        for (const path of ['/metrics', '/admin', '/health']) {
            expect(() => loadConfig({ CLOUD_API_WEBHOOK_PATH: path })).toThrow(
                'which the bot already serves',
            );
        }
    });
});
