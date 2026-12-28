/**
 * Schema of the declarative flow (config/flows/*.json).
 *
 * Each node is discriminated by its `type` field, so the compiler ensures the
 * engine handles every type and only reads the fields each one has.
 */

interface BaseNode {
    /** Text sent when entering the node. Accepts `{{ lead.field }}`. */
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
    /** Validator name; `non_empty` when omitted. */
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
 * Answers free-form questions with AI. On entry it sends `message` and waits for the question.
 * Without `next`, it keeps answering until the contact types a trigger word;
 * with `next`, it answers once and moves on.
 */
export interface AiReplyNode extends BaseNode {
    type: 'ai_reply';
    /** Context and limits given to the model (e.g. business details, tone, what not to answer). */
    instructions: string;
    /**
     * Markdown file or folder the answers come from. In the JSON it is relative to the flow
     * file; `loadFlow` resolves it. Each question goes to the model with the best passages.
     */
    knowledge?: string;
    next?: string;
    /** Sent when AI is off or fails; the flow moves to `next` or back to `idle`. */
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
