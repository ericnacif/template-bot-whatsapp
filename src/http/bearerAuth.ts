import crypto from 'node:crypto';
import type http from 'node:http';

/** Shortest accepted token: anything shorter could be guessed. */
export const MIN_TOKEN_LENGTH = 24;

/**
 * Checks `Authorization: Bearer <token>` in constant time. The presented value is copied
 * into a buffer the size of the expected token, so `timingSafeEqual` always compares the
 * same number of bytes and the only thing a wrong guess learns is whether its length was
 * right, which says nothing useful about a random secret of 24 characters or more.
 */
export function bearerTokenMatcher(
    token: string,
    variable: string,
): (request: Pick<http.IncomingMessage, 'headers'>) => boolean {
    if (token.length < MIN_TOKEN_LENGTH) {
        throw new Error(
            `${variable} must be at least ${String(MIN_TOKEN_LENGTH)} characters long.`,
        );
    }
    const expected = Buffer.from(token);
    return (request) => {
        const match = /^bearer +(.+)$/i.exec(request.headers.authorization ?? '');
        if (!match?.[1]) return false;
        const presented = Buffer.from(match[1]);
        const candidate = Buffer.alloc(expected.length);
        presented.copy(candidate);
        const sameBytes = crypto.timingSafeEqual(candidate, expected);
        return sameBytes && presented.length === expected.length;
    };
}
