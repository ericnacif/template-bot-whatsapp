import crypto from 'node:crypto';
import type http from 'node:http';

/** Shortest accepted token: anything shorter could be guessed. */
export const MIN_TOKEN_LENGTH = 24;

function digest(value: string): Buffer {
    return crypto.createHash('sha256').update(value).digest();
}

/**
 * Checks `Authorization: Bearer <token>` in constant time: hashing both sides first makes
 * them the same length, so the comparison leaks neither the content nor the length.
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
    const expected = digest(token);
    return (request) => {
        const match = /^Bearer (.+)$/.exec(request.headers.authorization ?? '');
        if (!match?.[1]) return false;
        return crypto.timingSafeEqual(digest(match[1]), expected);
    };
}
