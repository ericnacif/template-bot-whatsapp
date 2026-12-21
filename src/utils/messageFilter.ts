import type { IncomingMessage } from '../domain/types.ts';

export function isPrivateChat(from = ''): boolean {
    return from.endsWith('@c.us') || from.endsWith('@lid');
}

/**
 * Ignores groups, status updates, our own messages, non-private chats and empty texts.
 * Messages flagged with `unsupportedType` (media) pass, so the bot can say it cannot read them.
 */
export function shouldIgnore(message: Partial<IncomingMessage> = {}): boolean {
    const from = message.from ?? '';
    if (from.endsWith('@g.us')) return true;
    if (from === 'status@broadcast') return true;
    if (message.isStatus || message.broadcast || message.fromMe) return true;
    if (!isPrivateChat(from)) return true;
    if (message.unsupportedType !== undefined) return false;
    if (!message.body || message.body.trim() === '') return true;
    return false;
}
