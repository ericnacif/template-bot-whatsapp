import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.ts';
import type { Config } from '../config.ts';
import type { Lead, LeadStore } from '../domain/types.ts';

export class MemoryLeadStore implements LeadStore {
    readonly leads: Lead[] = [];

    async save(lead: Lead): Promise<Lead> {
        this.leads.push(lead);
        return lead;
    }
}

/** Grava um lead por linha (NDJSON), com permissão restrita ao dono do processo. */
export class FileLeadStore implements LeadStore {
    readonly filePath: string;

    constructor({ filePath = config.leads.filePath }: { filePath?: string } = {}) {
        this.filePath = path.resolve(process.cwd(), filePath);
    }

    async save(lead: Lead): Promise<Lead> {
        await fs.mkdir(path.dirname(this.filePath), { recursive: true });
        await fs.appendFile(this.filePath, `${JSON.stringify(lead)}\n`, { mode: 0o600 });
        return lead;
    }
}

/** Cria o store de leads conforme `LEAD_STORE_DRIVER`. */
export function createLeadStore({ leads }: Pick<Config, 'leads'> = config): LeadStore {
    if (leads.driver === 'memory') return new MemoryLeadStore();
    return new FileLeadStore({ filePath: leads.filePath });
}
