import { describe, expect, it, vi } from 'vitest';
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
    it('stores leads in memory', async () => {
        const store = new MemoryLeadStore();
        await store.save(lead('lead-1'));
        expect(store.leads).toEqual([lead('lead-1')]);
    });

    it('persists one lead per line in a file', async () => {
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
            // Contact data: readable by the process owner only.
            expect((await fs.stat(filePath)).mode & 0o777).toBe(0o600);
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    it('lists in memory from newest to oldest, with filter and limit', async () => {
        const store = new MemoryLeadStore();
        for (const item of [older, newest, newer]) await store.save(item);

        expect(await store.list({ limit: 10 })).toEqual([newest, newer, older]);
        expect(await store.list({ limit: 1 })).toEqual([newest]);
        expect(await store.list({ limit: 10, flowId: 'flow' })).toEqual([newest, older]);
    });

    it('lists from the NDJSON file and returns nothing when it does not exist yet', async () => {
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

    it('skips lines that are not leads and keeps only the newest past the limit', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-leads-'));
        const filePath = path.join(directory, 'leads.ndjson');
        const many = Array.from({ length: 30 }, (_, index) =>
            lead(`l${String(index).padStart(2, '0')}`, {
                createdAt: `2026-12-01T00:00:${String(index).padStart(2, '0')}.000Z`,
            }),
        );
        const lines = [...many.map((item) => JSON.stringify(item)), '{"id":', '{"other":1}', ''];
        await fs.writeFile(filePath, lines.join('\n'));

        try {
            const store = new FileLeadStore({ filePath });
            expect(await store.list({ limit: 3 })).toEqual(many.slice(-3).reverse());
            expect(String(vi.mocked(console.warn).mock.calls[0]?.[0])).toContain('"skipped":2');
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    it('rethrows read errors other than a missing file', async () => {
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
    it('picks the driver from the configuration', () => {
        const leads = { filePath: 'data/x.ndjson', databaseUrl: undefined };
        expect(createLeadStore({ leads: { ...leads, driver: 'memory' } })).toBeInstanceOf(
            MemoryLeadStore,
        );
        const fileStore = createLeadStore({ leads: { ...leads, driver: 'file' } });
        if (!(fileStore instanceof FileLeadStore)) throw new Error('driver errado');
        expect(fileStore.filePath).toMatch(/data[/\\]x\.ndjson$/);
    });

    it('requires DATABASE_URL for the postgres driver', async () => {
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
