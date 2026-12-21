import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadFlow, validateFlow } from '../src/config/flowLoader.ts';

function inputFlow(inputNode: Record<string, unknown>) {
    return {
        id: 'input-flow',
        initialStep: 'ask',
        nodes: {
            ask: { type: 'input', message: 'Qual é o seu nome?', next: 'done', ...inputNode },
            done: { type: 'message', message: 'Obrigado!' },
        },
    };
}

function writeTempFlow(flow: unknown) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-'));
    const file = path.join(dir, 'flow.json');
    fs.writeFileSync(file, JSON.stringify(flow));
    return file;
}

describe('validateFlow', () => {
    it('aceita um fluxo mínimo válido', () => {
        const flow = {
            id: 'minimum',
            initialStep: 'start',
            nodes: { start: { type: 'message', message: 'Olá' } },
        };
        expect(validateFlow(flow)).toEqual(flow);
    });

    it('rejeita initialStep inexistente', () => {
        expect(() => validateFlow({ id: 'broken', initialStep: 'missing', nodes: {} })).toThrow(
            /initialStep/,
        );
    });

    it('rejeita transições para nodes inexistentes', () => {
        expect(() =>
            validateFlow({
                id: 'broken',
                initialStep: 'start',
                nodes: {
                    start: {
                        type: 'menu',
                        message: 'Menu',
                        options: { 1: { next: 'missing' } },
                    },
                },
            }),
        ).toThrow(/inexistente/);
    });

    it('rejeita handoff para node inexistente', () => {
        expect(() =>
            validateFlow({
                id: 'broken-handoff',
                initialStep: 'start',
                handoff: { node: 'missing' },
                nodes: { start: { type: 'message', message: 'Olá' } },
            }),
        ).toThrow(/handoff/);
    });

    it('aceita node input com validador fixo ou date_after', () => {
        expect(() =>
            validateFlow(inputFlow({ field: 'name', validator: 'non_empty' })),
        ).not.toThrow();
        expect(() =>
            validateFlow(inputFlow({ field: 'checkout', validator: 'date_after:checkin' })),
        ).not.toThrow();
    });

    it('rejeita no carregamento um node input com validador desconhecido', () => {
        const file = writeTempFlow(inputFlow({ field: 'name', validator: 'cpf' }));
        expect(() => loadFlow(file)).toThrow(
            'O node "ask" usa o validador desconhecido "cpf". Use um destes: non_empty, positive_integer, date_br, date_after:<campo>.',
        );
    });

    it('rejeita date_after sem o campo de referência', () => {
        expect(() =>
            validateFlow(inputFlow({ field: 'checkout', validator: 'date_after:' })),
        ).toThrow(/validador desconhecido "date_after:"/);
    });

    it('rejeita no carregamento um node input sem field', () => {
        const file = writeTempFlow(inputFlow({ validator: 'non_empty' }));
        expect(() => loadFlow(file)).toThrow('O node input "ask" precisa de um field (string).');
    });

    it('rejeita node input sem next', () => {
        expect(() => validateFlow(inputFlow({ field: 'name', next: undefined }))).toThrow(
            'O node input "ask" precisa de um next.',
        );
    });

    it('carrega os fluxos que acompanham o projeto', () => {
        expect(loadFlow('config/flows/default.json').id).toBe('default');
        expect(loadFlow('examples/pousada/flow.json').nodes).toBeDefined();
    });

    it('explica quando o arquivo não existe ou não é JSON', () => {
        expect(() => loadFlow('nao-existe.json')).toThrow(/Não foi possível carregar o fluxo/);
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-'));
        const file = path.join(dir, 'broken.json');
        fs.writeFileSync(file, '{ quebrado');
        expect(() => loadFlow(file)).toThrow(/não contém JSON válido/);
    });

    it.each([
        [{ start: { type: 'message' } }, /precisa de uma message/],
        [{ start: { type: 'menu', message: 'Menu' } }, /precisa de options/],
        [{ start: { type: 'handoff', message: 'Aguarde', durationMinutes: 0 } }, /número positivo/],
        [{ start: { type: 'message', message: 'Oi', next: 'missing' } }, /não existe/],
        [{ start: { type: 'carousel', message: 'Oi' } }, /type inválido/],
    ])('rejeita nodes com campos inválidos (%#)', (nodes, error) => {
        expect(() => validateFlow({ id: 'broken', initialStep: 'start', nodes })).toThrow(error);
    });

    it('rejeita campos do fluxo com tipo errado', () => {
        const nodes = { start: { type: 'message', message: 'Oi' } };
        expect(() =>
            validateFlow({ id: 'broken', initialStep: 'start', triggerWords: 'oi', nodes }),
        ).toThrow(/triggerWords/);
        expect(() =>
            validateFlow({
                id: 'broken',
                initialStep: 'start',
                handoff: { keywords: [1] },
                nodes,
            }),
        ).toThrow(/keywords/);
    });

    it('accepts menu labels of up to 24 characters and rejects longer or empty ones', () => {
        const flowWith = (label: unknown) => ({
            id: 'f',
            initialStep: 'menu',
            nodes: {
                menu: { type: 'menu', message: 'm', options: { '1': { next: 'menu', label } } },
            },
        });

        const menu = validateFlow(flowWith('x'.repeat(24))).nodes.menu;
        expect(menu?.type === 'menu' && menu.options['1']?.label).toBe('x'.repeat(24));
        expect(() => validateFlow(flowWith('x'.repeat(25)))).toThrow('label of option "1"');
        expect(() => validateFlow(flowWith(''))).toThrow('label of option "1"');
        expect(() => validateFlow(flowWith(3))).toThrow('label of option "1"');
    });

    it('reads messages.unsupported', () => {
        const flow = validateFlow({
            id: 'f',
            initialStep: 'a',
            messages: { unsupported: 'Só texto.' },
            nodes: { a: { type: 'message', message: 'm' } },
        });
        expect(flow.messages?.unsupported).toBe('Só texto.');
    });
});
