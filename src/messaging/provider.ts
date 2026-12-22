import type { IncomingMessage } from '../domain/types.ts';
import type { HttpRoute } from '../http/server.ts';

/** Receives each channel message. The Promise settles once the message is processed. */
export type MessageHandler = (message: IncomingMessage) => Promise<void>;

/**
 * Messaging port: what the bot needs from a channel (WhatsApp Web, Cloud API, terminal…).
 *
 * The adapter converts channel messages to `IncomingMessage` and owns the
 * connection. The bot knows nothing about the channel.
 */
export interface MessagingProvider {
    /** Short channel name, used in logs and in `/ready`. */
    readonly name: string;
    /** Registers who handles incoming messages. Called once, before `start`. */
    onMessage(handler: MessageHandler): void;
    /** Connects to the channel. May resolve before the channel is ready. */
    start(): Promise<void>;
    /** Disconnects and releases resources. Idempotent. */
    stop(): Promise<void>;
    /** Whether the channel is connected and delivering messages. */
    isReady(): boolean;
    /**
     * Resolves once messages the channel already accepted have reached the handler and been
     * processed (e.g. webhooks acknowledged but still being deduplicated). Used on shutdown.
     */
    drain?(): Promise<void>;
    /**
     * Stops taking in new messages, before the drain on shutdown. For a channel that never
     * delivers a message again (WhatsApp Web), new ones would only stretch the drain and be cut
     * halfway; a channel that redelivers stops intake on its own (the Cloud API answers 503).
     */
    stopIntake?(): void;
    /** HTTP routes the channel needs (e.g. a webhook), served alongside /health. */
    readonly routes?: readonly HttpRoute[];
}
