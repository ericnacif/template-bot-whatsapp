import { describe, expect, it, vi } from 'vitest';
import {
    anonymizeUserId,
    configureLogger,
    logInfo,
    logMessage,
} from '../src/middlewares/logger.ts';

describe('logger', () => {
    it('produces a stable identifier without exposing the number', () => {
        const phone = '5511999999999@c.us';
        const first = anonymizeUserId(phone, 'test-secret');
        const second = anonymizeUserId(phone, 'test-secret');

        expect(first).toBe(second);
        expect(first).not.toContain('5511999999999');
        expect(first).toHaveLength(16);
    });

    it('leaves out the phone number and message content by default', () => {
        const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const phone = '5511999999999@c.us';
        const body = 'meu dado privado';

        logMessage({ from: phone, body });

        const line = String(spy.mock.calls[0]?.[0]);
        const entry = JSON.parse(line) as Record<string, unknown>;
        expect(entry.userHash).toBeDefined();
        expect(entry.bodyLength).toBe(Buffer.byteLength(body, 'utf8'));
        expect(entry).not.toHaveProperty('body');
        expect(line).not.toContain(phone);
        expect(line).not.toContain(body);
        spy.mockRestore();
    });

    it('follows the settings applied by the composition root', () => {
        const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const defaults = { level: 'info', includeMessageBody: false, hashSecret: '' } as const;
        try {
            configureLogger({ ...defaults, level: 'warn' });
            logInfo('hidden');
            expect(spy).not.toHaveBeenCalled();

            configureLogger({ level: 'info', includeMessageBody: true, hashSecret: 'fixed' });
            logMessage({ from: '5511999999999@c.us', body: 'oi' });
            const entry = JSON.parse(String(spy.mock.calls[0]?.[0])) as Record<string, unknown>;
            expect(entry.body).toBe('oi');
            expect(entry.userHash).toBe(anonymizeUserId('5511999999999@c.us', 'fixed'));
        } finally {
            configureLogger(defaults);
            spy.mockRestore();
        }
    });
});
