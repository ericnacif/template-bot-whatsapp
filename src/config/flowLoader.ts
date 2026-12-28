import fs from 'node:fs';
import path from 'node:path';
import type { Flow, FlowNode, MenuOption, NodeType } from '../flows/types.ts';
import { NODE_TYPES } from '../flows/types.ts';
import { errorMessage } from '../utils/errors.ts';
import { normalized } from '../flows/normalize.ts';
import { isKnownValidator, validators } from '../utils/inputValidators.ts';

type JsonObject = Record<string, unknown>;

/** Longest list row title the Cloud API accepts; buttons take up to 20. */
const MAX_LABEL_LENGTH = 24;

/**
 * Steps the engine itself stores in sessions. `idle` can never be a node; `human_handoff` only
 * as a handoff node, since that is the step a handoff sets anyway.
 */
function isReservedNodeId(nodeId: string, type: NodeType): boolean {
    return nodeId === 'idle' || (nodeId === 'human_handoff' && type !== 'handoff');
}
/**
 * Lead fields are read back as `{{lead.<field>}}`, and placeholders only match letters, digits
 * and `_`: a field such as `endereço` or `check-in` would be sent to the contact literally.
 */
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Validators that only accept a date, so `date_after:<field>` can compare with that field. */
const DATE_VALIDATOR = /^(date_br|future_date_br|date_after:.+)$/;

/** Set by the bot on every lead; an input with one of these fields would overwrite them. */
const RESERVED_LEAD_FIELDS = new Set(['id', 'flowId', 'contactId', 'createdAt']);

const NODE_KEYS: Record<NodeType, readonly string[]> = {
    menu: ['type', 'message', 'options', 'invalidMessage'],
    input: ['type', 'message', 'field', 'next', 'validator', 'invalidMessage'],
    message: ['type', 'message', 'next'],
    save_lead: ['type', 'message', 'next'],
    ai_reply: ['type', 'message', 'instructions', 'knowledge', 'next', 'fallbackMessage'],
    handoff: ['type', 'message', 'durationMinutes'],
};

/** A misspelled key (`nxt`, `invalidMesage`) would be ignored silently; refuse it instead. */
function rejectUnknownKeys(owner: string, value: JsonObject, allowed: readonly string[]): void {
    const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
    if (unknown.length > 0) {
        throw new Error(
            `${owner}: unknown ${unknown.length === 1 ? 'key' : 'keys'} ${unknown.map((key) => `"${key}"`).join(', ')}. Allowed: ${allowed.join(', ')}.`,
        );
    }
}

function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value !== '';
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isNodeType(value: unknown): value is NodeType {
    return typeof value === 'string' && (NODE_TYPES as readonly string[]).includes(value);
}

/**
 * Every text the bot may send: Meta refuses an empty message, so a blank one would only reach
 * the contact as the generic error.
 */
function optionalString(owner: string, key: string, value: unknown): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`${owner}: "${key}" must be non-empty text.`);
    }
    return value;
}

function optionalPositiveNumber(owner: string, key: string, value: unknown): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'number' || !(value > 0)) {
        throw new Error(`${owner}: "${key}" must be a positive number.`);
    }
    return value;
}

function requireNext(nodeId: string, value: unknown, nodeIds: Set<string>): string {
    if (!isNonEmptyString(value) || !nodeIds.has(value)) {
        throw new Error(`Node "${nodeId}" points to "${String(value)}", which does not exist.`);
    }
    return value;
}

function optionalNext(nodeId: string, value: unknown, nodeIds: Set<string>): string | undefined {
    return value === undefined ? undefined : requireNext(nodeId, value, nodeIds);
}

