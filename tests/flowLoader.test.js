const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadFlow, validateFlow } = require('../src/config/flowLoader');

function inputFlow(inputNode) {
    return {
        id: 'input-flow',
        initialStep: 'ask',
        nodes: {
            ask: { type: 'input', message: 'Qual é o seu nome?', next: 'done', ...inputNode },
            done: { type: 'message', message: 'Obrigado!' },
        },
    };
}

function writeTempFlow(flow) {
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
        expect(validateFlow(flow)).toBe(flow);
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
});
