import crypto from 'node:crypto';
import type { IncomingMessage, Lead, LeadStore, Session, SessionStore } from '../domain/types.ts';
import { validateInput } from '../utils/inputValidators.ts';
import { MESSAGES } from '../utils/messages.ts';
import { renderTemplate } from '../utils/template.ts';
import type { Flow } from './types.ts';

const DEFAULT_HANDOFF_MINUTES = 60;

export interface FlowDependencies {
    flow: Flow;
    sessions: SessionStore;
    leads: LeadStore;
    now?: () => number;
    /** Chamado depois que um lead é salvo (ex.: para métricas). */
    onLeadSaved?: (lead: Lead) => void;
}

interface FlowContext {
    flow: Flow;
    message: IncomingMessage;
    session: Session;
    sessions: SessionStore;
    leads: LeadStore;
    now: () => number;
    onLeadSaved?: ((lead: Lead) => void) | undefined;
}

function normalized(value: string): string {
    return value.trim().toLowerCase();
}

function assertNever(value: never): never {
    throw new Error(`Tipo de node não tratado: ${JSON.stringify(value)}`);
}

/** Entra no node: envia a mensagem dele e atualiza a sessão conforme o tipo. */
export async function enterNode(nodeId: string, context: FlowContext): Promise<unknown> {
    const { flow, message, session, sessions, leads, now, onLeadSaved } = context;
    const node = flow.nodes[nodeId];
    if (!node) throw new Error(`O node "${nodeId}" não existe no fluxo "${flow.id}".`);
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
            session.step = node.next ?? 'idle';
            session.lead = {};
            await sessions.set(message.from, session);
            return message.reply(renderTemplate(node.message, { ...templateContext, savedLead }));
        }
        case 'message':
            session.step = node.next ?? 'idle';
            break;
        case 'menu':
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
 * Motor declarativo: interpreta a mensagem recebida de acordo com o node atual
 * da sessão e o fluxo JSON carregado.
 */
export async function configurableFlow(
    message: IncomingMessage,
    { flow, sessions, leads, now = () => Date.now(), onLeadSaved }: FlowDependencies,
): Promise<unknown> {
    const body = message.body.trim();
    const input = normalized(body);
    const session = await sessions.get(message.from);
    const context: FlowContext = { flow, message, session, sessions, leads, now, onLeadSaved };
    const noContext = flow.messages?.noContext ?? MESSAGES.noContext;

    if ((flow.triggerWords ?? []).map(normalized).includes(input)) {
        session.lead = {};
        delete session.handoffUntil;
        return enterNode(flow.initialStep, context);
    }

    const handoffNode = flow.handoff?.node;
    if (handoffNode && (flow.handoff?.keywords ?? []).map(normalized).includes(input)) {
        return enterNode(handoffNode, context);
    }

    if (session.step === 'human_handoff') {
        if (session.handoffUntil && session.handoffUntil > now()) return undefined;
        session.step = 'idle';
        delete session.handoffUntil;
        await sessions.set(message.from, session);
    }

    const node = flow.nodes[session.step];

    if (node?.type === 'menu') {
        const option = node.options[body];
        if (!option) return message.reply(node.invalidMessage ?? MESSAGES.invalidOption);
        return enterNode(option.next, context);
    }

    if (node?.type === 'input') {
        if (!validateInput(body, node.validator, { lead: session.lead ?? {} })) {
            return message.reply(node.invalidMessage ?? MESSAGES.invalidOption);
        }
        session.lead = { ...session.lead, [node.field]: body };
        return enterNode(node.next, context);
    }

    return message.reply(noContext);
}
