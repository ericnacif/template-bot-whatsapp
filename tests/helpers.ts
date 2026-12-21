import { vi } from 'vitest';
import type { IncomingMessage } from '../src/domain/types.ts';

export type FakeMessage = IncomingMessage & {
    reply: ReturnType<typeof vi.fn<(text: string) => Promise<unknown>>>;
};

/** Mensagem falsa, suficiente para exercitar os fluxos sem conectar a um canal real. */
export function makeMessage(body: string, from = '551199999999@c.us'): FakeMessage {
    return {
        from,
        body,
        reply: vi.fn<(text: string) => Promise<unknown>>().mockResolvedValue(undefined),
    };
}
