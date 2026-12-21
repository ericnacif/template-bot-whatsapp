import { describe, expect, it } from 'vitest';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';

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
