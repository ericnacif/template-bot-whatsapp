import type { IncomingMessage } from '../domain/types.ts';
import { pingCommand } from './ping.ts';

export type Command = (message: IncomingMessage) => Promise<unknown>;

/**
 * Registro de comandos por palavra-chave.
 *
 * Para adicionar um comando, crie o handler em `src/commands/<nome>.ts`
 * e registre a palavra-chave aqui. O router não precisa mudar.
 */
export const commands: Readonly<Record<string, Command>> = {
    ping: pingCommand,
};

/** Resolve o handler para um texto já normalizado, ou `null` se não houver comando. */
export function resolveCommand(body: string): Command | null {
    return Object.hasOwn(commands, body) ? (commands[body] ?? null) : null;
}
