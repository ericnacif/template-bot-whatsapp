import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createClient } from 'redis';
import { connectRedis } from '../src/utils/redisConnection.ts';
import { RedisSessionStore } from '../src/utils/redisSessionStore.ts';
import { deleteKeys, testKeyPrefix, testRedisUrl } from './helpers.ts';

// Integration test: runs when TEST_REDIS_URL points to a Redis (CI starts one). Only this
// suite's own keys are deleted between tests, so a local bot's data is never touched.
const url = testRedisUrl(0);
const prefix = testKeyPrefix('sessions');

describe.skipIf(!url)('RedisSessionStore (integration)', () => {
    let store: RedisSessionStore;
    const admin = createClient({ url });

    beforeAll(async () => {
        store = new RedisSessionStore({ url: url ?? '', keyPrefix: prefix, ttlMs: 60_000 });
        await admin.connect();
    });

    beforeEach(async () => {
        await deleteKeys(admin, prefix);
    });

    afterAll(async () => {
        await deleteKeys(admin, prefix);
        await store.disconnect();
        await admin.close();
    });

    it('leaves a shared connection open on disconnect', async () => {
        const shared = connectRedis(url ?? '', { keyPrefix: prefix });
        const borrower = new RedisSessionStore({ connection: shared, ttlMs: 60_000 });
        await borrower.set('user-shared', { step: 'idle' });

        await borrower.disconnect();

        expect(shared.client.isOpen).toBe(true);
        await shared.close();
        expect(shared.client.isOpen).toBe(false);
    });

    it('creates, updates and removes the session with a TTL', async () => {
        expect(await store.get('user-1')).toEqual({ step: 'idle' });

        await store.set('user-1', { step: 'main_menu', lead: { name: 'Ana' } });
        expect(await store.get('user-1')).toEqual({ step: 'main_menu', lead: { name: 'Ana' } });
        const ttl = await admin.ttl(`${prefix}session:user-1`);
        expect(ttl).toBeGreaterThan(55);
        expect(ttl).toBeLessThanOrEqual(60);

        await store.reset('user-1');
        expect(await admin.exists(`${prefix}session:user-1`)).toBe(0);
    });

    it('lists active handoffs and drops them when the session changes', async () => {
        const now = Date.now();
        await store.set('later', { step: 'human_handoff', handoffUntil: now + 50_000 });
        await store.set('sooner', { step: 'human_handoff', handoffUntil: now + 10_000 });
        await store.set('expired', { step: 'human_handoff', handoffUntil: now - 1 });

        expect((await store.activeHandoffs(now)).map((item) => item.contactId)).toEqual([
            'sooner',
            'later',
        ]);

        await store.set('sooner', { step: 'idle' });
        await store.reset('later');
        expect(await store.activeHandoffs(now)).toEqual([]);
        expect(await admin.zCard(`${prefix}handoffs`)).toBe(0);
    });
});
