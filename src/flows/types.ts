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

export type FlowNode = MenuNode | InputNode | MessageNode | HandoffNode | SaveLeadNode;

export type NodeType = FlowNode['type'];

export const NODE_TYPES = [
    'menu',
    'input',
    'message',
    'handoff',
    'save_lead',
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
    messages?: { noContext?: string };
    handoff?: FlowHandoff;
    nodes: Record<string, FlowNode>;
}
