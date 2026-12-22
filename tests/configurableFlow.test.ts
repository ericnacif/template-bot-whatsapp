import { describe, expect, it, vi } from 'vitest';
import { configurableFlow, optionOrder } from '../src/flows/configurableFlow.ts';
import { loadFlow, validateFlow } from '../src/config/flowLoader.ts';
import type { IncomingMessage } from '../src/domain/types.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import type { FlowDependencies } from '../src/flows/configurableFlow.ts';
import { makeMessage } from './helpers.ts';

const flow = loadFlow('examples/pousada/flow.json');

function setup() {
    return {
        sessions: new InMemorySessionStore({ ttlMs: 60_000 }),
        leads: new MemoryLeadStore(),
        now: () => Date.UTC(2026, 8, 15, 12),
    };
}

async function send(body: string, user: string, dependencies: Omit<FlowDependencies, 'flow'>) {
    const message = makeMessage(body, user);
    await configurableFlow(message, { flow, ...dependencies });
    return message;
}

describe('configurableFlow — guesthouse example', () => {
    it('captures and saves a complete booking request', async () => {
        const dependencies = setup();
        const user = '5511999990001@c.us';

        expect((await send('oi', user, dependencies)).reply).toHaveBeenCalledWith(
            expect.stringContaining('Pousada Serra Verde'),
        );
        expect((await send('2', user, dependencies)).reply).toHaveBeenCalledWith(
            expect.stringContaining('nome'),
        );
        expect((await send('Eric Nacif', user, dependencies)).reply).toHaveBeenCalledWith(
            expect.stringContaining('Eric Nacif'),
        );
        await send('20/10/2026', user, dependencies);
        await send('23/10/2026', user, dependencies);
        const confirmation = await send('2', user, dependencies);

        expect(confirmation.reply).toHaveBeenCalledWith(
            expect.stringContaining('Solicitação registrada'),
        );
        expect(dependencies.leads.leads).toHaveLength(1);
        expect(dependencies.leads.leads[0]).toMatchObject({
            flowId: 'pousada-serra-verde',
            contactId: user,
            name: 'Eric Nacif',
            checkin: '20/10/2026',
            checkout: '23/10/2026',
            guests: '2',
        });
    });

    it('rejects an invalid date without moving the flow', async () => {
        const dependencies = setup();
        const user = '5511999990002@c.us';
        await send('menu', user, dependencies);
        await send('2', user, dependencies);
        await send('Ana', user, dependencies);

        const invalid = await send('31/02/2026', user, dependencies);
        expect(invalid.reply).toHaveBeenCalledWith(expect.stringContaining('DD/MM/AAAA'));

        const valid = await send('01/11/2026', user, dependencies);
        expect(valid.reply).toHaveBeenCalledWith(expect.stringContaining('saída'));
    });

    it('requires check-out after check-in', async () => {
        const dependencies = setup();
        const user = '5511999990006@c.us';
        await send('menu', user, dependencies);
        await send('2', user, dependencies);
        await send('Ana', user, dependencies);
        await send('20/10/2026', user, dependencies);

        const invalid = await send('19/10/2026', user, dependencies);
        expect(invalid.reply).toHaveBeenCalledWith(expect.stringContaining('posterior'));

        const valid = await send('21/10/2026', user, dependencies);
        expect(valid.reply).toHaveBeenCalledWith(expect.stringContaining('hóspedes'));
    });

    it('pauses replies during a human handoff and menu brings the bot back', async () => {
        const dependencies = setup();
        const user = '5511999990003@c.us';
        await send('menu', user, dependencies);

        const handoff = await send('4', user, dependencies);
        expect(handoff.reply).toHaveBeenCalledWith(expect.stringContaining('pausado'));

        const duringHandoff = await send('Olá, atendente?', user, dependencies);
        expect(duringHandoff.reply).not.toHaveBeenCalled();

        const resumed = await send('menu', user, dependencies);
        expect(resumed.reply).toHaveBeenCalledWith(expect.stringContaining('Pousada Serra Verde'));
    });

    it('accepts a handoff keyword at any step', async () => {
        const dependencies = setup();
        const user = '5511999990004@c.us';

        const handoff = await send('falar com atendente', user, dependencies);
        expect(handoff.reply).toHaveBeenCalledWith(expect.stringContaining('Atendimento humano'));
    });

    it('warns when a menu option does not exist', async () => {
        const dependencies = setup();
        const user = '5511999990005@c.us';
        await send('menu', user, dependencies);

        const invalid = await send('99', user, dependencies);
        expect(invalid.reply).toHaveBeenCalledWith(expect.stringContaining('Opção inválida'));
    });

    it('treats object property names as invalid options, not as menu entries', async () => {
        const dependencies = setup();
        const user = '5511999990006@c.us';
        await send('menu', user, dependencies);

        for (const name of ['constructor', 'toString', '__proto__']) {
            const invalid = await send(name, user, dependencies);
            expect(invalid.reply).toHaveBeenCalledWith(expect.stringContaining('Opção inválida'));
        }
    });
});

