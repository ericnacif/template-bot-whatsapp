/**
 * System texts (in Portuguese, like the conversations), used when the JSON flow does not
 * define its own message or when the reply does not depend on the flow (rate limit, errors).
 *
 * The conversation texts live in the active flow (config/flows/*.json).
 */
export const MESSAGES = {
    rateLimited: `⏳ Você está enviando mensagens muito rápido. Aguarde alguns segundos, por favor.`,

    aiUnavailable: `🤖 O assistente automático está indisponível agora. Vou seguir com o atendimento por aqui.`,

    error: `😕 Tive um problema ao processar sua mensagem. Tente novamente em instantes.`,

    invalidInput: `⚠️ Não consegui entender essa resposta. Pode conferir e enviar de novo?`,
} as const;

/**
 * Default texts that tell the contact how to (re)start: they quote the flow's first trigger
 * word, so they never ask for a word the flow does not react to.
 */
export function flowMessages(triggerWord: string | undefined) {
    const restart = triggerWord ? ` Para ver o menu, digite *${triggerWord}*.` : '';
    return {
        invalidOption: `⚠️ Opção inválida.\n\nPor favor, digite apenas o *número* da opção desejada.${restart}`,
        noContext: triggerWord
            ? `👋 Olá! Para começar, digite *${triggerWord}*.`
            : `👋 Olá! No momento não há nenhum atendimento automático disponível por aqui.`,
        unsupported: `📎 Por enquanto eu só entendo mensagens de texto. Pode escrever o que precisa?${restart}`,
    };
}
