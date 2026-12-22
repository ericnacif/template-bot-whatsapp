import type { IncomingMessage } from '../domain/types.ts';
import { pingCommand } from './ping.ts';

export type Command = (message: IncomingMessage) => Promise<unknown>;

/**
 * Keyword command registry.
 *
 * To add a command, create its handler in `src/commands/<name>.ts`
 * and register the keyword here. The router does not change.
 */
export const commands: Readonly<Record<string, Command>> = {
    ping: pingCommand,
};

/** Resolves the handler for normalized text, or `null` when there is no command. */
export function resolveCommand(body: string): Command | null {
    return Object.hasOwn(commands, body) ? (commands[body] ?? null) : null;
}
