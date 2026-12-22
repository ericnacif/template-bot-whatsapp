import type http from 'node:http';
import { describe, expect, it } from 'vitest';
import { bearerTokenMatcher, MIN_TOKEN_LENGTH } from '../src/http/bearerAuth.ts';

const TOKEN = 'a'.repeat(MIN_TOKEN_LENGTH) + 'bcdef';

function request(authorization?: string): Pick<http.IncomingMessage, 'headers'> {
    return { headers: authorization === undefined ? {} : { authorization } };
}

describe('bearerTokenMatcher', () => {
    const matches = bearerTokenMatcher(TOKEN, 'TEST_TOKEN');

    it('accepts the exact token', () => {
        expect(matches(request(`Bearer ${TOKEN}`))).toBe(true);
    });

    it('reads the scheme case-insensitively, as RFC 9110 requires', () => {
        expect(matches(request(`bearer ${TOKEN}`))).toBe(true);
        expect(matches(request(`BEARER  ${TOKEN}`))).toBe(true);
    });

    it('rejects a missing header, another scheme and a wrong token', () => {
        expect(matches(request())).toBe(false);
        expect(matches(request(`Basic ${TOKEN}`))).toBe(false);
        expect(matches(request(`Bearer ${'x'.repeat(TOKEN.length)}`))).toBe(false);
    });

    it('rejects a prefix or an extension of the token', () => {
        expect(matches(request(`Bearer ${TOKEN.slice(0, -1)}`))).toBe(false);
        expect(matches(request(`Bearer ${TOKEN}x`))).toBe(false);
    });

    it('refuses tokens that are too short', () => {
        expect(() => bearerTokenMatcher('short', 'TEST_TOKEN')).toThrow(
            `TEST_TOKEN must be at least ${String(MIN_TOKEN_LENGTH)} characters long.`,
        );
    });
});
