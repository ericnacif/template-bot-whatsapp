import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiProvider, AiReplyRequest } from '../src/ai/provider.ts';
import { loadFlow, validateFlow } from '../src/config/flowLoader.ts';
import { createRouter } from '../src/flows/router.ts';
import { Bm25Retriever } from '../src/knowledge/bm25Retriever.ts';
import type { EvalCase } from '../src/knowledge/evaluation.ts';
import { evaluateAnswers, evaluateRetrieval } from '../src/knowledge/evaluation.ts';
import { loadFlowKnowledge, loadPassages, PASSAGES_PER_QUESTION } from '../src/knowledge/index.ts';
import { splitMarkdown } from '../src/knowledge/markdown.ts';
import { tokenize } from '../src/knowledge/tokenize.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';
import { makeMessage } from './helpers.ts';

const EXAMPLE = 'examples/pousada-ia/flow.json';

describe('splitMarkdown', () => {
    it('makes one passage per section, with the parent headings as source', () => {
        const markdown =
            'Abertura.\n\n# Quartos\n\n## Casal\n\nTem varanda.\n\n## Família\r\n\r\nCabe 4.\n\n# Regras\n\nSem fumo.\n';

        expect(splitMarkdown('a.md', markdown)).toEqual([
            { source: 'a.md', text: 'Abertura.' },
            { source: 'a.md > Quartos > Casal', text: 'Tem varanda.' },
            { source: 'a.md > Quartos > Família', text: 'Cabe 4.' },
            { source: 'a.md > Regras', text: 'Sem fumo.' },
        ]);
    });

    it('does not take a comment inside a code block for a heading', () => {
        expect(splitMarkdown('a.md', '# T\n\n```\n# not a heading\n```')).toEqual([
            { source: 'a.md > T', text: '```\n# not a heading\n```' },
        ]);
    });

    it('splits long sections between paragraphs, and long paragraphs between words', () => {
        const texts = (body: string) => splitMarkdown('a.md', body, 12).map(({ text }) => text);

        expect(texts('aaaa bbbb\n\ncccc dddd')).toEqual(['aaaa bbbb', 'cccc dddd']);
        expect(texts('aaaa bbbb cccc dddd')).toEqual(['aaaa bbbb', 'cccc dddd']);
        expect(texts('x'.repeat(30))).toEqual(['x'.repeat(12), 'x'.repeat(12), 'x'.repeat(6)]);
    });
});

describe('tokenize', () => {
    it('ignores case, accents, hyphens and common words', () => {
        expect(tokenize('Vocês têm WI-FI na recepção?')).toEqual(['wifi', 'recepcao']);
    });

    it('folds plurals', () => {
        expect(tokenize('quartos opções animais jardins flores')).toEqual(
            tokenize('quarto opção animal jardim flor'),
        );
    });
});

describe('Bm25Retriever', () => {
    const retriever = new Bm25Retriever([
        { source: 'pets', text: 'Aceitamos cachorro pequeno na pousada.' },
        { source: 'piscina', text: 'A piscina da pousada abre cedo.' },
        { source: 'mesa', text: 'A mesa da pousada fica na sala.' },
    ]);
    const sources = async (question: string, limit = 3) =>
        (await retriever.search(question, limit)).map(({ source }) => source);

    it('puts the passage with the rarest shared words first', async () => {
        expect((await sources('a pousada tem piscina?'))[0]).toBe('piscina');
    });

    it('respects the limit and finds nothing when no word matches', async () => {
        expect(await sources('pousada', 2)).toHaveLength(2);
        expect(await sources('helicóptero')).toEqual([]);
        expect(await sources('???')).toEqual([]);
        expect(await new Bm25Retriever([]).search('piscina', 3)).toEqual([]);
    });
});

describe('loadPassages', () => {
    let folder: string;
    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-'));
    });
    afterEach(() => {
        fs.rmSync(folder, { recursive: true });
    });

    it('reads every .md of a folder and its subfolders, or a single file', () => {
        fs.mkdirSync(path.join(folder, 'sub'));
        fs.writeFileSync(path.join(folder, 'b.md'), 'B');
        fs.writeFileSync(path.join(folder, 'sub', 'a.md'), 'A');
        fs.writeFileSync(path.join(folder, 'notes.txt'), 'ignored');

        expect(loadPassages(folder)).toEqual([
            { source: 'b.md', text: 'B' },
            { source: 'sub/a.md', text: 'A' },
        ]);
        expect(loadPassages(path.join(folder, 'b.md'))).toEqual([{ source: 'b.md', text: 'B' }]);
    });

    it('refuses a missing or empty knowledge base', () => {
        expect(() => loadPassages(path.join(folder, 'nope'))).toThrow('Could not load');
        expect(() => loadPassages(folder)).toThrow('no Markdown text found');
    });
});

