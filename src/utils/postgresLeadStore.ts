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
    /** SQL migrations folder, relative to the working directory. */
    migrationsDir?: string;
}

/**
 * Leads in PostgreSQL. Fixed columns hold where the lead came from; the fields
 * collected by the flow, which differ from flow to flow, go in `data` (jsonb).
 *
 * The table is created by the migrations in `migrations/`, applied on `init`.
 */
export class PostgresLeadStore implements LeadStore {
    private readonly pool: pg.Pool;
    private readonly migrationsDir: string;
    private ready: Promise<void> | null = null;

    constructor({ connectionString, migrationsDir = 'migrations' }: PostgresLeadStoreOptions) {
        this.migrationsDir = path.resolve(process.cwd(), migrationsDir);
        this.pool = new pg.Pool({
            connectionString,
            max: 5,
            // Without limits, an unreachable database would hold the contact's queue forever.
            connectionTimeoutMillis: 5000,
            query_timeout: 10_000,
            idleTimeoutMillis: 30_000,
        });
        this.pool.on('error', (error) =>
            logError('postgres_pool_error', { error: errorMessage(error) }),
        );
    }

    /** Applies pending migrations. If that fails, the next call tries again. */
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
