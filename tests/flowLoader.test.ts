import { afterAll, describe, expect, it } from 'vitest';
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

/** Temporary folders of this file, removed after all tests. */
const tempDirs: string[] = [];
afterAll(() => {
    for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-'));
    tempDirs.push(dir);
    return dir;
}

function writeTempFlow(flow: unknown) {
    const dir = tempDir();
    const file = path.join(dir, 'flow.json');
    fs.writeFileSync(file, JSON.stringify(flow));
    return file;
}

describe('validateFlow', () => {
    it('accepts a minimal valid flow', () => {
        const flow = {
            id: 'minimum',
            initialStep: 'start',
            nodes: { start: { type: 'message', message: 'Olá' } },
        };
        expect(validateFlow(flow)).toEqual(flow);
    });

    it('rejects a missing initialStep', () => {
        expect(() => validateFlow({ id: 'broken', initialStep: 'missing', nodes: {} })).toThrow(
            /initialStep/,
        );
    });

    it('rejects transitions to missing nodes', () => {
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
        ).toThrow(/does not exist/);
    });

    it('rejects a handoff to a missing node', () => {
        expect(() =>
            validateFlow({
                id: 'broken-handoff',
                initialStep: 'start',
                handoff: { node: 'missing' },
                nodes: { start: { type: 'message', message: 'Olá' } },
            }),
        ).toThrow(/handoff/);
    });

    it('accepts input nodes with a fixed or date_after validator', () => {
        expect(() =>
            validateFlow(inputFlow({ field: 'name', validator: 'non_empty' })),
        ).not.toThrow();
        expect(() =>
            validateFlow(inputFlow({ field: 'checkout', validator: 'date_after:checkin' })),
        ).not.toThrow();
    });

    it('rejects an input node with an unknown validator on load', () => {
        const file = writeTempFlow(inputFlow({ field: 'name', validator: 'cpf' }));
        expect(() => loadFlow(file)).toThrow(
            'Node "ask" uses the unknown validator "cpf". Use one of: non_empty, positive_integer, date_br, email, phone_br, future_date_br, max:<n>, date_after:<field>.',
        );
    });

    it('rejects date_after without the reference field', () => {
        expect(() =>
            validateFlow(inputFlow({ field: 'checkout', validator: 'date_after:' })),
        ).toThrow(/unknown validator "date_after:"/);
    });

    it('rejects an input node without field on load', () => {
        const file = writeTempFlow(inputFlow({ validator: 'non_empty' }));
        expect(() => loadFlow(file)).toThrow('Input node "ask" needs a field (string).');
    });

    it('rejects an input node without next', () => {
        expect(() => validateFlow(inputFlow({ field: 'name', next: undefined }))).toThrow(
            'Input node "ask" needs a next.',
        );
    });

    it('loads the flows bundled with the project', () => {
        expect(loadFlow('config/flows/default.json').id).toBe('default');
        expect(loadFlow('examples/pousada/flow.json').nodes).toBeDefined();
    });

    it('explains when the file is missing or not JSON', () => {
        expect(() => loadFlow('nao-existe.json')).toThrow(/Could not load the flow/);
        const file = path.join(tempDir(), 'broken.json');
        fs.writeFileSync(file, '{ quebrado');
        expect(() => loadFlow(file)).toThrow(/is not valid JSON/);
    });

    it.each([
        [{ start: { type: 'message' } }, /needs a message/],
        [{ start: { type: 'menu', message: 'Menu' } }, /needs options/],
        [{ start: { type: 'handoff', message: 'Aguarde', durationMinutes: 0 } }, /positive number/],
        [{ start: { type: 'message', message: 'Oi', next: 'missing' } }, /does not exist/],
        [{ start: { type: 'carousel', message: 'Oi' } }, /invalid type/],
        [{ start: { type: 'message', message: 'Oi', nxt: 'start' } }, /unknown key "nxt"/],
        [
            { start: { type: 'input', message: 'Nome?', field: 'id', next: 'start' } },
            /set by the bot/,
        ],
        [
            { start: { type: 'message', message: 'Oi' }, idle: { type: 'message', message: 'x' } },
            /reserved/,
        ],
    ])('rejects nodes with invalid fields (%#)', (nodes, error) => {
        expect(() => validateFlow({ id: 'broken', initialStep: 'start', nodes })).toThrow(error);
    });

    it('rejects flow fields of the wrong type', () => {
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
        expect(() =>
            validateFlow({
                id: 'broken',
                initialStep: 'start',
                handoff: { keywords: ['humano'] },
                nodes,
            }),
        ).toThrow(/need a "node"/);
        expect(() =>
            validateFlow({
                id: 'broken',
                initialStep: 'start',
                messages: { noContex: 'x' },
                nodes,
            }),
        ).toThrow(/unknown key "noContex"/);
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
        expect(() => validateFlow(flowWith(' padded'))).toThrow('without leading or trailing');
    });

    it('rejects repeated labels and a blank menu message, which Meta would refuse', () => {
        const menu = (message: string, labels: string[]) => ({
            id: 'f',
            initialStep: 'menu',
            nodes: {
                menu: {
                    type: 'menu',
                    message,
                    options: Object.fromEntries(
                        labels.map((label, index) => [String(index + 1), { next: 'menu', label }]),
                    ),
                },
            },
        });

        expect(() => validateFlow(menu('m', ['Preços', 'Preços']))).toThrow(
            'the label "Preços" is used by two options',
        );
        expect(() => validateFlow(menu('  ', ['A']))).toThrow('needs a non-empty message');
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
