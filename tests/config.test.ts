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
});
