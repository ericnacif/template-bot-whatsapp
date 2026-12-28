import fs from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { validateFlow } from '../src/config/flowLoader.ts';
import { NODE_TYPES } from '../src/flows/types.ts';
import { validators } from '../src/utils/inputValidators.ts';

const schema = JSON.parse(fs.readFileSync('schemas/flow.schema.json', 'utf8')) as {
    $defs: {
        node: {
            properties: { type: { enum: string[] } };
            allOf: { then: { properties: { validator?: { anyOf: [{ enum: string[] }] } } } }[];
        };
    };
};
const validate = new Ajv2020({ allErrors: true }).compile(schema);
const FLOWS = [
    'config/flows/default.json',
    'examples/pousada/flow.json',
    'examples/pousada-ia/flow.json',
];

describe('flow JSON Schema', () => {
    it.each(FLOWS)('accepts %s, which the loader also accepts', (file) => {
        const flow: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));

        expect(validate(flow), JSON.stringify(validate.errors)).toBe(true);
        expect(() => validateFlow(flow)).not.toThrow();
    });

    it('rejects what the loader rejects', () => {
        const base = { id: 'f', initialStep: 'a' };
        const invalid = [
            { ...base, nodes: { a: { type: 'menu', message: 'm' } } },
            { ...base, nodes: { a: { type: 'input', message: 'm', next: 'a' } } },
            {
                ...base,
                nodes: {
                    a: { type: 'input', message: 'm', field: 'x', next: 'a', validator: 'cpf' },
                },
            },
            { ...base, nodes: { a: { type: 'ai_reply', message: 'm' } } },
            {
                ...base,
                nodes: {
                    a: { type: 'ai_reply', message: 'm', instructions: 'i', knowledge: ' ' },
                },
            },
            { ...base, nodes: { a: { type: 'handoff', message: 'm', durationMinutes: 0 } } },
            { ...base, nodes: { a: { type: 'unknown', message: 'm' } } },
            { ...base, nodes: { a: { type: 'message' } } },
            {
                ...base,
                nodes: {
                    a: {
                        type: 'menu',
                        message: 'm',
                        options: { '1': { next: 'a', label: 'x'.repeat(25) } },
                    },
                },
            },
            { ...base, nodes: { a: { type: 'message', message: 'm', nxt: 'a' } } },
            { ...base, nodes: { a: { type: 'message', message: 'm' } }, trigger: ['oi'] },
            { ...base, initialStep: 'idle', nodes: { idle: { type: 'message', message: 'm' } } },
            {
                ...base,
                initialStep: 'human_handoff',
                nodes: { human_handoff: { type: 'message', message: 'm' } },
            },
            {
                ...base,
                nodes: { a: { type: 'input', message: 'm', field: 'createdAt', next: 'a' } },
            },
            {
                ...base,
                handoff: { keywords: ['humano'] },
                nodes: { a: { type: 'message', message: 'm' } },
            },
            {
                ...base,
                nodes: {
                    a: { type: 'menu', message: 'm', options: { '1': { next: 'a', title: 'A' } } },
                },
            },
            { ...base, nodes: { a: { type: 'message', message: '  ' } } },
            {
                ...base,
                nodes: {
                    a: { type: 'menu', message: ' ', options: { '1': { next: 'a', label: 'A' } } },
                },
            },
            {
                ...base,
                nodes: {
                    a: { type: 'menu', message: 'm', options: { '1': { next: 'a', label: ' A' } } },
                },
            },
            {
                ...base,
                nodes: { a: { type: 'input', message: 'm', field: 'endereço', next: 'a' } },
            },
            {
                ...base,
                nodes: {
                    a: { type: 'input', message: 'm', field: 'x', next: 'a', invalidMessage: '' },
                },
            },
            {
                ...base,
                messages: { noContext: '' },
                nodes: { a: { type: 'message', message: 'm' } },
            },
        ];

        for (const flow of invalid) {
            expect(validate(flow), JSON.stringify(flow)).toBe(false);
            expect(() => validateFlow(flow)).toThrow();
        }
    });

    it('accepts what the loader accepts at the edges', () => {
        const valid = [
            {
                id: 'f',
                initialStep: 'a',
                handoff: { keywords: [] },
                nodes: { a: { type: 'message', message: 'm' } },
            },
            {
                id: 'f',
                initialStep: 'a',
                nodes: {
                    a: { type: 'input', message: 'm', field: 'check_in', next: 'b' },
                    b: { type: 'message', message: 'Até {{ lead.check_in }}' },
                },
            },
        ];
        for (const flow of valid) {
            expect(validate(flow), JSON.stringify(validate.errors)).toBe(true);
            expect(() => validateFlow(flow)).not.toThrow();
        }
    });

    it('lists the same node types and validators as the code', () => {
        const node = schema.$defs.node;
        const validatorEnum = node.allOf.find((rule) => rule.then.properties.validator)?.then
            .properties.validator?.anyOf[0].enum;

        expect(node.properties.type.enum).toEqual([...NODE_TYPES]);
        expect(validatorEnum).toEqual([...Object.keys(validators), 'future_date_br']);
    });
});
