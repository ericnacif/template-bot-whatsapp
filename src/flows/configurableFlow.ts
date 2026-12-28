import crypto from 'node:crypto';
import type { AiProvider } from '../ai/provider.ts';
import type { IncomingMessage, Lead, LeadStore, Session, SessionStore } from '../domain/types.ts';
import { PASSAGES_PER_QUESTION } from '../knowledge/index.ts';
import type { Retriever } from '../knowledge/types.ts';
import { logDebug, logWarn } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';
import { validateInput } from '../utils/inputValidators.ts';
import { flowMessages, MESSAGES } from '../utils/messages.ts';
import { renderTemplate } from '../utils/template.ts';
import { normalized } from './normalize.ts';
import type { AiReplyNode, Flow } from './types.ts';

export const DEFAULT_HANDOFF_MINUTES = 60;
/**
 * Most nodes one message may pass through (`message` → `next` → …). A flow that loops through
 * nodes that never wait for the contact would otherwise send messages until the stack overflows.
 */
const MAX_CHAINED_NODES = 10;

export interface FlowDependencies {
    flow: Flow;
    sessions: SessionStore;
    leads: LeadStore;
    now?: () => number;
    /** Called after a lead is saved (e.g. for metrics). */
    onLeadSaved?: (lead: Lead) => void;
    /** Provider for `ai_reply` nodes. Without it, those nodes tell the contact and the flow moves on. */
    ai?: AiProvider | undefined;
    /** Search over the knowledge base of each `ai_reply` node that has one, by node id. */
    knowledge?: ReadonlyMap<string, Retriever> | undefined;
}

interface FlowContext {
    flow: Flow;
    message: IncomingMessage;
    session: Session;
    sessions: SessionStore;
    leads: LeadStore;
    now: () => number;
    onLeadSaved?: ((lead: Lead) => void) | undefined;
    ai?: AiProvider | undefined;
    knowledge?: ReadonlyMap<string, Retriever> | undefined;
    /** Nodes entered so far while handling this message. */
    depth: number;
}

/**
 * Options in the order buttons show them. JavaScript lists number-like keys in ascending order,
 * whatever the order in the JSON, so a "0 - Voltar" written last would come first; by the usual
 * convention 0 (back or exit) goes last, after the other numbers.
 */
export function optionOrder<T>(options: Record<string, T>): [string, T][] {
    const entries = Object.entries(options);
    const zero = entries.filter(([id]) => id === '0');
    return zero.length > 0 && entries.length > 1
        ? [...entries.filter(([id]) => id !== '0'), ...zero]
        : entries;
}

/** The menu option the contact picked: its exact key, or the one equal once normalized. */
function pickOption<T>(options: Record<string, T>, body: string, input: string): T | undefined {
    if (Object.hasOwn(options, body)) return options[body];
    const key = Object.keys(options).find((candidate) => normalized(candidate) === input);
    return key === undefined ? undefined : options[key];
}

function assertNever(value: never): never {
    throw new Error(`Unhandled node type: ${JSON.stringify(value)}`);
}

/** The AI cannot answer: tell the contact and move to `next`, or end the step. */
async function skipAi(node: AiReplyNode, context: FlowContext): Promise<unknown> {
    const { message, session, sessions, flow } = context;
    await message.reply(
        renderTemplate(node.fallbackMessage ?? MESSAGES.aiUnavailable, {
            lead: session.lead ?? {},
            flow,
        }),
    );
    if (node.next) return enterNode(node.next, context);
    session.step = 'idle';
    await sessions.set(message.from, session);
    return undefined;
}

/** Answers the question with AI and moves to `next`, if any. */
async function answerWithAi(
    node: AiReplyNode,
    question: string,
    context: FlowContext,
): Promise<unknown> {
    const { ai, knowledge, message, session, sessions } = context;
    if (!ai) return skipAi(node, context);

    let answer: string;
    try {
        const passages = await knowledge
            ?.get(session.step)
            ?.search(question, PASSAGES_PER_QUESTION);
        if (passages) {
            // Sources only: the question is what the contact wrote and stays out of the logs.
            logDebug('knowledge_searched', { sources: passages.map(({ source }) => source) });
        }
        answer = await ai.reply({
            instructions: node.instructions,
            passages,
            question,
            // Only suggested when typing it really leads to a person.
            handoffKeywords: context.flow.handoff?.node ? context.flow.handoff.keywords : [],
        });
    } catch (error) {
        logWarn('ai_reply_failed', { provider: ai.name, error: errorMessage(error) });
        return skipAi(node, context);
    }

    await message.reply(answer);
    if (node.next) return enterNode(node.next, context);
    await sessions.set(message.from, session);
    return undefined;
}

