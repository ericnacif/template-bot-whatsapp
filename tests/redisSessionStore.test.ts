import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createClient } from 'redis';
import { connectRedis } from '../src/utils/redisConnection.ts';
import { RedisSessionStore } from '../src/utils/redisSessionStore.ts';

// Teste de integração: roda quando REDIS_URL aponta para um Redis descartável (a CI sobe um).
const url = process.env.REDIS_URL;

describe.skipIf(!url)('RedisSessionStore (integração)', () => {
    let store: RedisSessionStore;
    const admin = createClient({ url });

    beforeAll(async () => {
        store = new RedisSessionStore({ url: url ?? '', ttlMs: 60_000 });
        await admin.connect();
    });

    beforeEach(async () => {
        await admin.flushDb();
    });

    afterAll(async () => {
        await store.disconnect();
        await admin.close();
    });

    it('leaves a shared connection open on disconnect', async () => {
        const shared = connectRedis(url ?? '');
        const borrower = new RedisSessionStore({ connection: shared, ttlMs: 60_000 });
        await borrower.set('user-shared', { step: 'idle' });

        await borrower.disconnect();

        expect(shared.client.isOpen).toBe(true);
        await shared.close();
        expect(shared.client.isOpen).toBe(false);
    });

    it('cria, altera e remove a sessão com TTL', async () => {
        expect(await store.get('user-1')).toEqual({ step: 'idle' });

        await store.set('user-1', { step: 'main_menu', lead: { name: 'Ana' } });
        expect(await store.get('user-1')).toEqual({ step: 'main_menu', lead: { name: 'Ana' } });
        expect(await admin.ttl('session:user-1')).toBeGreaterThan(0);

        await store.reset('user-1');
        expect(await admin.exists('session:user-1')).toBe(0);
    });

    it('lista atendimentos humanos ativos e os tira da lista quando a sessão muda', async () => {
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
        expect(await admin.zCard('handoffs')).toBe(0);
    });

    it('limita o handoff ao TTL da sessão', async () => {
        const now = Date.now();
        await store.set('user-2', { step: 'human_handoff', handoffUntil: now + 60 * 60_000 });

        const [entry] = await store.activeHandoffs(now);

        expect(entry?.until).toBeLessThanOrEqual(Date.now() + 60_000);
    });
});
