import { describe, expect, it, vi } from 'vitest';
import { configurableFlow } from '../src/flows/configurableFlow.ts';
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
