import { resolveCommand } from '../commands/index.ts';
import type { IncomingMessage } from '../domain/types.ts';
import { logMessage } from '../middlewares/logger.ts';
import { mainMenuFlow } from './mainMenu.ts';

/**
 * Roteador central: registra a mensagem, procura um comando por palavra-chave
 * e, se não houver, delega para o fluxo ativo.
 */
export function handleMessage(message: IncomingMessage): Promise<unknown> {
    logMessage(message);

    const command = resolveCommand(message.body.trim().toLowerCase());
    if (command) return command(message);

    return mainMenuFlow(message);
}