describe('configurableFlow — interactive menus and unsupported messages', () => {
    function withMenu(body: string, user: string) {
        const message = makeMessage(body, user);
        const replyMenu = vi.fn<NonNullable<IncomingMessage['replyMenu']>>();
        return { message: { ...message, replyMenu }, replyMenu };
    }

    it('sends a labelled menu as tappable choices when the channel supports them', async () => {
        const dependencies = setup();
        const { message, replyMenu } = withMenu('oi', '5511999990101@c.us');

        await configurableFlow(message, { flow, ...dependencies });

        expect(message.reply).not.toHaveBeenCalled();
        expect(replyMenu).toHaveBeenCalledWith(expect.stringContaining('Pousada Serra Verde'), [
            { id: '1', title: 'Acomodações' },
            { id: '2', title: 'Fazer uma reserva' },
            { id: '3', title: 'Localização e horários' },
            { id: '4', title: 'Falar com atendente' },
        ]);
    });

    it('keeps the text menu when an option has no label', async () => {
        const unlabelled = validateFlow({
            id: 'f',
            initialStep: 'menu',
            triggerWords: ['oi'],
            nodes: {
                menu: {
                    type: 'menu',
                    message: '1 - Sim',
                    options: { '1': { next: 'end', label: 'Sim' }, '2': { next: 'end' } },
                },
                end: { type: 'message', message: 'fim' },
            },
        });
        const { message, replyMenu } = withMenu('oi', '5511999990102@c.us');

        await configurableFlow(message, { flow: unlabelled, ...setup() });

        expect(replyMenu).not.toHaveBeenCalled();
        expect(message.reply).toHaveBeenCalledWith('1 - Sim');
    });

    it('answers media without moving the conversation', async () => {
        const dependencies = setup();
        const user = '5511999990103@c.us';
        await send('oi', user, dependencies);
        await send('2', user, dependencies);

        const photo = { ...makeMessage('', user), unsupportedType: 'image' };
        await configurableFlow(photo, { flow, ...dependencies });

        expect(photo.reply).toHaveBeenCalledWith(expect.stringContaining('texto'));
        expect((await dependencies.sessions.get(user)).step).toBe('booking_name');
    });

    it('stays silent about media while a person is handling the chat', async () => {
        const dependencies = setup();
        const user = '5511999990104@c.us';
        await send('atendente', user, dependencies);

        const audio = { ...makeMessage('', user), unsupportedType: 'audio' };
        await configurableFlow(audio, { flow, ...dependencies });

        expect(audio.reply).not.toHaveBeenCalled();
    });

    it('uses the flow text for unsupported messages when it has one', async () => {
        const custom = {
            ...flow,
            messages: { ...flow.messages, unsupported: 'Só texto, por favor.' },
        };
        const sticker = { ...makeMessage('', '5511999990105@c.us'), unsupportedType: 'sticker' };

        await configurableFlow(sticker, { flow: custom, ...setup() });

        expect(sticker.reply).toHaveBeenCalledWith('Só texto, por favor.');
    });
});

