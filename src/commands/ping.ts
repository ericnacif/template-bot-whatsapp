import type { Command } from './index.ts';

/**
 * `ping` command: confirms the bot is answering.
 * Use it as a template for new keyword commands.
 */
export const pingCommand: Command = (message) =>
    message.reply('pong 🏓 Bot funcionando perfeitamente!');
