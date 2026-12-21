import type { IncomingMessage } from '../src/domain/types.ts';
import type { MessageHandler, MessagingProvider } from '../src/messaging/provider.ts';

/** Canal em memória: os testes entregam mensagens e esperam o bot terminar de processá-las. */
export class FakeProvider implements MessagingProvider {
    readonly name = 'fake';
    started = false;
    stopped = false;
    private handler: MessageHandler | null = null;

    onMessage(handler: MessageHandler): void {
        this.handler = handler;
    }

    async start(): Promise<void> {
        this.started = true;
    }

    async stop(): Promise<void> {
        this.stopped = true;
    }

    isReady(): boolean {
        return this.started && !this.stopped;
    }

    deliver(message: IncomingMessage): Promise<void> {
        if (!this.handler) throw new Error('Nenhum handler registrado.');
        return this.handler(message);
    }
}
