import { config } from '../config.ts';
import { loadFlow } from '../config/flowLoader.ts';
import type { IncomingMessage } from '../domain/types.ts';
import { configurableFlow } from './configurableFlow.ts';

const activeFlow = loadFlow(config.bot.flowFile);

/** Executa o fluxo JSON ativo (`BOT_FLOW_FILE`) com o motor declarativo. */
export function mainMenuFlow(message: IncomingMessage): Promise<unknown> {
    return configurableFlow(message, { flow: activeFlow });
}