describe('configurableFlow — chaining, handoff expiry and lead reset', () => {
    const chained = validateFlow({
        id: 'chained',
        initialStep: 'intro',
        triggerWords: ['oi'],
        handoff: { node: 'human', keywords: ['atendente'], durationMinutes: 30 },
        nodes: {
            intro: { type: 'message', message: 'Bem-vindo!', next: 'ask' },
            ask: { type: 'input', message: 'Qual é o seu nome?', field: 'name', next: 'save' },
            save: { type: 'save_lead', message: 'Salvo, {{lead.name}}.', next: 'menu' },
            menu: {
                type: 'menu',
                message: 'Menu: 1 - atendente',
                options: { '1': { next: 'human' } },
            },
            human: { type: 'handoff', message: 'Chamando uma pessoa.' },
            shortHuman: { type: 'handoff', message: 'Já volto.', durationMinutes: 5 },
        },
    });

    function context(start = Date.UTC(2026, 8, 15, 12)) {
        let clock = start;
        const sessions = new InMemorySessionStore({ ttlMs: 24 * 60 * 60_000 });
        const leads = new MemoryLeadStore();
        const deps = { flow: chained, sessions, leads, now: () => clock };
        return {
            sessions,
            leads,
            advance: (minutes: number) => {
                clock += minutes * 60_000;
            },
            send: async (body: string, user = '5511900000100@c.us') => {
                const message = makeMessage(body, user);
                await configurableFlow(message, deps);
                return message.reply.mock.calls.map(([text]) => text);
            },
        };
    }

    it('enters the next node of message and save_lead nodes, so its prompt is sent', async () => {
        const { send, sessions } = context();

        expect(await send('oi')).toEqual(['Bem-vindo!', 'Qual é o seu nome?']);
        expect(await send('Ana Souza')).toEqual(['Salvo, Ana Souza.', 'Menu: 1 - atendente']);
        expect((await sessions.get('5511900000100@c.us')).step).toBe('menu');
    });

    it('refuses to loop through nodes that never wait for the contact', async () => {
        // The loader refuses loops of message nodes; one through an ai_reply only loops when
        // the AI is off, so the engine's own stop is what ends it.
        const loop = validateFlow({
            id: 'loop',
            initialStep: 'a',
            triggerWords: ['oi'],
            nodes: {
                a: { type: 'message', message: 'A', next: 'b' },
                b: { type: 'ai_reply', message: 'B', instructions: 'x', next: 'a' },
            },
        });
        const message = makeMessage('oi', '5511900000101@c.us');
        await expect(
            configurableFlow(message, {
                flow: loop,
                sessions: new InMemorySessionStore(),
                leads: new MemoryLeadStore(),
            }),
        ).rejects.toThrow(/without waiting for the contact/);
        expect(message.reply).toHaveBeenCalledTimes(10);
    });

    it('stays silent during the handoff and answers again once it expires', async () => {
        const { send, sessions, advance } = context();
        const user = '5511900000102@c.us';

        await send('atendente', user);
        const session = await sessions.get(user);
        expect(session.step).toBe('human_handoff');
        expect(session.handoffUntil).toBe(Date.UTC(2026, 8, 15, 12) + 30 * 60_000);

        advance(29);
        expect(await send('alguém aí?', user)).toEqual([]);

        advance(2);
        expect(await send('alguém aí?', user)).toEqual([expect.stringContaining('oi')]);
        expect((await sessions.get(user)).step).toBe('idle');
    });

    it('prefers the node duration, then the flow one, then 60 minutes', async () => {
        const start = Date.UTC(2026, 8, 15, 12);
        const { sessions } = context(start);
        const user = '5511900000103@c.us';
        const base = {
            sessions,
            leads: new MemoryLeadStore(),
            now: () => start,
        };

        const viaNode = validateFlow({ ...chained, initialStep: 'shortHuman' });
        await configurableFlow(makeMessage('oi', user), { ...base, flow: viaNode });
        expect((await sessions.get(user)).handoffUntil).toBe(start + 5 * 60_000);

        const noFlowDuration = validateFlow({
            ...chained,
            handoff: { node: 'human', keywords: ['atendente'] },
        });
        const other = '5511900000113@c.us';
        await configurableFlow(makeMessage('atendente', other), { ...base, flow: noFlowDuration });
        expect((await sessions.get(other)).handoffUntil).toBe(start + 60 * 60_000);
    });

    it('starts every new conversation with an empty lead', async () => {
        const { send, sessions, leads } = context();
        const user = '5511900000104@c.us';

        await send('oi', user);
        await send('Ana Souza', user);
        expect((await sessions.get(user)).lead).toEqual({});

        await send('oi', user);
        await send('Bruno Lima', user);
        const saved = await leads.list({ limit: 10 });
        expect(saved.map((lead) => lead.name).sort()).toEqual(['Ana Souza', 'Bruno Lima']);

        await send('oi', user);
        const midway = await sessions.get(user);
        midway.lead = { name: 'Rascunho' };
        await sessions.set(user, midway);
        await send('oi', user);
        expect((await sessions.get(user)).lead).toEqual({});
    });
});

