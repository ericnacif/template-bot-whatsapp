import { describe, expect, it } from 'vitest';
import { loadFlow } from '../src/config/flowLoader.ts';
import { createRouter } from '../src/flows/router.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { makeMessage } from './helpers.ts';

const handleMessage = createRouter({
    flow: loadFlow('config/flows/default.json'),
    sessions: new InMemorySessionStore(),
    leads: new MemoryLeadStore(),
});

describe('createRouter', () => {
    it('answers the ping command', async () => {
        const message = makeMessage('ping', '5511222220001@c.us');
        await handleMessage(message);
        expect(message.reply).toHaveBeenCalledTimes(1);
        expect(message.reply.mock.calls[0]?.[0]).toMatch(/pong/i);
    });

    it('recognizes the command case-insensitively', async () => {
        const message = makeMessage('PING', '5511222220002@c.us');
        await handleMessage(message);
        expect(message.reply.mock.calls[0]?.[0]).toMatch(/pong/i);
    });

    it('delegates to the menu flow when it is not a command', async () => {
        const message = makeMessage('oi', '5511222220003@c.us');
        await handleMessage(message);
        expect(message.reply).toHaveBeenCalledTimes(1);
    });
});
