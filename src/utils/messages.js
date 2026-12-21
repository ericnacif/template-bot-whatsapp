/**
 * Textos de sistema, usados quando o fluxo JSON não define uma mensagem própria
 * ou quando a resposta não depende do fluxo (rate limit e erro inesperado).
 *
 * Os textos da conversa ficam no fluxo ativo (config/flows/*.json).
 */
const MESSAGES = {
    invalidOption: `⚠️ Opção inválida.

Por favor, digite apenas o *número* da opção desejada.
Para ver o menu novamente, digite *menu*.`,

    noContext: `👋 Olá! Para começar, digite *oi* ou *menu*.`,

    rateLimited: `⏳ Você está enviando mensagens muito rápido. Aguarde alguns segundos, por favor.`,

    error: `😕 Tive um problema ao processar sua mensagem. Tente novamente em instantes.`,
};

module.exports = { MESSAGES };
