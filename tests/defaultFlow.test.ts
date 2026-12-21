import { describe, expect, it } from 'vitest';
import { loadFlow } from '../src/config/flowLoader.ts';
import { configurableFlow } from '../src/flows/configurableFlow.ts';
import type { IncomingMessage } from '../src/domain/types.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { MESSAGES } from '../src/utils/messages.ts';
import { makeMessage } from './helpers.ts';

// Os textos esperados vêm do próprio fluxo ativo, para o teste não duplicar o conteúdo.
const flow = loadFlow('config/flows/default.json');
const text = (nodeId: string) => flow.nodes[nodeId]?.message;
const dependencies = { flow, sessions: new InMemorySessionStore(), leads: new MemoryLeadStore() };
const mainMenuFlow = (message: IncomingMessage) => configurableFlow(message, dependencies);

let counter = 0;
function uniqueUser() {
    counter += 1;
    return `5511000000${counter}@c.us`;
}

describe('fluxo padrão (config/flows/default.json)', () => {
    it('responde com o menu principal ao receber uma palavra-chave de saudação', async () => {
        const message = makeMessage('oi', uniqueUser());
        await mainMenuFlow(message);
        expect(message.reply).toHaveBeenCalledWith(text('main_menu'));
    });

    it('orienta o usuário quando escreve algo sem contexto', async () => {
        const message = makeMessage('qualquer coisa', uniqueUser());
        await mainMenuFlow(message);
        expect(message.reply).toHaveBeenCalledWith(flow.messages?.noContext);
    });

    it('navega do menu principal para o submenu de informações', async () => {
        const user = uniqueUser();

        const start = makeMessage('menu', user);
        await mainMenuFlow(start);
        expect(start.reply).toHaveBeenCalledWith(text('main_menu'));

        const option = makeMessage('1', user);
        await mainMenuFlow(option);
        expect(option.reply).toHaveBeenCalledWith(text('submenu_info'));
    });

    it('retorna ao menu principal ao digitar 0 no submenu', async () => {
        const user = uniqueUser();
        await mainMenuFlow(makeMessage('menu', user));
        await mainMenuFlow(makeMessage('1', user));

        const back = makeMessage('0', user);
        await mainMenuFlow(back);
        expect(back.reply).toHaveBeenCalledWith(text('main_menu'));
    });

    it('avisa opção inválida dentro do menu principal', async () => {
        const user = uniqueUser();
        await mainMenuFlow(makeMessage('menu', user));

        const invalid = makeMessage('99', user);
        await mainMenuFlow(invalid);
        expect(invalid.reply).toHaveBeenCalledWith(MESSAGES.invalidOption);
    });
});
