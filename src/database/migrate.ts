import fs from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import { logInfo } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';

/** Advisory lock key: two instances starting together never apply the same migration. */
const MIGRATION_LOCK_KEY = 7_406_351_029;

const MIGRATION_FILE = /^(\d{4})_[\w-]+\.sql$/;

/**
 * Applies, in order, the SQL migrations in `directory` that have not run yet.
 *
 * Each `NNNN_name.sql` file runs in its own transaction and is recorded in
 * `schema_migrations`. Applied files never run again, so a schema change
 * always comes in as a new file.
 *
 * @returns the versions applied by this call.
 */
export async function runMigrations(pool: pg.Pool, directory: string): Promise<string[]> {
    const files = (await fs.readdir(directory)).filter((file) => MIGRATION_FILE.test(file)).sort();
    const client = await pool.connect();
    // Set when the connection may be unusable; it is then destroyed instead of going back to the pool.
    let broken = false;

    try {
        await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version    text        PRIMARY KEY,
                applied_at timestamptz NOT NULL DEFAULT now()
            )`);
        const { rows } = await client.query<{ version: string }>(
            'SELECT version FROM schema_migrations',
        );
        const applied = new Set(rows.map((row) => row.version));
        const appliedNow: string[] = [];

        for (const file of files) {
            const version = file.slice(0, -'.sql'.length);
            if (applied.has(version)) continue;

            const sql = await fs.readFile(path.join(directory, file), 'utf8');
            try {
                await client.query('BEGIN');
                await client.query(sql);
                await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [
                    version,
                ]);
                await client.query('COMMIT');
            } catch (error) {
                // If the connection itself failed, ROLLBACK fails too; the original error is the
                // one worth reporting.
                await client.query('ROLLBACK').catch(() => {
                    broken = true;
                });
                throw new Error(`Migration ${file} failed: ${errorMessage(error)}`, {
                    cause: error,
                });
            }
            logInfo('migration_applied', { version });
            appliedNow.push(version);
        }

        return appliedNow;
    } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {
            // The connection dropped; Postgres releases the lock by itself.
            broken = true;
        });
        client.release(broken);
    }
}