/** Enters a node: sends its message and updates the session according to its type. */
export async function enterNode(nodeId: string, context: FlowContext): Promise<unknown> {
    const { flow, message, session, sessions, leads, now, onLeadSaved, ai } = context;
    const node = flow.nodes[nodeId];
    if (!node) throw new Error(`Node "${nodeId}" does not exist in flow "${flow.id}".`);
    context.depth += 1;
    if (context.depth > MAX_CHAINED_NODES) {
        throw new Error(
            `Flow "${flow.id}" passed through ${String(MAX_CHAINED_NODES)} nodes without waiting for the contact; check for a loop at "${nodeId}".`,
        );
    }
    const templateContext = { lead: session.lead ?? {}, flow };

    switch (node.type) {
        case 'handoff': {
            const minutes =
                node.durationMinutes ?? flow.handoff?.durationMinutes ?? DEFAULT_HANDOFF_MINUTES;
            session.step = 'human_handoff';
            session.handoffUntil = now() + minutes * 60 * 1000;
            await sessions.set(message.from, session);
            return message.reply(renderTemplate(node.message, templateContext));
        }
        case 'save_lead': {
            const savedLead: Lead = {
                ...session.lead,
                id: crypto.randomUUID(),
                flowId: flow.id,
                contactId: message.from,
                createdAt: new Date(now()).toISOString(),
            };
            await leads.save(savedLead);
            onLeadSaved?.(savedLead);
            session.step = 'idle';
            session.lead = {};
            // The lead is saved: a failed session write must not tell the contact it failed,
            // since they would answer again and the lead would be saved twice.
            await sessions.set(message.from, session).catch(async (error: unknown) => {
                logWarn('session_update_failed_after_lead', { error: errorMessage(error) });
                await sessions.reset(message.from).catch(() => undefined);
            });
            await message.reply(renderTemplate(node.message, { ...templateContext, savedLead }));
            return node.next ? enterNode(node.next, context) : undefined;
        }
        case 'message':
            session.step = 'idle';
            await sessions.set(message.from, session);
            await message.reply(renderTemplate(node.message, templateContext));
            return node.next ? enterNode(node.next, context) : undefined;
        case 'ai_reply':
            if (!ai) return skipAi(node, context);
            session.step = nodeId;
            break;
        case 'menu': {
            session.step = nodeId;
            await sessions.set(message.from, session);
            const text = renderTemplate(node.message, templateContext);
            const choices = optionOrder(node.options).map(([id, option]) =>
                option.label === undefined ? undefined : { id, title: option.label },
            );
            if (message.replyMenu && choices.every((choice) => choice !== undefined)) {
                return message.replyMenu(text, choices);
            }
            return message.reply(text);
        }
        case 'input':
            session.step = nodeId;
            break;
        default:
            return assertNever(node);
    }

    await sessions.set(message.from, session);
    return message.reply(renderTemplate(node.message, templateContext));
}

/**
 * Declarative engine: interprets the incoming message according to the session's
 * current node and the loaded JSON flow.
 */
export async function configurableFlow(
    message: IncomingMessage,
    { flow, sessions, leads, now = () => Date.now(), onLeadSaved, ai, knowledge }: FlowDependencies,
): Promise<unknown> {
    // NUL and unpaired surrogates mean nothing to a person, and jsonb refuses them.
    const body = message.body.replaceAll('\u0000', '').toWellFormed().trim();
    const input = normalized(body);
    const session = await sessions.get(message.from);
    const context: FlowContext = {
        flow,
        message,
        session,
        sessions,
        leads,
        now,
        onLeadSaved,
        ai,
        knowledge,
        depth: 0,
    };
    const defaults = flowMessages(flow.triggerWords?.[0]);
    const noContext = flow.messages?.noContext ?? defaults.noContext;

    if ((flow.triggerWords ?? []).map(normalized).includes(input)) {
        session.lead = {};
        delete session.handoffUntil;
        return enterNode(flow.initialStep, context);
    }

    // A person is on it: stay silent, also when the contact types the handoff keyword again,
    // which would otherwise repeat the handoff message and push the deadline back.
    const handoffActive =
        session.step === 'human_handoff' &&
        session.handoffUntil !== undefined &&
        session.handoffUntil > now();
    if (handoffActive) return undefined;

    const handoffNode = flow.handoff?.node;
    if (handoffNode && (flow.handoff?.keywords ?? []).map(normalized).includes(input)) {
        return enterNode(handoffNode, context);
    }

    if (session.step === 'human_handoff') {
        session.step = 'idle';
        delete session.handoffUntil;
        await sessions.set(message.from, session);
    }

    // Images, audio and the like: say so and keep the conversation where it was.
    if (message.unsupportedType !== undefined) {
        return message.reply(flow.messages?.unsupported ?? defaults.unsupported);
    }

    const node = flow.nodes[session.step];

    if (node?.type === 'menu') {
        const option = pickOption(node.options, body, input);
        if (!option) return message.reply(node.invalidMessage ?? defaults.invalidOption);
        return enterNode(option.next, context);
    }

    if (node?.type === 'input') {
        if (!validateInput(body, node.validator, { lead: session.lead ?? {}, now: now() })) {
            return message.reply(node.invalidMessage ?? MESSAGES.invalidInput);
        }
        session.lead = { ...session.lead, [node.field]: body };
        return enterNode(node.next, context);
    }

    if (node?.type === 'ai_reply') return answerWithAi(node, body, context);

    return message.reply(noContext);
}