describe('configurableFlow — default texts', () => {
    const dependencies = () => ({
        sessions: new InMemorySessionStore(),
        leads: new MemoryLeadStore(),
    });

    it('asks again in its own words when an input fails validation', async () => {
        const custom = validateFlow({
            id: 'f',
            initialStep: 'ask',
            triggerWords: ['começar'],
            nodes: {
                ask: {
                    type: 'input',
                    message: 'Quantas pessoas?',
                    field: 'guests',
                    next: 'done',
                    validator: 'positive_integer',
                },
                done: { type: 'message', message: 'Ok' },
            },
        });
        const deps = dependencies();
        const user = '5511900000777@c.us';
        await configurableFlow(makeMessage('começar', user), { flow: custom, ...deps });
        const invalid = makeMessage('muitas', user);
        await configurableFlow(invalid, { flow: custom, ...deps });

        expect(invalid.reply.mock.calls[0]?.[0]).toMatch(/Não consegui entender/);
        expect(invalid.reply.mock.calls[0]?.[0]).not.toMatch(/número da opção/);
    });

    it('quotes the flow trigger word, or none when the flow has no trigger', async () => {
        const withTrigger = validateFlow({
            id: 'f',
            initialStep: 'a',
            triggerWords: ['começar'],
            nodes: { a: { type: 'message', message: 'Oi' } },
        });
        const first = makeMessage('qualquer', '5511900000778@c.us');
        await configurableFlow(first, { flow: withTrigger, ...dependencies() });
        expect(first.reply).toHaveBeenCalledWith(expect.stringContaining('*começar*'));

        const withoutTrigger = validateFlow({
            id: 'f',
            initialStep: 'a',
            nodes: { a: { type: 'message', message: 'Oi' } },
        });
        const second = makeMessage('qualquer', '5511900000779@c.us');
        await configurableFlow(second, { flow: withoutTrigger, ...dependencies() });
        expect(second.reply.mock.calls[0]?.[0]).not.toMatch(/digite/);
    });
});

