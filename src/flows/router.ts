import { resolveCommand } from '../commands/index.ts';
import type { IncomingMessage } from '../domain/types.ts';
import { loadFlowKnowledge } from '../knowledge/index.ts';
import { logMessage } from '../middlewares/logger.ts';
import type { FlowDependencies } from './configurableFlow.ts';
import { configurableFlow } from './configurableFlow.ts';

export type MessageRouter = (message: IncomingMessage) => Promise<unknown>;

/**
 * Central router: logs the message, looks for a keyword command and, when
 * there is none, hands the message to the active flow. While a person is
 * attending the contact, commands are left to the flow, which stays quiet.
 */
export function createRouter(dependencies: FlowDependencies): MessageRouter {
    const now = dependencies.now ?? (() => Date.now());
    const knowledge = dependencies.knowledge ?? loadFlowKnowledge(dependencies.flow);
    return async (message) => {
        logMessage(message);

        const command = resolveCommand(message.body.trim().toLowerCase());
        if (command && !(await inHandoff(message.from))) return command(message);

        return configurableFlow(message, { ...dependencies, knowledge });
    };

    async function inHandoff(contactId: string): Promise<boolean> {
        const session = await dependencies.sessions.get(contactId);
        return session.step === 'human_handoff' && (session.handoffUntil ?? 0) > now();
    }
}
