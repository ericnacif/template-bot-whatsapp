/**
 * Domain types, independent of the messaging channel.
 */

/** A menu option shown as a tappable button or list row; tapping it sends `id` back. */
export interface MenuChoice {
    readonly id: string;
    readonly title: string;
}

/** An incoming message, in the minimal shape flows need. */
export interface IncomingMessage {
    /** Contact identifier on the channel (e.g. `5511999999999@c.us`). */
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
    /** Replies to the contact on the same channel. */
    reply(text: string): Promise<unknown>;
    /**
     * Sends a menu with tappable options, where the channel has them (Cloud API buttons and
     * lists). Channels without it get the menu as text through `reply`.
     */
    replyMenu?(text: string, choices: readonly MenuChoice[]): Promise<unknown>;
}

/** Data collected by `input` nodes, keyed by each node's `field`. */
export type LeadData = Record<string, string>;

export interface Session {
    /** Current flow node, `idle` or `human_handoff`. */
    step: string;
    lead?: LeadData;
    /** Timestamp (ms) until which the bot stays silent while a person handles the chat. */
    handoffUntil?: number;
}

export interface Lead extends LeadData {
    id: string;
    flowId: string;
    contactId: string;
    createdAt: string;
}

/** A contact being handled by a person, with the bot silent. */
export interface ActiveHandoff {
    contactId: string;
    /** Timestamp (ms) when the bot answers again: the end of the handoff or of the session. */
    until: number;
}

export interface SessionStore {
    get(userId: string): Promise<Session>;
    set(userId: string, data: Session): Promise<Session>;
    reset(userId: string): Promise<void>;
    sweep(): Promise<void>;
    /** Contacts with a person at `now`, from the one ending first to the last. */
    activeHandoffs(now: number): Promise<ActiveHandoff[]>;
    disconnect?(): Promise<void>;
}

export interface LeadQuery {
    /** Maximum number of leads returned. */
    limit: number;
    /** Only leads from this flow. */
    flowId?: string | undefined;
}

export interface LeadStore {
    save(lead: Lead): Promise<Lead>;
    /** Leads from newest to oldest. */
    list(query: LeadQuery): Promise<Lead[]>;
    /** Prepares the storage (e.g. applies migrations). Called when the bot starts. */
    init?(): Promise<void>;
    /** Releases connections. Called on shutdown. */
    close?(): Promise<void>;
}
