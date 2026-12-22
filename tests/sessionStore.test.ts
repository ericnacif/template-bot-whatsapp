import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionStore, InMemorySessionStore } from '../src/utils/sessionStore.ts';

describe('InMemorySessionStore', async () => {
    it('cria uma sessão idle por padrão', async () => {
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        const session = await store.get('user-1');
        expect(session.step).toBe('idle');
    });

    it('persiste alterações de estado', async () => {
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        const session = await store.get('user-1');
        session.step = 'main_menu';
        await store.set('user-1', session);
        expect((await store.get('user-1')).step).toBe('main_menu');
    });

    it('expira a sessão após o TTL', async () => {
        const store = new InMemorySessionStore({ ttlMs: -1 });
        const session = await store.get('user-1');
        session.step = 'main_menu';
        await store.set('user-1', session);
        // Com TTL negativo, qualquer leitura seguinte é considerada expirada.
        expect((await store.get('user-1')).step).toBe('idle');
    });

    it('reset remove a sessão', async () => {
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        const session = await store.get('user-1');
        session.step = 'main_menu';
        await store.set('user-1', session);
        await store.reset('user-1');
        expect((await store.get('user-1')).step).toBe('idle');
    });
});

describe('InMemorySessionStore.sweep', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('remove apenas as sessões expiradas', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        await store.set('expirada', { step: 'main_menu' });

        vi.setSystemTime(Date.now() + 600);
        await store.set('ativa', { step: 'main_menu' });

        vi.setSystemTime(Date.now() + 600);
        await store.sweep();

        const sessions = (store as unknown as { sessions: Map<string, unknown> }).sessions;
        expect([...sessions.keys()]).toEqual(['ativa']);
    });
});

describe('createSessionStore', () => {
    it('usa memória com o TTL configurado', () => {
        const store = createSessionStore({
            session: { driver: 'memory', ttlMs: 1234, redisUrl: 'redis://localhost' },
        });
        if (!(store instanceof InMemorySessionStore)) throw new Error('driver errado');
        expect(store.ttlMs).toBe(1234);
    });
});

describe('InMemorySessionStore.activeHandoffs', () => {
    it('lista só atendimentos humanos em andamento, do que termina primeiro ao último', async () => {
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

    it('termina o handoff junto com a sessão quando ela expira antes', async () => {
        const store = new InMemorySessionStore({ ttlMs: 1000 });
        const now = Date.now();
        await store.set('user', { step: 'human_handoff', handoffUntil: now + 60 * 60_000 });

        const [entry] = await store.activeHandoffs(now);

        expect(entry?.until).toBeLessThanOrEqual(now + 1000 + 50);
        expect(await store.activeHandoffs(now + 5000)).toEqual([]);
    });
});
