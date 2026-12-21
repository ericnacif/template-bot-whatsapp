import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Lead } from '../src/domain/types.ts';
import { createLeadStore, FileLeadStore, MemoryLeadStore } from '../src/utils/leadStore.ts';
import { PostgresLeadStore } from '../src/utils/postgresLeadStore.ts';

function lead(id: string, extra: Record<string, string> = {}): Lead {
    return {
        id,
        flowId: 'flow',
        contactId: '5511999999999@c.us',
        createdAt: '2026-12-21T12:00:00.000Z',
        ...extra,
    };
}

const older = lead('a', { createdAt: '2026-12-20T10:00:00.000Z' });
const newer = lead('b', { createdAt: '2026-12-21T10:00:00.000Z', flowId: 'other' });
const newest = lead('c', { createdAt: '2026-12-22T10:00:00.000Z' });

describe('leadStore', () => {
    it('armazena leads em memória', async () => {
        const store = new MemoryLeadStore();
        await store.save(lead('lead-1'));
        expect(store.leads).toEqual([lead('lead-1')]);
    });

    it('persiste um lead por linha em arquivo', async () => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-leads-'));
        const filePath = path.join(directory, 'leads.ndjson');
        const store = new FileLeadStore({ filePath });

        try {
            await store.save(lead('lead-1', { name: 'Eric' }));
            await store.save(lead('lead-2', { name: 'Ana' }));
            const lines = (await fs.readFile(filePath, 'utf8')).trim().split('\n');

            expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
                lead('lead-1', { name: 'Eric' }),
                lead('lead-2', { name: 'Ana' }),
            ]);
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    it('lista em memória do mais recente ao mais antigo, com filtro e limite', async () => {
        const store = new MemoryLeadStore();
        for (const item of [older, newest, newer]) await store.save(item);

        expect(await store.list({ limit: 10 })).toEqual([newest, newer, older]);
        expect(await store.list({ limit: 1 })).toEqual([newest]);
        expect(await store.list({ limit: 10, flowId: 'flow' })).toEqual([newest, older]);
    });

    it('lista do arquivo NDJSON e devolve vazio se ele ainda não existe', async () => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-leads-'));
        const store = new FileLeadStore({ filePath: path.join(directory, 'leads.ndjson') });

        try {
            expect(await store.list({ limit: 10 })).toEqual([]);
            for (const item of [older, newest, newer]) await store.save(item);
            expect(await store.list({ limit: 2, flowId: 'flow' })).toEqual([newest, older]);
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    it('repassa erros de leitura que não sejam arquivo inexistente', async () => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-leads-'));
        const store = new FileLeadStore({ filePath: directory });

        try {
            await expect(store.list({ limit: 1 })).rejects.toThrow();
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });
});

describe('createLeadStore', () => {
    it('escolhe o driver pela configuração', () => {
        const leads = { filePath: 'data/x.ndjson', databaseUrl: undefined };
        expect(createLeadStore({ leads: { ...leads, driver: 'memory' } })).toBeInstanceOf(
            MemoryLeadStore,
        );
        const fileStore = createLeadStore({ leads: { ...leads, driver: 'file' } });
        if (!(fileStore instanceof FileLeadStore)) throw new Error('driver errado');
        expect(fileStore.filePath).toMatch(/data[/\\]x\.ndjson$/);
    });

    it('exige DATABASE_URL para o driver postgres', async () => {
        const leads = { driver: 'postgres', filePath: 'x' } as const;
        expect(() => createLeadStore({ leads: { ...leads, databaseUrl: undefined } })).toThrow(
            'DATABASE_URL',
        );

        const store = createLeadStore({
            leads: { ...leads, databaseUrl: 'postgres://bot@127.0.0.1:1/bot' },
        });
        expect(store).toBeInstanceOf(PostgresLeadStore);
        await store.close?.();
    });
});
