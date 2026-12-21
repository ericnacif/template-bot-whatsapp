/**
 * Tipos do domínio, independentes do canal de mensageria.
 */

/** A menu option shown as a tappable button or list row; tapping it sends `id` back. */
export interface MenuChoice {
    readonly id: string;
    readonly title: string;
}

/** Mensagem recebida, no formato mínimo de que os fluxos precisam. */
export interface IncomingMessage {
    /** Identificador do contato no canal (ex.: `5511999999999@c.us`). */
    readonly from: string;
    readonly body: string;
    readonly fromMe?: boolean;
    readonly isStatus?: boolean;
    readonly broadcast?: boolean;
    /**
     * Set when the contact sent something the bot cannot read (image, audio, location…), with
     * the channel's name for it. `body` is empty then.
     */
    readonly unsupportedType?: string;
    /** Responde ao contato no mesmo canal. */
    reply(text: string): Promise<unknown>;
    /**
     * Sends a menu with tappable options, where the channel has them (Cloud API buttons and
     * lists). Channels without it get the menu as text through `reply`.
     */
    replyMenu?(text: string, choices: readonly MenuChoice[]): Promise<unknown>;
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

/** Contato em atendimento humano, com o bot em silêncio. */
export interface ActiveHandoff {
    contactId: string;
    /** Timestamp (ms) em que o bot volta a responder: o fim do handoff ou da sessão. */
    until: number;
}

export interface SessionStore {
    get(userId: string): Promise<Session>;
    set(userId: string, data: Session): Promise<Session>;
    reset(userId: string): Promise<void>;
    sweep(): Promise<void>;
    /** Contatos em atendimento humano em `now`, do que termina primeiro ao último. */
    activeHandoffs(now: number): Promise<ActiveHandoff[]>;
    disconnect?(): Promise<void>;
}

export interface LeadQuery {
    /** Máximo de leads devolvidos. */
    limit: number;
    /** Só leads deste fluxo. */
    flowId?: string | undefined;
}

export interface LeadStore {
    save(lead: Lead): Promise<Lead>;
    /** Leads do mais recente para o mais antigo. */
    list(query: LeadQuery): Promise<Lead[]>;
    /** Prepara o armazenamento (ex.: aplica migrações). Chamado no início do bot. */
    init?(): Promise<void>;
    /** Libera conexões. Chamado no desligamento. */
    close?(): Promise<void>;
}
