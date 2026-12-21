/**
 * Textos de sistema, usados quando o fluxo JSON não define uma mensagem própria
 * ou quando a resposta não depende do fluxo (rate limit e erro inesperado).
 *
 * Os textos da conversa ficam no fluxo ativo (config/flows/*.json).
 */
export const MESSAGES = {
    invalidOption: `⚠️ Opção inválida.

Por favor, digite apenas o *número* da opção desejada.
Para ver o menu novamente, digite *menu*.`,

    noContext: `👋 Olá! Para começar, digite *oi* ou *menu*.`,

    unsupported: `📎 Por enquanto eu só entendo mensagens de texto. Pode escrever o que precisa? Para ver o menu, digite *menu*.`,

    rateLimited: `⏳ Você está enviando mensagens muito rápido. Aguarde alguns segundos, por favor.`,

    aiUnavailable: `🤖 O assistente automático está indisponível agora. Vou seguir com o atendimento por aqui.`,

    error: `😕 Tive um problema ao processar sua mensagem. Tente novamente em instantes.`,
} as const;
