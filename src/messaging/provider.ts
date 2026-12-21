import type { IncomingMessage } from '../domain/types.ts';
import type { HttpRoute } from '../http/server.ts';

/** Recebe cada mensagem do canal. A Promise termina quando a mensagem foi processada. */
export type MessageHandler = (message: IncomingMessage) => Promise<void>;

/**
 * Porta de mensageria: o que o bot precisa de um canal (WhatsApp Web, Cloud API, terminal…).
 *
 * O adaptador converte as mensagens do canal para `IncomingMessage` e cuida da
 * conexão. O bot não conhece nenhum detalhe do canal.
 */
export interface MessagingProvider {
    /** Nome curto do canal, usado em logs e no `/ready`. */
    readonly name: string;
    /** Registra quem trata as mensagens recebidas. Chamado uma vez, antes de `start`. */
    onMessage(handler: MessageHandler): void;
    /** Conecta ao canal. Pode resolver antes de o canal ficar pronto. */
    start(): Promise<void>;
    /** Desconecta e libera recursos. Idempotente. */
    stop(): Promise<void>;
    /** Indica se o canal está conectado e entregando mensagens. */
    isReady(): boolean;
    /** Rotas HTTP de que o canal precisa (ex.: webhook), servidas junto com o /health. */
    readonly routes?: readonly HttpRoute[];
}
