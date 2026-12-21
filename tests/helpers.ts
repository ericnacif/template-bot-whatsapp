import { vi } from 'vitest';
import type { IncomingMessage } from '../src/domain/types.ts';

export type FakeMessage = IncomingMessage & {
    reply: ReturnType<typeof vi.fn<(text: string) => Promise<unknown>>>;
};

/** Fake message, enough to exercise flows without a real channel. */
export function makeMessage(body: string, from = '551199999999@c.us'): FakeMessage {
    return {
        from,
        body,
        reply: vi.fn<(text: string) => Promise<unknown>>().mockResolvedValue(undefined),
    };
}

/** Same Redis server, another logical database, so integration suites can run in parallel. */
export function redisDatabaseUrl(url: string, database: number): string {
    const parsed = new URL(url);
    parsed.pathname = `/${String(database)}`;
    return parsed.toString();
}

/** A Redis URL nothing listens on (port 1 is reserved), to exercise outages without mocks. */
export function unreachableRedisUrl(): string {
    return 'redis://127.0.0.1:1';
}