describe('ai_reply with a knowledge base', () => {
    const user = '5511900000302@c.us';

    async function ask(flow: ReturnType<typeof loadFlow>, question: string) {
        const requests: AiReplyRequest[] = [];
        const ai: AiProvider = {
            name: 'fake',
            reply: async (request) => {
                requests.push(request);
                return 'ok';
            },
        };
        const router = createRouter({
            flow,
            ai,
            sessions: new InMemorySessionStore({ ttlMs: 60_000 }),
            leads: new MemoryLeadStore(),
        });
        for (const body of ['oi', '1', question]) await router(makeMessage(body, user));
        return requests;
    }

    it('sends the passages found for the question, up to the limit', async () => {
        const [request] = await ask(loadFlow(EXAMPLE), 'A piscina é aquecida?');

        expect(request?.passages?.[0]?.text).toContain('piscina aquecida');
        expect(request?.passages?.length).toBeLessThanOrEqual(PASSAGES_PER_QUESTION);
    });

    it('says so when nothing matches, and sends no passages without a knowledge base', async () => {
        const flow = loadFlow(EXAMPLE);
        expect((await ask(flow, 'helicóptero'))[0]?.passages).toEqual([]);

        const faq = flow.nodes.faq;
        if (faq?.type === 'ai_reply') delete faq.knowledge;
        expect((await ask(flow, 'A piscina é aquecida?'))[0]?.passages).toBeUndefined();
    });

    it('fails on startup, not in a conversation, when the folder is missing', () => {
        const flow = validateFlow({
            id: 'f',
            initialStep: 'faq',
            nodes: {
                faq: { type: 'ai_reply', message: 'm', instructions: 'i', knowledge: '/nope' },
            },
        });
        const start = () =>
            createRouter({
                flow,
                sessions: new InMemorySessionStore({ ttlMs: 1000 }),
                leads: new MemoryLeadStore(),
            });
        expect(start).toThrow('Could not load the knowledge base "/nope"');
    });

    it('refuses a blank knowledge path', () => {
        const node = { type: 'ai_reply', message: 'm', instructions: 'i', knowledge: ' ' };
        expect(() => validateFlow({ id: 'f', initialStep: 'a', nodes: { a: node } })).toThrow(
            '"knowledge" must be non-empty text',
        );
    });
});

describe('evaluation', () => {
    const retriever = new Bm25Retriever([
        { source: 'piscina', text: 'Piscina das 9h às 20h.' },
        { source: 'sauna', text: 'Sauna ao lado da piscina.' },
    ]);

    it('measures the position of the right passage and skips questions without one', async () => {
        const report = await evaluateRetrieval(
            [
                { question: 'piscina', source: 'piscina', expect: [] },
                { question: 'piscina', source: 'sauna', expect: [] },
                { question: 'helicóptero', source: 'sauna', expect: [] },
                { question: 'quanto custa?', expect: ['atendente'] },
            ],
            retriever,
            3,
        );

        expect(report.results.map(({ rank }) => rank)).toEqual([1, 2, undefined]);
        expect(report.hitAt1).toBeCloseTo(1 / 3);
        expect(report.hitAtLimit).toBeCloseTo(2 / 3);
        expect(report.meanReciprocalRank).toBeCloseTo(0.5);
    });

    it('looks for the expected facts in the answers, without case or accents', async () => {
        const reply = vi
            .fn<AiProvider['reply']>()
            .mockResolvedValueOnce('Abre às 9H, no TÉRREO.')
            .mockResolvedValueOnce('Não sei.')
            .mockRejectedValueOnce(new Error('timeout'));
        const question = 'piscina?';
        const results = await evaluateAnswers(
            [
                { question, expect: ['9h', 'terreo'] },
                { question, expect: ['9h'] },
                { question, expect: ['9h'] },
            ],
            {
                ai: { name: 'fake', reply },
                retriever,
                limit: 3,
                instructions: 'i',
                handoffKeywords: [],
            },
        );

        expect(results.map(({ passed }) => passed)).toEqual([true, false, false]);
        expect(results[1]?.missing).toEqual(['9h']);
        expect(results[2]?.answer).toBe('timeout');
    });

    // The floor sits just below what `npm run eval` measures, so a worse search or a text that
    // lost its key words fails the build.
    it.each([
        ['cases', 0.95],
        ['heldOut', 0.75],
    ] as const)(
        'finds the right passage for the guesthouse questions: %s',
        async (group, floor) => {
            const evals = JSON.parse(
                fs.readFileSync('examples/pousada-ia/evals.json', 'utf8'),
            ) as Record<typeof group, EvalCase[]>;
            const faq = loadFlowKnowledge(loadFlow(EXAMPLE)).get('faq');
            const known = new Set(
                loadPassages('examples/pousada-ia/knowledge').map(({ source }) => source),
            );
            for (const { source } of evals[group]) {
                if (source !== undefined) expect(known).toContain(source);
            }
            if (!faq) throw new Error('the faq node has no knowledge base');

            const report = await evaluateRetrieval(evals[group], faq, PASSAGES_PER_QUESTION);
            expect(report.hitAtLimit).toBeGreaterThanOrEqual(floor);
        },
    );
});
