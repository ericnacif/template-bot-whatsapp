const { mainMenuFlow } = require('../src/flows/mainMenu');
const { loadFlow } = require('../src/config/flowLoader');
const { MESSAGES } = require('../src/utils/messages');
const { makeMessage } = require('./helpers');

// Os textos esperados vêm do próprio fluxo ativo, para o teste não duplicar o conteúdo.
const flow = loadFlow('config/flows/default.json');
const text = (nodeId) => flow.nodes[nodeId].message;

let counter = 0;
function uniqueUser() {
    counter += 1;
    return `5511000000${counter}@c.us`;
}

describe('mainMenuFlow', () => {
    it('responde com o menu principal ao receber uma palavra-chave de saudação', async () => {
        const message = makeMessage('oi', uniqueUser());
        await mainMenuFlow(message);
        expect(message.reply).toHaveBeenCalledWith(text('main_menu'));
    });

    it('orienta o usuário quando escreve algo sem contexto', async () => {
        const message = makeMessage('qualquer coisa', uniqueUser());
        await mainMenuFlow(message);
        expect(message.reply).toHaveBeenCalledWith(flow.messages.noContext);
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
