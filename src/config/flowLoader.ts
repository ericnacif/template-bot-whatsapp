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
    if (typeof value !== 'string') throw new Error(`${owner}: "${key}" deve ser um texto.`);
    return value;
}

function optionalPositiveNumber(owner: string, key: string, value: unknown): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'number' || !(value > 0)) {
        throw new Error(`${owner}: "${key}" deve ser um número positivo.`);
    }
    return value;
}

function requireNext(nodeId: string, value: unknown, nodeIds: Set<string>): string {
    if (!isNonEmptyString(value) || !nodeIds.has(value)) {
        throw new Error(`O node "${nodeId}" aponta para "${String(value)}", que não existe.`);
    }
    return value;
}

function optionalNext(nodeId: string, value: unknown, nodeIds: Set<string>): string | undefined {
    return value === undefined ? undefined : requireNext(nodeId, value, nodeIds);
}

function parseNode(nodeId: string, raw: unknown, nodeIds: Set<string>): FlowNode {
    if (!isObject(raw) || !isNodeType(raw.type)) {
        throw new Error(`O node "${nodeId}" possui um type inválido.`);
    }
    const owner = `O node "${nodeId}"`;
    if (typeof raw.message !== 'string') {
        throw new Error(`${owner} precisa de uma message (texto).`);
    }
    const message = raw.message;

    switch (raw.type) {
        case 'menu': {
            if (!isObject(raw.options) || Object.keys(raw.options).length === 0) {
                throw new Error(`${owner} é um menu e precisa de options.`);
            }
            const options: Record<string, MenuOption> = {};
            for (const [key, option] of Object.entries(raw.options)) {
                const next = isObject(option) ? option.next : undefined;
                if (!isNonEmptyString(next) || !nodeIds.has(next)) {
                    throw new Error(`Uma opção de "${nodeId}" aponta para um node inexistente.`);
                }
                const label = isObject(option) ? option.label : undefined;
                if (
                    label !== undefined &&
                    (!isNonEmptyString(label) || label.length > MAX_LABEL_LENGTH)
                ) {
                    throw new Error(
                        `${owner}: the label of option "${key}" must be text of 1 to ${String(MAX_LABEL_LENGTH)} characters.`,
                    );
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
                throw new Error(`O node input "${nodeId}" precisa de um field (string).`);
            }
            if (raw.next === undefined) {
                throw new Error(`O node input "${nodeId}" precisa de um next.`);
            }
            if (raw.validator !== undefined && !isKnownValidator(raw.validator)) {
                const known = [...Object.keys(validators), 'date_after:<campo>'].join(', ');
                throw new Error(
                    `O node "${nodeId}" usa o validador desconhecido ${JSON.stringify(raw.validator)}. Use um destes: ${known}.`,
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
                throw new Error(`O node ai_reply "${nodeId}" precisa de instructions (texto).`);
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
 * Valida um fluxo vindo de JSON e devolve o fluxo tipado.
 * Qualquer erro de configuração aparece aqui, no carregamento, e não no meio de uma conversa.
 */
export function validateFlow(raw: unknown): Flow {
    if (!isObject(raw)) throw new Error('O fluxo deve ser um objeto JSON.');
    if (!isNonEmptyString(raw.id)) throw new Error('O fluxo precisa de um id.');
    if (!isNonEmptyString(raw.initialStep)) throw new Error('O fluxo precisa de um initialStep.');
    if (!isObject(raw.nodes)) throw new Error('O fluxo precisa de um objeto nodes.');

    const nodeIds = new Set(Object.keys(raw.nodes));
    if (!nodeIds.has(raw.initialStep)) {
        throw new Error(`O initialStep "${raw.initialStep}" não existe em nodes.`);
    }
    if (raw.triggerWords !== undefined && !isStringArray(raw.triggerWords)) {
        throw new Error('O fluxo: "triggerWords" deve ser uma lista de textos.');
    }

    let handoff: Flow['handoff'];
    if (raw.handoff !== undefined) {
        if (!isObject(raw.handoff)) throw new Error('O fluxo: "handoff" deve ser um objeto.');
        const { node, keywords, durationMinutes } = raw.handoff;
        if (node !== undefined && (!isNonEmptyString(node) || !nodeIds.has(node))) {
            throw new Error(`O handoff aponta para ${JSON.stringify(node)}, que não existe.`);
        }
        if (keywords !== undefined && !isStringArray(keywords)) {
            throw new Error('O handoff: "keywords" deve ser uma lista de textos.');
        }
        handoff = {
            node,
            keywords,
            durationMinutes: optionalPositiveNumber(
                'O handoff',
                'durationMinutes',
                durationMinutes,
            ),
        };
    }

    let messages: Flow['messages'];
    if (raw.messages !== undefined) {
        if (!isObject(raw.messages)) throw new Error('O fluxo: "messages" deve ser um objeto.');
        messages = {
            noContext: optionalString('O fluxo', 'messages.noContext', raw.messages.noContext),
            unsupported: optionalString(
                'O fluxo',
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
        name: optionalString('O fluxo', 'name', raw.name),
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
        throw new Error(
            `Não foi possível carregar o fluxo em ${resolvedPath}: ${errorMessage(error)}`,
            { cause: error },
        );
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch (error) {
        throw new Error(
            `O fluxo em ${resolvedPath} não contém JSON válido: ${errorMessage(error)}`,
            {
                cause: error,
            },
        );
    }
    return validateFlow(parsed);
}
