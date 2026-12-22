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

/*
 * Integration suites read TEST_REDIS_URL and TEST_DATABASE_URL, never the bot's own REDIS_URL
 * and DATABASE_URL: a shell that points at real data cannot be flushed or truncated by tests.
 */

/** Logical database `database` of the test Redis, or undefined when there is none. */
export function testRedisUrl(database: number): string | undefined {
    const url = process.env.TEST_REDIS_URL;
    return url ? redisDatabaseUrl(url, database) : undefined;
}

/** The test PostgreSQL, whose database name must contain "test". */
export function testDatabaseUrl(): string | undefined {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) return undefined;
    if (!new URL(url).pathname.includes('test')) {
        throw new Error('TEST_DATABASE_URL must name a disposable database containing "test".');
    }
    return url;
}

/**
 * A schema of its own for one suite and run, so files running in parallel (or two runs against
 * the same database) never share tables. Returns a URL whose search_path is that schema.
 */
export async function createTestSchema(
    connectionString: string,
    pool: { query: (sql: string) => Promise<unknown> },
): Promise<{ url: string; schema: string; drop: () => Promise<void> }> {
    const schema = `test_${String(process.pid)}_${Math.random().toString(36).slice(2, 8)}`;
    await pool.query(`CREATE SCHEMA ${schema}`);
    const url = new URL(connectionString);
    url.searchParams.set('options', `-c search_path=${schema}`);
    return {
        url: url.toString(),
        schema,
        drop: async () => {
            await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        },
    };
}
