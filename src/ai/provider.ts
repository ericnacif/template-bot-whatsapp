/**
 * Porta de IA: o que o passo `ai_reply` do fluxo precisa de um modelo de linguagem.
 *
 * O motor do fluxo não conhece o fornecedor; trocar de modelo é escrever outro adaptador.
 */
export interface AiReplyRequest {
    /** Instruções do node: quem o bot é, o que pode responder e em que tom. */
    instructions: string;
    /** Texto enviado pelo contato. */
    question: string;
}

export interface AiProvider {
    /** Nome curto do fornecedor, usado em logs. */
    readonly name: string;
    /** Devolve o texto da resposta. Lança `AiUnavailableError` quando não há resposta utilizável. */
    reply(request: AiReplyRequest): Promise<string>;
}

/** A IA não respondeu (erro de rede, limite, recusa ou resposta vazia). O fluxo segue sem ela. */
export class AiUnavailableError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'AiUnavailableError';
    }
}
