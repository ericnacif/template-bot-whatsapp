/**
 * Tipos do domínio, independentes do canal de mensageria.
 */

/** Mensagem recebida, no formato mínimo de que os fluxos precisam. */
export interface IncomingMessage {
    /** Identificador do contato no canal (ex.: `5511999999999@c.us`). */
    readonly from: string;
    readonly body: string;
    readonly fromMe?: boolean;
    readonly isStatus?: boolean;
    readonly broadcast?: boolean;
    /** Responde ao contato no mesmo canal. */
    reply(text: string): Promise<unknown>;
}

/** Dados coletados pelos nodes `input`, indexados pelo `field` de cada node. */
export type LeadData = Record<string, string>;

export interface Session {
    /** Node atual do fluxo, `idle` ou `human_handoff`. */
    step: string;
    lead?: LeadData;
    /** Timestamp (ms) até quando o bot fica em silêncio no atendimento humano. */
    handoffUntil?: number;
}

export interface Lead extends LeadData {
    id: string;
    flowId: string;
    contactId: string;
    createdAt: string;
}

export interface SessionStore {
    get(userId: string): Promise<Session>;
    set(userId: string, data: Session): Promise<Session>;
    reset(userId: string): Promise<void>;
    sweep(): Promise<void>;
    disconnect?(): Promise<void>;
}

export interface LeadStore {
    save(lead: Lead): Promise<Lead>;
}
