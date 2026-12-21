import { describe, expect, it } from 'vitest';
import { createSessionStore, InMemorySessionStore } from '../src/utils/sessionStore.ts';

describe('InMemorySessionStore', async () => {
    it('creates an idle session by default', async () => {
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        const session = await store.get('user-1');
        expect(session.step).toBe('idle');
    });

    it('persists state changes', async () => {
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        const session = await store.get('user-1');
        session.step = 'main_menu';
        await store.set('user-1', session);
        expect((await store.get('user-1')).step).toBe('main_menu');
    });

    it('expires the session after the TTL', async () => {
        const store = new InMemorySessionStore({ ttlMs: -1 });
        const session = await store.get('user-1');
        session.step = 'main_menu';
        await store.set('user-1', session);
        // With a negative TTL, any later read counts as expired.
        expect((await store.get('user-1')).step).toBe('idle');
    });

    it('reset removes the session', async () => {
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        const session = await store.get('user-1');
        session.step = 'main_menu';
        await store.set('user-1', session);
        await store.reset('user-1');
        expect((await store.get('user-1')).step).toBe('idle');
    });
});

describe('createSessionStore', () => {
    it('uses memory with the configured TTL', () => {
        const store = createSessionStore({
            session: { driver: 'memory', ttlMs: 1234, redisUrl: 'redis://localhost' },
        });
        if (!(store instanceof InMemorySessionStore)) throw new Error('driver errado');
        expect(store.ttlMs).toBe(1234);
    });
});

describe('InMemorySessionStore.activeHandoffs', () => {
    it('lists only ongoing handoffs, from the one ending first to the last', async () => {
        const store = new InMemorySessionStore({ ttlMs: 60 * 60 * 1000 });
        const now = Date.now();
        await store.set('later', { step: 'human_handoff', handoffUntil: now + 20 * 60_000 });
        await store.set('sooner', { step: 'human_handoff', handoffUntil: now + 5 * 60_000 });
        await store.set('expired', { step: 'human_handoff', handoffUntil: now - 1 });
        await store.set('menu', { step: 'main_menu' });

        const active = await store.activeHandoffs(now);

        expect(active.map((item) => item.contactId)).toEqual(['sooner', 'later']);
        expect(active[0]?.until).toBe(now + 5 * 60_000);
    });

    it('ends the handoff with the session when the session expires first', async () => {
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        const now = Date.now();
        await store.set('user', { step: 'human_handoff', handoffUntil: now + 60 * 60_000 });

        const [entry] = await store.activeHandoffs(now);

        expect(entry?.until).toBeLessThanOrEqual(now + 1000 + 50);
        expect(await store.activeHandoffs(now + 5000)).toEqual([]);
    });
});
