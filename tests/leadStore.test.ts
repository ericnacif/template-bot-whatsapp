import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Lead } from '../src/domain/types.ts';
import { createLeadStore, FileLeadStore, MemoryLeadStore } from '../src/utils/leadStore.ts';

function lead(id: string, extra: Record<string, string> = {}): Lead {
    return {
        id,
        flowId: 'flow',
        contactId: '5511999999999@c.us',
        createdAt: '2026-12-21T12:00:00.000Z',
        ...extra,
    };
}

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
});

describe('createLeadStore', () => {
    it('escolhe o driver pela configuração', () => {
        expect(createLeadStore({ leads: { driver: 'memory', filePath: 'x' } })).toBeInstanceOf(
            MemoryLeadStore,
        );
        const fileStore = createLeadStore({ leads: { driver: 'file', filePath: 'data/x.ndjson' } });
        if (!(fileStore instanceof FileLeadStore)) throw new Error('driver errado');
        expect(fileStore.filePath).toMatch(/data[/\\]x\.ndjson$/);
    });
});
