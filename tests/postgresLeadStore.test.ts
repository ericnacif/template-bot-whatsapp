import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { runMigrations } from '../src/database/migrate.ts';
import type { Lead } from '../src/domain/types.ts';
import { PostgresLeadStore } from '../src/utils/postgresLeadStore.ts';
import { createTestSchema, testDatabaseUrl } from './helpers.ts';

// Integration test: runs when TEST_DATABASE_URL points to a disposable database (CI starts one).
const connectionString = testDatabaseUrl();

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
    const bootstrap = new pg.Pool({ connectionString });
    let schema: Awaited<ReturnType<typeof createTestSchema>>;
    let admin: pg.Pool;
    let store: PostgresLeadStore;

    beforeAll(async () => {
        schema = await createTestSchema(connectionString ?? '', bootstrap);
        admin = new pg.Pool({ connectionString: schema.url });
        store = new PostgresLeadStore({ connectionString: schema.url });
    });

    beforeEach(async () => {
        await store.init();
        await admin.query('TRUNCATE leads');
    });

    afterAll(async () => {
        await store.close();
        await admin.end();
        await schema.drop();
        await bootstrap.end();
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

    it('breaks ties on the same instant by id, newest id first', async () => {
        const at = '2026-12-22T09:00:00.000Z';
        const first = lead('00000000-0000-4000-8000-00000000000a', at);
        const second = lead('00000000-0000-4000-8000-00000000000b', at);
        await store.save(first);
        await store.save(second);

        expect((await store.list({ limit: 2 })).map((item) => item.id)).toEqual([
            second.id,
            first.id,
        ]);
    });

    it('tries the migrations again on the next call after a failure', async () => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-migrations-'));
        const file = path.join(directory, '0001_retry_probe.sql');
        await fs.writeFile(file, 'SELECT * FROM missing_table;');
        const retrying = new PostgresLeadStore({
            connectionString: schema.url,
            migrationsDir: directory,
        });
        try {
            await expect(retrying.init()).rejects.toThrow('Migration 0001_retry_probe.sql failed');
            await fs.writeFile(file, 'SELECT 1;');
            await expect(retrying.init()).resolves.toBeUndefined();
        } finally {
            await retrying.close();
            await admin.query("DELETE FROM schema_migrations WHERE version = '0001_retry_probe'");
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    it('keeps NUL and unpaired surrogates from making every save fail', async () => {
        const odd = lead('00000000-0000-4000-8000-000000000009', '2026-12-22T11:00:00.000Z', {
            name: 'Ana\u0000 Souza',
            notes: 'x\uD800y',
        });

        await store.save(odd);

        const [saved] = await store.list({ limit: 1 });
        expect(saved).toMatchObject({ name: 'Ana Souza', notes: 'x\uFFFDy' });
    });

    it('runs migrations without the query timeout of the lead queries', async () => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-migrations-'));
        await fs.writeFile(path.join(directory, '0001_slow.sql'), 'SELECT pg_sleep(0.5);');
        const slow = new PostgresLeadStore({
            connectionString: schema.url,
            migrationsDir: directory,
            queryTimeoutMs: 100,
        });
        try {
            await expect(slow.init()).resolves.toBeUndefined();
        } finally {
            await slow.close();
            await admin.query("DELETE FROM schema_migrations WHERE version = '0001_slow'");
            await fs.rm(directory, { recursive: true, force: true });
        }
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
            const recorded = await admin.query(
                "SELECT 1 FROM schema_migrations WHERE version = '0001_broken'",
            );
            expect(recorded.rowCount).toBe(0);

            // Once fixed, the same file applies on the next start.
            await fs.writeFile(
                path.join(directory, '0001_broken.sql'),
                'CREATE TABLE broken_probe (id int);',
            );
            expect(await runMigrations(admin, directory)).toEqual(['0001_broken']);
            await admin.query('DROP TABLE broken_probe');
            await admin.query("DELETE FROM schema_migrations WHERE version = '0001_broken'");
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });
});
