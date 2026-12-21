import type { IncomingMessage } from '../domain/types.ts';

export function isPrivateChat(from = ''): boolean {
    return from.endsWith('@c.us') || from.endsWith('@lid');
}

/** Ignora grupos, status, mensagens próprias, origens não privadas e textos vazios. */
export function shouldIgnore(message: Partial<IncomingMessage> = {}): boolean {
    const from = message.from ?? '';
    if (from.endsWith('@g.us')) return true;
    if (from === 'status@broadcast') return true;
    if (message.isStatus || message.broadcast || message.fromMe) return true;
    if (!isPrivateChat(from)) return true;
    if (!message.body || message.body.trim() === '') return true;
    return false;
}
