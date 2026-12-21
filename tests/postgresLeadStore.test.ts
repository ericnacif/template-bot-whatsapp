import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { runMigrations } from '../src/database/migrate.ts';
import type { Lead } from '../src/domain/types.ts';
import { PostgresLeadStore } from '../src/utils/postgresLeadStore.ts';

// Integration test: runs when DATABASE_URL points to a disposable database (CI starts one).
const connectionString = process.env.DATABASE_URL;

function lead(id: string, createdAt: string, extra: Partial<Lead> = {}): Lead {
    return {
        id,
        flowId: 'pousada-serra-verde',
        contactId: '5511900000201@c.us',
        createdAt,
        name: 'Ana',
        guests: '2',
        ...extra,
    };
}

describe.skipIf(!connectionString)('PostgresLeadStore (integration)', () => {
    const admin = new pg.Pool({ connectionString });
    let store: PostgresLeadStore;

    beforeAll(async () => {
        await admin.query('DROP TABLE IF EXISTS leads, schema_migrations');
        store = new PostgresLeadStore({ connectionString: connectionString ?? '' });
    });

    beforeEach(async () => {
        await store.init();
        await admin.query('TRUNCATE leads');
    });

    afterAll(async () => {
        await store.close();
        await admin.end();
    });

    it('creates the table through migrations and records the applied version', async () => {
        const { rows } = await admin.query<{ version: string }>(
            'SELECT version FROM schema_migrations ORDER BY version',
        );
        expect(rows.map((row) => row.version)).toEqual(['0001_create_leads']);
        expect(await runMigrations(admin, 'migrations')).toEqual([]);
    });

    it('saves a lead and reads it back with the flow fields', async () => {
        const saved = lead('3f6c1f2e-7a52-4b8e-9d5e-1a2b3c4d5e6f', '2026-12-21T12:00:00.000Z');

        await store.save(saved);

        expect(await store.list({ limit: 10 })).toEqual([saved]);
        const { rows } = await admin.query<{ data: unknown }>('SELECT data FROM leads');
        expect(rows[0]?.data).toEqual({ name: 'Ana', guests: '2' });
    });

    it('lists from newest to oldest, with a flow filter and limit', async () => {
        const older = lead('00000000-0000-4000-8000-000000000001', '2026-12-20T10:00:00.000Z');
        const other = lead('00000000-0000-4000-8000-000000000002', '2026-12-21T10:00:00.000Z', {
            flowId: 'default',
        });
        const newest = lead('00000000-0000-4000-8000-000000000003', '2026-12-22T10:00:00.000Z');
        for (const item of [older, newest, other]) await store.save(item);

        expect(await store.list({ limit: 10 })).toEqual([newest, other, older]);
        expect(await store.list({ limit: 1 })).toEqual([newest]);
        expect(await store.list({ limit: 10, flowId: 'pousada-serra-verde' })).toEqual([
            newest,
            older,
        ]);
    });

    it('rolls back a failing migration and does not record it', async () => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-migrations-'));
        await fs.writeFile(
            path.join(directory, '0001_broken.sql'),
            'CREATE TABLE broken_probe (id int); SELECT * FROM missing_table;',
        );

        try {
            await expect(runMigrations(admin, directory)).rejects.toThrow(
                'Migration 0001_broken.sql failed',
            );
            const { rows } = await admin.query("SELECT to_regclass('broken_probe') AS name");
            expect(rows[0]).toEqual({ name: null });
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });
});
