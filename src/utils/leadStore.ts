import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { defaultConfig } from '../config.ts';
import type { Config } from '../config.ts';
import type { Lead, LeadQuery, LeadStore } from '../domain/types.ts';
import { logWarn } from '../middlewares/logger.ts';
import { PostgresLeadStore } from './postgresLeadStore.ts';

/** Newest first, then by id, like the Postgres driver. */
function newestFirst(a: Lead, b: Lead): number {
    return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

/** Sorts newest first, filters and limits, like the Postgres driver. */
function query(leads: readonly Lead[], { limit, flowId }: LeadQuery): Lead[] {
    return leads
        .filter((lead) => flowId === undefined || lead.flowId === flowId)
        .toSorted(newestFirst)
        .slice(0, limit);
}

function isLead(value: unknown): value is Lead {
    if (typeof value !== 'object' || value === null) return false;
    const { id, flowId, contactId, createdAt } = value as Record<string, unknown>;
    return [id, flowId, contactId, createdAt].every((field) => typeof field === 'string');
}

export class MemoryLeadStore implements LeadStore {
    readonly leads: Lead[] = [];

    async save(lead: Lead): Promise<Lead> {
        this.leads.push(lead);
        return lead;
    }

    async list(leadQuery: LeadQuery): Promise<Lead[]> {
        return query(this.leads, leadQuery);
    }
}

/** Writes one lead per line (NDJSON), readable only by the process owner. */
export class FileLeadStore implements LeadStore {
    readonly filePath: string;

    constructor({ filePath = defaultConfig.leads.filePath }: { filePath?: string } = {}) {
        this.filePath = path.resolve(process.cwd(), filePath);
    }

    async save(lead: Lead): Promise<Lead> {
        await fs.mkdir(path.dirname(this.filePath), { recursive: true });
        await fs.appendFile(this.filePath, `${JSON.stringify(lead)}\n`, { mode: 0o600 });
        return lead;
    }

    /**
     * Reads the file line by line and keeps only the newest `limit` leads in memory. A line that
     * is not a lead (a write cut short by a crash, a manual edit) is skipped and counted in the
     * log, so one bad line never takes the panel down.
     */
    async list({ limit, flowId }: LeadQuery): Promise<Lead[]> {
        const stream = createReadStream(this.filePath, { encoding: 'utf8' });
        const kept: Lead[] = [];
        let skipped = 0;
        try {
            for await (const line of readline.createInterface({
                input: stream,
                crlfDelay: Infinity,
            })) {
                if (line.trim() === '') continue;
                let lead: unknown;
                try {
                    lead = JSON.parse(line);
                } catch {
                    lead = undefined;
                }
                if (!isLead(lead)) {
                    skipped += 1;
                    continue;
                }
                if (flowId !== undefined && lead.flowId !== flowId) continue;
                kept.push(lead);
                if (kept.length > limit * 2) {
                    kept.sort(newestFirst);
                    kept.length = limit;
                }
            }
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
            throw error;
        }
        if (skipped > 0) logWarn('lead_file_invalid_lines', { skipped });
        return kept.sort(newestFirst).slice(0, limit);
    }
}

/** Creates the lead store for `LEAD_STORE_DRIVER`. */
export function createLeadStore({ leads }: Pick<Config, 'leads'>): LeadStore {
    switch (leads.driver) {
        case 'memory':
            return new MemoryLeadStore();
        case 'file':
            return new FileLeadStore({ filePath: leads.filePath });
        case 'postgres':
            if (leads.databaseUrl === undefined) {
                throw new Error('LEAD_STORE_DRIVER=postgres requires DATABASE_URL.');
            }
            return new PostgresLeadStore({ connectionString: leads.databaseUrl });
    }
}
