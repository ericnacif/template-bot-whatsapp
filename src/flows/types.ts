/**
 * Esquema do fluxo declarativo (config/flows/*.json).
 *
 * Cada node é discriminado pelo campo `type`, então o compilador garante que
 * o motor trate todos os tipos e só acesse os campos que cada um possui.
 */

interface BaseNode {
    /** Texto enviado ao entrar no node. Aceita `{{ lead.campo }}`. */
    message: string;
}

export interface MenuOption {
    next: string;
    /**
     * Short title (up to 24 characters) for a tappable button or list row. When every option
     * of a menu has one, channels that support it (Cloud API) show the menu as buttons.
     */
    label?: string;
}

export interface MenuNode extends BaseNode {
    type: 'menu';
    options: Record<string, MenuOption>;
    invalidMessage?: string;
}

export interface InputNode extends BaseNode {
    type: 'input';
    field: string;
    next: string;
    /** Nome do validador; `non_empty` quando omitido. */
    validator?: string;
    invalidMessage?: string;
}

export interface MessageNode extends BaseNode {
    type: 'message';
    next?: string;
}

export interface HandoffNode extends BaseNode {
    type: 'handoff';
    durationMinutes?: number;
}

export interface SaveLeadNode extends BaseNode {
    type: 'save_lead';
    next?: string;
}

/**
 * Responde perguntas livres com IA. Ao entrar, envia `message` e espera a pergunta.
 * Sem `next`, continua respondendo até o contato digitar uma palavra de gatilho;
 * com `next`, responde uma vez e segue para ele.
 */
export interface AiReplyNode extends BaseNode {
    type: 'ai_reply';
    /** Contexto e limites passados ao modelo (ex.: dados da empresa, tom, o que não responder). */
    instructions: string;
    next?: string;
    /** Enviada quando a IA está desligada ou falha; o fluxo segue para `next` ou volta a `idle`. */
    fallbackMessage?: string;
}

export type FlowNode =
    MenuNode | InputNode | MessageNode | HandoffNode | SaveLeadNode | AiReplyNode;

export type NodeType = FlowNode['type'];

export const NODE_TYPES = [
    'menu',
    'input',
    'message',
    'handoff',
    'save_lead',
    'ai_reply',
] as const satisfies readonly NodeType[];

export interface FlowHandoff {
    node?: string;
    keywords?: string[];
    durationMinutes?: number;
}

export interface Flow {
    id: string;
    name?: string;
    initialStep: string;
    triggerWords?: string[];
    messages?: {
        noContext?: string;
        /** Reply to images, audio and other messages the bot cannot read. */
        unsupported?: string;
    };
    handoff?: FlowHandoff;
    nodes: Record<string, FlowNode>;
}
