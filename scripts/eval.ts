/**
 * Measures how well an `ai_reply` node answers from its knowledge base.
 *
 * Usage: npm run eval                  search only: free, no API key
 *        npm run eval -- --answers     also asks the model (needs ANTHROPIC_API_KEY, is billed)
 *
 * `--flow=` picks another flow; its questions are read from `evals.json` in the same folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createAiProvider } from '../src/ai/index.ts';
import { loadConfig } from '../src/config.ts';
import { loadFlow } from '../src/config/flowLoader.ts';
import { evaluateAnswers, evaluateRetrieval } from '../src/knowledge/evaluation.ts';
import type { EvalCase } from '../src/knowledge/evaluation.ts';
import { loadFlowKnowledge, PASSAGES_PER_QUESTION } from '../src/knowledge/index.ts';

dotenv.config({ quiet: true });

const flowFile =
    process.argv.find((argument) => argument.startsWith('--flow='))?.slice('--flow='.length) ??
    'examples/pousada-ia/flow.json';
const flow = loadFlow(flowFile);
const [entry] = loadFlowKnowledge(flow);
if (!entry) throw new Error(`No ai_reply node of ${flowFile} has a knowledge base.`);
const [nodeId, retriever] = entry;
const { cases, heldOut = [] } = JSON.parse(
    fs.readFileSync(path.join(path.dirname(flowFile), 'evals.json'), 'utf8'),
) as { cases: EvalCase[]; heldOut?: EvalCase[] };

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

console.log(`Node "${nodeId}" of ${flowFile}, ${PASSAGES_PER_QUESTION} passages per question`);
// Texts may be improved by looking at the misses in `cases`; `heldOut` shows whether that also
// helps questions nobody tuned for, so its misses must not be used to edit the texts.
for (const [name, group] of Object.entries({ cases, heldOut })) {
    const report = await evaluateRetrieval(group, retriever, PASSAGES_PER_QUESTION);
    if (report.results.length === 0) continue;
    console.log(`\nSearch, ${name}: ${report.results.length} questions\n`);
    for (const { question, expected, found, rank } of report.results) {
        if (rank === 1) continue;
        console.log(`${rank === undefined ? '✗ not found' : `~ position ${rank}`}  ${question}`);
        console.log(`    expected: ${expected}`);
        console.log(`    found:    ${found.join(' | ') || '(nothing)'}`);
    }
    console.log(`\nRight passage first:       ${percent(report.hitAt1)}`);
    console.log(`Right passage in the top ${PASSAGES_PER_QUESTION}: ${percent(report.hitAtLimit)}`);
    console.log(`Mean reciprocal rank:      ${report.meanReciprocalRank.toFixed(3)}`);
}

if (process.argv.includes('--answers')) {
    const ai = createAiProvider(loadConfig());
    const node = flow.nodes[nodeId];
    if (!ai) throw new Error('--answers needs ANTHROPIC_API_KEY.');
    if (node?.type !== 'ai_reply') throw new Error(`Node "${nodeId}" is not an ai_reply node.`);
    const answers = await evaluateAnswers([...cases, ...heldOut], {
        ai,
        retriever,
        limit: PASSAGES_PER_QUESTION,
        instructions: node.instructions,
        handoffKeywords: flow.handoff?.keywords ?? [],
    });
    console.log('\nAnswers\n');
    for (const { question, answer, passed, missing } of answers) {
        console.log(`${passed ? '✓' : '✗'} ${question}\n    ${answer.replaceAll('\n', '\n    ')}`);
        if (!passed) console.log(`    missing: ${missing.join(', ')}`);
    }
    const passed = answers.filter((answer) => answer.passed).length;
    console.log(`\nAnswers with the expected facts: ${passed}/${answers.length}`);
    if (passed < answers.length) process.exitCode = 1;
}
