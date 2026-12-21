import fs from 'node:fs';
import path from 'node:path';
import type { Flow, FlowNode, MenuOption, NodeType } from '../flows/types.ts';
import { NODE_TYPES } from '../flows/types.ts';
import { errorMessage } from '../utils/errors.ts';
import { isKnownValidator, validators } from '../utils/inputValidators.ts';

type JsonObject = Record<string, unknown>;

/** Longest list row title the Cloud API accepts; buttons take up to 20. */
const MAX_LABEL_LENGTH = 24;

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

function optionalString(owner: string, key: string, value: unknown): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'string') throw new Error(`${owner}: "${key}" must be text.`);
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
    if (typeof raw.message !== 'string') {
        throw new Error(`${owner} needs a message (text).`);
    }
    const message = raw.message;

    switch (raw.type) {
        case 'menu': {
            if (!isObject(raw.options) || Object.keys(raw.options).length === 0) {
                throw new Error(`${owner} is a menu and needs options.`);
            }
            if (message.trim() === '') {
                throw new Error(`${owner} is a menu and needs a non-empty message.`);
            }
            const options: Record<string, MenuOption> = {};
            const labels = new Set<string>();
            for (const [key, option] of Object.entries(raw.options)) {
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
            if (raw.next === undefined) {
                throw new Error(`Input node "${nodeId}" needs a next.`);
            }
            if (raw.validator !== undefined && !isKnownValidator(raw.validator)) {
                const known = [...Object.keys(validators), 'date_after:<field>'].join(', ');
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

/**
 * Validates a flow parsed from JSON and returns the typed flow.
 * Any configuration error shows up here, on load, and never in the middle of a conversation.
 */
export function validateFlow(raw: unknown): Flow {
    if (!isObject(raw)) throw new Error('The flow must be a JSON object.');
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
        const { node, keywords, durationMinutes } = raw.handoff;
        if (node !== undefined && (!isNonEmptyString(node) || !nodeIds.has(node))) {
            throw new Error(`The handoff points to ${JSON.stringify(node)}, which does not exist.`);
        }
        if (keywords !== undefined && !isStringArray(keywords)) {
            throw new Error('The handoff: "keywords" must be a list of strings.');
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
    return validateFlow(parsed);
}
