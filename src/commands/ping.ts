import type { Command } from './index.ts';

/**
 * Comando `ping`: confirma que o bot está respondendo.
 * Use como modelo para novos comandos por palavra-chave.
 */
export const pingCommand: Command = (message) =>
    message.reply('pong 🏓 Bot funcionando perfeitamente!');
