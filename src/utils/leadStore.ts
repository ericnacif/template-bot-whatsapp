import fs from 'node:fs/promises';
import path from 'node:path';
import { defaultConfig } from '../config.ts';
import type { Config } from '../config.ts';
import type { Lead, LeadQuery, LeadStore } from '../domain/types.ts';
import { PostgresLeadStore } from './postgresLeadStore.ts';

/** Ordena do mais recente para o mais antigo, filtra e corta, como o driver Postgres. */
function query(leads: readonly Lead[], { limit, flowId }: LeadQuery): Lead[] {
    return leads
        .filter((lead) => flowId === undefined || lead.flowId === flowId)
        .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
        .slice(0, limit);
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

/** Grava um lead por linha (NDJSON), com permissão restrita ao dono do processo. */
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

    async list(leadQuery: LeadQuery): Promise<Lead[]> {
        let content: string;
        try {
            content = await fs.readFile(this.filePath, 'utf8');
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
            throw error;
        }
        const leads = content
            .split('\n')
            .filter((line) => line.trim() !== '')
            .map((line) => JSON.parse(line) as Lead);
        return query(leads, leadQuery);
    }
}

/** Cria o store de leads conforme `LEAD_STORE_DRIVER`. */
export function createLeadStore({ leads }: Pick<Config, 'leads'>): LeadStore {
    switch (leads.driver) {
        case 'memory':
            return new MemoryLeadStore();
        case 'file':
            return new FileLeadStore({ filePath: leads.filePath });
        case 'postgres':
            if (leads.databaseUrl === undefined) {
                throw new Error('LEAD_STORE_DRIVER=postgres exige DATABASE_URL.');
            }
            return new PostgresLeadStore({ connectionString: leads.databaseUrl });
    }
}
