import path from 'node:path';
import pg from 'pg';
import { runMigrations } from '../database/migrate.ts';
import type { Lead, LeadData, LeadQuery, LeadStore } from '../domain/types.ts';
import { logError } from '../middlewares/logger.ts';
import { errorMessage } from './errors.ts';

interface LeadRow {
    id: string;
    flow_id: string;
    contact_id: string;
    data: LeadData;
    created_at: Date;
}

export interface PostgresLeadStoreOptions {
    connectionString: string;
    /** Pasta das migrações SQL, relativa ao diretório de trabalho. */
    migrationsDir?: string;
}

/**
 * Leads no PostgreSQL. As colunas fixas guardam a origem do lead; os campos
 * coletados pelo fluxo, que mudam de um fluxo para outro, vão em `data` (jsonb).
 *
 * A tabela é criada pelas migrações em `migrations/`, aplicadas no `init`.
 */
export class PostgresLeadStore implements LeadStore {
    private readonly pool: pg.Pool;
    private readonly migrationsDir: string;
    private ready: Promise<void> | null = null;

    constructor({ connectionString, migrationsDir = 'migrations' }: PostgresLeadStoreOptions) {
        this.migrationsDir = path.resolve(process.cwd(), migrationsDir);
        this.pool = new pg.Pool({ connectionString, max: 5 });
        this.pool.on('error', (error) =>
            logError('postgres_pool_error', { error: errorMessage(error) }),
        );
    }

    /** Aplica as migrações pendentes. Se falhar, a próxima chamada tenta de novo. */
    init(): Promise<void> {
        this.ready ??= runMigrations(this.pool, this.migrationsDir).then(
            () => undefined,
            (error: unknown) => {
                this.ready = null;
                throw error;
            },
        );
        return this.ready;
    }

    async save(lead: Lead): Promise<Lead> {
        await this.init();
        const { id, flowId, contactId, createdAt, ...data } = lead;
        await this.pool.query(
            `INSERT INTO leads (id, flow_id, contact_id, data, created_at)
             VALUES ($1, $2, $3, $4, $5)`,
            [id, flowId, contactId, data, createdAt],
        );
        return lead;
    }

    async list({ limit, flowId }: LeadQuery): Promise<Lead[]> {
        await this.init();
        const { rows } = await this.pool.query<LeadRow>(
            `SELECT id, flow_id, contact_id, data, created_at
               FROM leads
              WHERE $2::text IS NULL OR flow_id = $2
              ORDER BY created_at DESC, id DESC
              LIMIT $1`,
            [limit, flowId ?? null],
        );
        return rows.map((row) => ({
            ...row.data,
            id: row.id,
            flowId: row.flow_id,
            contactId: row.contact_id,
            createdAt: row.created_at.toISOString(),
        }));
    }

    async close(): Promise<void> {
        await this.pool.end();
    }
}