function parseNode(nodeId: string, raw: unknown, nodeIds: Set<string>): FlowNode {
    if (!isObject(raw) || !isNodeType(raw.type)) {
        throw new Error(`Node "${nodeId}" has an invalid type.`);
    }
    const owner = `Node "${nodeId}"`;
    if (isReservedNodeId(nodeId, raw.type)) {
        throw new Error(`${owner}: "${nodeId}" is reserved by the engine; choose another id.`);
    }
    rejectUnknownKeys(owner, raw, NODE_KEYS[raw.type]);
    if (typeof raw.message !== 'string' || raw.message.trim() === '') {
        throw new Error(`${owner} needs a message (non-empty text).`);
    }
    const message = raw.message;

    switch (raw.type) {
        case 'menu': {
            if (!isObject(raw.options) || Object.keys(raw.options).length === 0) {
                throw new Error(`${owner} is a menu and needs options.`);
            }
            const options: Record<string, MenuOption> = {};
            const labels = new Set<string>();
            const answers = new Map<string, string>();
            for (const [key, option] of Object.entries(raw.options)) {
                // Options are matched ignoring case and spacing, so "Sim" and "sim" are one.
                const answer = normalized(key);
                const clash = answers.get(answer);
                if (answer === '' || clash !== undefined) {
                    throw new Error(
                        answer === ''
                            ? `${owner}: an option needs a non-blank key.`
                            : `${owner}: options "${clash ?? ''}" and "${key}" are the same answer once case and spaces are ignored.`,
                    );
                }
                answers.set(answer, key);
                if (isObject(option)) {
                    rejectUnknownKeys(`${owner}, option "${key}"`, option, ['next', 'label']);
                }
                const next = isObject(option) ? option.next : undefined;
                if (!isNonEmptyString(next) || !nodeIds.has(next)) {
                    throw new Error(
                        `An option of "${nodeId}" points to a node that does not exist.`,
                    );
                }
                const label = isObject(option) ? option.label : undefined;
                if (
                    label !== undefined &&
                    (!isNonEmptyString(label) ||
                        label.trim() !== label ||
                        label.length > MAX_LABEL_LENGTH)
                ) {
                    throw new Error(
                        `${owner}: the label of option "${key}" must be text of 1 to ${String(MAX_LABEL_LENGTH)} characters, without leading or trailing spaces.`,
                    );
                }
                if (label !== undefined) {
                    if (labels.has(label)) {
                        throw new Error(`${owner}: the label "${label}" is used by two options.`);
                    }
                    labels.add(label);
                }
                options[key] = label === undefined ? { next } : { next, label };
            }
            return {
                type: 'menu',
                message,
                options,
                invalidMessage: optionalString(owner, 'invalidMessage', raw.invalidMessage),
            };
        }
        case 'input': {
            if (!isNonEmptyString(raw.field)) {
                throw new Error(`Input node "${nodeId}" needs a field (string).`);
            }
            if (!FIELD_NAME.test(raw.field)) {
                throw new Error(
                    `Input node "${nodeId}": the field "${raw.field}" may only use letters without accents, digits and _ (for example "endereco" or "check_in"), so {{lead.${raw.field}}} works in messages.`,
                );
            }
            if (RESERVED_LEAD_FIELDS.has(raw.field)) {
                throw new Error(
                    `Input node "${nodeId}": the field "${raw.field}" is set by the bot on every lead; choose another name.`,
                );
            }
            if (raw.next === undefined) {
                throw new Error(`Input node "${nodeId}" needs a next.`);
            }
            if (raw.validator !== undefined && !isKnownValidator(raw.validator)) {
                const known = [
                    ...Object.keys(validators),
                    'future_date_br',
                    'max:<n>',
                    'date_after:<field>',
                ].join(', ');
                throw new Error(
                    `Node "${nodeId}" uses the unknown validator ${JSON.stringify(raw.validator)}. Use one of: ${known}.`,
                );
            }
            return {
                type: 'input',
                message,
                field: raw.field,
                next: requireNext(nodeId, raw.next, nodeIds),
                validator: raw.validator,
                invalidMessage: optionalString(owner, 'invalidMessage', raw.invalidMessage),
            };
        }
        case 'message':
        case 'save_lead':
            return { type: raw.type, message, next: optionalNext(nodeId, raw.next, nodeIds) };
        case 'ai_reply':
            if (!isNonEmptyString(raw.instructions)) {
                throw new Error(`ai_reply node "${nodeId}" needs instructions (text).`);
            }
            return {
                type: 'ai_reply',
                message,
                instructions: raw.instructions,
                knowledge: optionalString(owner, 'knowledge', raw.knowledge),
                next: optionalNext(nodeId, raw.next, nodeIds),
                fallbackMessage: optionalString(owner, 'fallbackMessage', raw.fallbackMessage),
            };
        case 'handoff':
            return {
                type: 'handoff',
                message,
                durationMinutes: optionalPositiveNumber(
                    owner,
                    'durationMinutes',
                    raw.durationMinutes,
                ),
            };
    }
}

/** `date_after:<field>` must name a field that an input node fills with a date. */
function checkDateReferences(nodes: Record<string, FlowNode>): void {
    const dateFields = new Set<string>();
    for (const node of Object.values(nodes)) {
        if (
            node.type === 'input' &&
            node.validator !== undefined &&
            DATE_VALIDATOR.test(node.validator)
        ) {
            dateFields.add(node.field);
        }
    }
    for (const [nodeId, node] of Object.entries(nodes)) {
        if (node.type !== 'input' || !node.validator?.startsWith('date_after:')) continue;
        const field = node.validator.slice('date_after:'.length);
        if (!dateFields.has(field) || field === node.field) {
            throw new Error(
                `Node "${nodeId}": "${node.validator}" needs another input node whose field "${field}" holds a date (date_br, future_date_br or date_after).`,
            );
        }
    }
}

/**
 * `message` and `save_lead` nodes move on without waiting for the contact. A loop made only of
 * them would send messages until the engine's safety stop; refuse it here instead.
 */
