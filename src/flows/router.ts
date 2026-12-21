import { resolveCommand } from '../commands/index.ts';
import type { IncomingMessage } from '../domain/types.ts';
import { logMessage } from '../middlewares/logger.ts';
import type { FlowDependencies } from './configurableFlow.ts';
import { configurableFlow } from './configurableFlow.ts';

export type MessageRouter = (message: IncomingMessage) => Promise<unknown>;

/**
 * Central router: logs the message, looks for a keyword command and, when
 * there is none, hands the message to the active flow.
 */
export function createRouter(dependencies: FlowDependencies): MessageRouter {
    return (message) => {
        logMessage(message);

        const command = resolveCommand(message.body.trim().toLowerCase());
        if (command) return command(message);

        return configurableFlow(message, dependencies);
    };
}
