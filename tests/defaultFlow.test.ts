import { describe, expect, it } from 'vitest';
import { loadFlow } from '../src/config/flowLoader.ts';
import { configurableFlow } from '../src/flows/configurableFlow.ts';
import type { IncomingMessage } from '../src/domain/types.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { flowMessages } from '../src/utils/messages.ts';
import { makeMessage } from './helpers.ts';

// Expected texts come from the active flow itself, so the test does not duplicate content.
const flow = loadFlow('config/flows/default.json');
const text = (nodeId: string) => flow.nodes[nodeId]?.message;
const dependencies = { flow, sessions: new InMemorySessionStore(), leads: new MemoryLeadStore() };
const mainMenuFlow = (message: IncomingMessage) => configurableFlow(message, dependencies);

let counter = 0;
function uniqueUser() {
    counter += 1;
    return `5511000000${counter}@c.us`;
}

describe('default flow (config/flows/default.json)', () => {
    it('answers a greeting keyword with the main menu', async () => {
        const message = makeMessage('oi', uniqueUser());
        await mainMenuFlow(message);
        expect(message.reply).toHaveBeenCalledWith(text('main_menu'));
    });

    it('guides the user who writes something out of context', async () => {
        const message = makeMessage('qualquer coisa', uniqueUser());
        await mainMenuFlow(message);
        expect(message.reply).toHaveBeenCalledWith(flow.messages?.noContext);
    });

    it('goes from the main menu to the information submenu', async () => {
        const user = uniqueUser();

        const start = makeMessage('menu', user);
        await mainMenuFlow(start);
        expect(start.reply).toHaveBeenCalledWith(text('main_menu'));

        const option = makeMessage('1', user);
        await mainMenuFlow(option);
        expect(option.reply).toHaveBeenCalledWith(text('submenu_info'));
    });

    it('goes back to the main menu on 0 in the submenu', async () => {
        const user = uniqueUser();
        await mainMenuFlow(makeMessage('menu', user));
        await mainMenuFlow(makeMessage('1', user));

        const back = makeMessage('0', user);
        await mainMenuFlow(back);
        expect(back.reply).toHaveBeenCalledWith(text('main_menu'));
    });

    it('warns about an invalid option in the main menu', async () => {
        const user = uniqueUser();
        await mainMenuFlow(makeMessage('menu', user));

        const invalid = makeMessage('99', user);
        await mainMenuFlow(invalid);
        expect(invalid.reply).toHaveBeenCalledWith(flowMessages('oi').invalidOption);
        expect(invalid.reply.mock.calls[0]?.[0]).toContain('digite *oi*');
    });
});