function checkLoops(nodes: Record<string, FlowNode>): void {
    const nextOf = (nodeId: string): string | undefined => {
        const node = nodes[nodeId];
        return node?.type === 'message' || node?.type === 'save_lead' ? node.next : undefined;
    };
    const cleared = new Set<string>();
    for (const start of Object.keys(nodes)) {
        const path: string[] = [];
        for (
            let current: string | undefined = start;
            current !== undefined;
            current = nextOf(current)
        ) {
            if (cleared.has(current)) break;
            const repeat = path.indexOf(current);
            if (repeat !== -1) {
                throw new Error(
                    `The nodes ${[...path.slice(repeat), current].map((id) => `"${id}"`).join(' → ')} form a loop that never waits for the contact.`,
                );
            }
            path.push(current);
        }
        for (const nodeId of path) cleared.add(nodeId);
    }
}

/**
 * Validates a flow parsed from JSON and returns the typed flow.
 * Any configuration error shows up here, on load, and never in the middle of a conversation.
 */
export function validateFlow(raw: unknown): Flow {
    if (!isObject(raw)) throw new Error('The flow must be a JSON object.');
    rejectUnknownKeys('The flow', raw, [
        '$schema',
        'id',
        'name',
        'initialStep',
        'triggerWords',
        'messages',
        'handoff',
        'nodes',
    ]);
    if (!isNonEmptyString(raw.id)) throw new Error('The flow needs an id.');
    if (!isNonEmptyString(raw.initialStep)) throw new Error('The flow needs an initialStep.');
    if (!isObject(raw.nodes)) throw new Error('The flow needs a nodes object.');

    const nodeIds = new Set(Object.keys(raw.nodes));
    if (!nodeIds.has(raw.initialStep)) {
        throw new Error(`initialStep "${raw.initialStep}" does not exist in nodes.`);
    }
    if (raw.triggerWords !== undefined && !isStringArray(raw.triggerWords)) {
        throw new Error('The flow: "triggerWords" must be a list of strings.');
    }

    let handoff: Flow['handoff'];
    if (raw.handoff !== undefined) {
        if (!isObject(raw.handoff)) throw new Error('The flow: "handoff" must be an object.');
        rejectUnknownKeys('The handoff', raw.handoff, ['node', 'keywords', 'durationMinutes']);
        const { node, keywords, durationMinutes } = raw.handoff;
        if (node !== undefined && (!isNonEmptyString(node) || !nodeIds.has(node))) {
            throw new Error(`The handoff points to ${JSON.stringify(node)}, which does not exist.`);
        }
        if (keywords !== undefined && !isStringArray(keywords)) {
            throw new Error('The handoff: "keywords" must be a list of strings.');
        }
        if (keywords !== undefined && keywords.length > 0 && node === undefined) {
            throw new Error('The handoff: "keywords" need a "node" to send the contact to.');
        }
        handoff = {
            node,
            keywords,
            durationMinutes: optionalPositiveNumber(
                'The handoff',
                'durationMinutes',
                durationMinutes,
            ),
        };
    }

    let messages: Flow['messages'];
    if (raw.messages !== undefined) {
        if (!isObject(raw.messages)) throw new Error('The flow: "messages" must be an object.');
        rejectUnknownKeys('The flow messages', raw.messages, ['noContext', 'unsupported']);
        messages = {
            noContext: optionalString('The flow', 'messages.noContext', raw.messages.noContext),
            unsupported: optionalString(
                'The flow',
                'messages.unsupported',
                raw.messages.unsupported,
            ),
        };
    }

    const nodes: Record<string, FlowNode> = {};
    for (const [nodeId, node] of Object.entries(raw.nodes)) {
        nodes[nodeId] = parseNode(nodeId, node, nodeIds);
    }
    if (handoff?.node !== undefined && nodes[handoff.node]?.type !== 'handoff') {
        throw new Error(
            `The handoff points to "${handoff.node}", which is not a handoff node; the keywords must lead to a person.`,
        );
    }
    checkDateReferences(nodes);
    checkLoops(nodes);

    return {
        id: raw.id,
        name: optionalString('The flow', 'name', raw.name),
        initialStep: raw.initialStep,
        triggerWords: raw.triggerWords,
        messages,
        handoff,
        nodes,
    };
}

export function loadFlow(filePath: string): Flow {
    const resolvedPath = path.resolve(process.cwd(), filePath);
    let content: string;

    try {
        content = fs.readFileSync(resolvedPath, 'utf8');
    } catch (error) {
        throw new Error(`Could not load the flow at ${resolvedPath}: ${errorMessage(error)}`, {
            cause: error,
        });
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch (error) {
        throw new Error(`The flow at ${resolvedPath} is not valid JSON: ${errorMessage(error)}`, {
            cause: error,
        });
    }
    const flow = validateFlow(parsed);
    for (const node of Object.values(flow.nodes)) {
        if (node.type === 'ai_reply' && node.knowledge !== undefined) {
            node.knowledge = path.resolve(path.dirname(resolvedPath), node.knowledge);
        }
    }
    return flow;
}
