import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RedisConnection } from '../src/utils/redisConnection.ts';
import { createContactLock, noContactLock, RedisContactLock } from '../src/utils/contactLock.ts';
import { connectRedis } from '../src/utils/redisConnection.ts';
import { redisDatabaseUrl } from './helpers.ts';

describe('createContactLock', () => {
    it('does not lock without Redis', async () => {
        expect(createContactLock()).toBe(noContactLock);
        expect(await noContactLock.run('c1', () => Promise.resolve(7))).toBe(7);
    });
});

describe('RedisContactLock', () => {
    it('runs the task anyway when Redis fails', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const broken = {
            ready: Promise.resolve(),
            key: (name: string) => name,
            client: {
                set: () => Promise.reject(new Error('ECONNREFUSED')),
                eval: () => Promise.reject(new Error('ECONNREFUSED')),
            },
        } as unknown as RedisConnection;

        const lock = new RedisContactLock(broken);
        expect(await lock.run('c1', () => Promise.resolve('ok'))).toBe('ok');
    });
});

// Database 4, so other suites cannot interfere.
const url = process.env.REDIS_URL && redisDatabaseUrl(process.env.REDIS_URL, 4);

describe.skipIf(!url)('RedisContactLock (integration)', () => {
    let redis: RedisConnection;

    beforeAll(async () => {
        redis = connectRedis(url ?? '', { keyPrefix: `test:${String(process.pid)}:` });
        await redis.ready;
    });

    afterAll(async () => {
        await redis.close();
    });

    it('runs one contact at a time across instances', async () => {
        const contact = `c-${String(Date.now())}`;
        const first = new RedisContactLock(redis, { retryMs: 5 });
        const second = new RedisContactLock(redis, { retryMs: 5 });
        const events: string[] = [];
        const task = (name: string) => async () => {
            events.push(`${name}:start`);
            await new Promise((resolve) => setTimeout(resolve, 30));
            events.push(`${name}:end`);
        };

        await Promise.all([first.run(contact, task('a')), second.run(contact, task('b'))]);

        expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
        expect(await redis.client.exists(redis.key(`lock:contact:${contact}`))).toBe(0);
    });

    it('does not release a lock that another instance took after it expired', async () => {
        const contact = `c-exp-${String(Date.now())}`;
        const key = redis.key(`lock:contact:${contact}`);
        const lock = new RedisContactLock(redis, { ttlMs: 20 });

        await lock.run(contact, async () => {
            await new Promise((resolve) => setTimeout(resolve, 40));
            await redis.client.set(key, 'someone-else');
        });

        expect(await redis.client.get(key)).toBe('someone-else');
        await redis.client.del(key);
    });

    it('processes anyway after waiting too long', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const contact = `c-wait-${String(Date.now())}`;
        const key = redis.key(`lock:contact:${contact}`);
        await redis.client.set(key, 'stuck', { expiration: { type: 'PX', value: 60_000 } });

        const lock = new RedisContactLock(redis, { waitMs: 30, retryMs: 5 });
        expect(await lock.run(contact, () => Promise.resolve('done'))).toBe('done');
        expect(await redis.client.get(key)).toBe('stuck');
        await redis.client.del(key);
    });
});
