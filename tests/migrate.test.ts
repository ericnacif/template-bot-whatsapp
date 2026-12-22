import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMigrations } from '../src/database/migrate.ts';

describe('runMigrations without a database', () => {
    let directory: string;

    beforeEach(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-migrations-'));
        await fs.writeFile(path.join(directory, '0001_first.sql'), 'SELECT 1;');
    });

    afterEach(async () => {
        await fs.rm(directory, { recursive: true, force: true });
    });

    function fakePool(failOn: (sql: string) => boolean) {
        const release = vi.fn();
        const query = vi.fn(async (sql: string) => {
            if (failOn(sql)) throw new Error(`failed: ${sql.trim().split(/\s/)[0] ?? ''}`);
            return { rows: [] };
        });
        const pool = { connect: async () => ({ query, release }) } as unknown as pg.Pool;
        return { pool, query, release };
    }

    it('reports the migration error even when ROLLBACK fails, and discards the connection', async () => {
        const { pool, release } = fakePool((sql) => sql === 'SELECT 1;' || sql === 'ROLLBACK');

        await expect(runMigrations(pool, directory)).rejects.toThrow(
            'Migration 0001_first.sql failed: failed: SELECT',
        );
        expect(release).toHaveBeenCalledWith(true);
    });

    it('returns a healthy connection to the pool after a rolled-back migration', async () => {
        const { pool, release } = fakePool((sql) => sql === 'SELECT 1;');

        await expect(runMigrations(pool, directory)).rejects.toThrow('Migration 0001_first.sql');
        expect(release).toHaveBeenCalledWith(false);
    });
});