describe('configurableFlow — how answers are matched', () => {
    const answers = validateFlow({
        id: 'answers',
        initialStep: 'confirm',
        triggerWords: ['Olá'],
        handoff: { node: 'human', keywords: ['falar com atendente'], durationMinutes: 30 },
        nodes: {
            confirm: {
                type: 'menu',
                message: 'Confirma?',
                options: { sim: { next: 'yes' }, não: { next: 'no' }, '1': { next: 'name' } },
            },
            yes: { type: 'message', message: 'Confirmado.' },
            no: { type: 'message', message: 'Cancelado.' },
            name: { type: 'input', message: 'Nome?', field: 'name', next: 'save' },
            save: { type: 'save_lead', message: 'Salvo, {{lead.name}}.' },
            human: { type: 'handoff', message: 'Chamando alguém.' },
        },
    });

    function context() {
        let clock = Date.UTC(2026, 8, 15, 12);
        const sessions = new InMemorySessionStore({ ttlMs: 24 * 60 * 60_000 });
        const leads = new MemoryLeadStore();
        const deps = { flow: answers, sessions, leads, now: () => clock };
        return {
            sessions,
            leads,
            advance: (minutes: number) => {
                clock += minutes * 60_000;
            },
            send: async (body: string, user = '5511900000200@c.us') => {
                const message = makeMessage(body, user);
                await configurableFlow(message, deps);
                return message.reply.mock.calls.map(([text]) => text);
            },
        };
    }

    it.each([
        ['Sim', 'Confirmado.'],
        ['  SIM ', 'Confirmado.'],
        ['na\u0303o', 'Cancelado.'],
        ['NÃO', 'Cancelado.'],
    ])('accepts %j for a menu option, whatever the case or Unicode form', async (body, reply) => {
        const { send } = context();
        await send('olá');
        expect(await send(body)).toEqual([reply]);
    });

    it('matches trigger words and keywords with decomposed accents and extra spaces', async () => {
        const { send } = context();
        expect(await send('Ola\u0301')).toEqual(['Confirma?']);
        expect(await send('falar   com  atendente')).toEqual(['Chamando alguém.']);
    });

    it('trims what the contact types before matching and before saving it', async () => {
        const { send, leads } = context();
        await send('olá');
        expect(await send(' 1 ')).toEqual(['Nome?']);
        await send('  Ana Souza  ');
        expect((await leads.list({ limit: 1 }))[0]?.name).toBe('Ana Souza');
    });

    it('stays silent when the handoff keyword comes again and keeps the deadline', async () => {
        const { send, sessions, advance } = context();
        const user = '5511900000201@c.us';
        await send('falar com atendente', user);
        const deadline = (await sessions.get(user)).handoffUntil;

        advance(20);
        expect(await send('falar com atendente', user)).toEqual([]);
        expect((await sessions.get(user)).handoffUntil).toBe(deadline);
    });
});

describe('configurableFlow — a failed session write after saving the lead', () => {
    it('still confirms, and the next answer does not save the lead again', async () => {
        const flowWithLead = validateFlow({
            id: 'lead',
            initialStep: 'name',
            triggerWords: ['oi'],
            nodes: {
                name: { type: 'input', message: 'Nome?', field: 'name', next: 'save' },
                save: { type: 'save_lead', message: 'Salvo.' },
            },
        });
        const sessions = new InMemorySessionStore({ ttlMs: 60_000 });
        const leads = new MemoryLeadStore();
        const deps = { flow: flowWithLead, sessions, leads };
        const user = '5511900000300@c.us';
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        await configurableFlow(makeMessage('oi', user), deps);
        const realSet = sessions.set.bind(sessions);
        const set = vi
            .spyOn(sessions, 'set')
            .mockRejectedValueOnce(new Error('redis blip'))
            .mockImplementation(realSet);

        const answer = makeMessage('Ana', user);
        await configurableFlow(answer, deps);
        expect(set).toHaveBeenCalledOnce();
        expect(answer.reply).toHaveBeenCalledWith('Salvo.');

        await configurableFlow(makeMessage('Ana de novo', user), deps);
        expect(leads.leads).toHaveLength(1);
    });
});

describe('optionOrder', () => {
    it('keeps 0 (back) after the other numbers, as the menu text lists it', () => {
        const submenu = loadFlow('config/flows/default.json').nodes.submenu_info;
        expect(submenu?.type).toBe('menu');
        if (submenu?.type !== 'menu') return;
        expect(optionOrder(submenu.options).map(([id]) => id)).toEqual(['1', '2', '0']);
        expect(optionOrder({ sim: 1, não: 2 }).map(([id]) => id)).toEqual(['sim', 'não']);
        expect(optionOrder({ 0: 'only' }).map(([id]) => id)).toEqual(['0']);
    });
});
