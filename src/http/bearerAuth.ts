import crypto from 'node:crypto';
import type http from 'node:http';

/** Shortest accepted token: anything shorter could be guessed. */
export const MIN_TOKEN_LENGTH = 24;

/**
 * Checks `Authorization: Bearer <token>` in constant time. Both sides go through an HMAC
 * with a random per-process key first: that makes them the same length, so the comparison
 * leaks neither the content nor the length, and nothing derived from the token is stable
 * outside this process. The token is a random secret, not a password, so it needs no slow
 * key derivation.
 */
export function bearerTokenMatcher(
    token: string,
    variable: string,
): (request: http.IncomingMessage) => boolean {
    if (token.length < MIN_TOKEN_LENGTH) {
        throw new Error(
            `${variable} must be at least ${String(MIN_TOKEN_LENGTH)} characters long.`,
        );
    }
    const key = crypto.randomBytes(32);
    const digest = (value: string) => crypto.createHmac('sha256', key).update(value).digest();
    const expected = digest(token);
    return (request) => {
        const match = /^Bearer (.+)$/.exec(request.headers.authorization ?? '');
        if (!match?.[1]) return false;
        return crypto.timingSafeEqual(digest(match[1]), expected);
    };
}
