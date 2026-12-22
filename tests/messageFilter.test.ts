import { describe, expect, it } from 'vitest';
import { isPrivateChat, shouldIgnore } from '../src/utils/messageFilter.ts';

describe('messageFilter', () => {
    it('accepts private chats in the supported formats', () => {
        expect(isPrivateChat('5511999999999@c.us')).toBe(true);
        expect(isPrivateChat('123456789@lid')).toBe(true);
    });

    it.each([
        [{ from: '123@g.us', body: 'oi' }, 'group'],
        [{ from: 'status@broadcast', body: 'oi' }, 'status'],
        [{ from: '123@c.us', body: '   ' }, 'empty message'],
        [{ from: '123@c.us', body: 'oi', fromMe: true }, 'own message'],
        [{ from: 'canal@newsletter', body: 'oi' }, 'not a private chat'],
        [{ from: '123@c.us', body: 'oi', isStatus: true }, 'status post'],
        [{ from: '123@c.us', body: 'oi', broadcast: true }, 'broadcast list'],
    ])('ignores %o (%s)', (message, _reason) => {
        expect(shouldIgnore(message)).toBe(true);
    });

    it('processes text received in a private chat', () => {
        expect(shouldIgnore({ from: '123@c.us', body: 'oi', fromMe: false })).toBe(false);
    });

    it('lets media from a private chat through, so the bot can say it cannot read it', () => {
        expect(shouldIgnore({ from: '123@c.us', body: '', unsupportedType: 'image' })).toBe(false);
        expect(shouldIgnore({ from: '123@g.us', body: '', unsupportedType: 'image' })).toBe(true);
    });
});
