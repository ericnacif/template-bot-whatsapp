import fs from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import { logInfo } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';

/** Chave do advisory lock: duas instâncias subindo juntas não aplicam a mesma migração. */
const MIGRATION_LOCK_KEY = 7_406_351_029;

const MIGRATION_FILE = /^(\d{4})_[\w-]+\.sql$/;

/**
 * Aplica, em ordem, as migrações SQL de `directory` que ainda não rodaram.
 *
 * Cada arquivo `NNNN_nome.sql` roda numa transação própria e fica registrado em
 * `schema_migrations`. Arquivos já aplicados nunca rodam de novo, então uma
 * mudança de esquema sempre entra como um arquivo novo.
 *
 * @returns as versões aplicadas nesta chamada.
 */
export async function runMigrations(pool: pg.Pool, directory: string): Promise<string[]> {
    const files = (await fs.readdir(directory)).filter((file) => MIGRATION_FILE.test(file)).sort();
    const client = await pool.connect();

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
                await client.query('ROLLBACK');
                throw new Error(`A migração ${file} falhou: ${errorMessage(error)}`, {
                    cause: error,
                });
            }
            logInfo('migration_applied', { version });
            appliedNow.push(version);
        }

        return appliedNow;
    } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {
            /* a conexão caiu; o Postgres libera o lock sozinho */
        });
        client.release();
    }
}
