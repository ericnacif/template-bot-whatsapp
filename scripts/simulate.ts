/**
 * Terminal conversation simulator.
 *
 * Tries the bot's flows with no WhatsApp, QR code or phone number. It uses the production
 * router and only swaps the real message for one that prints the reply. The prompts are in
 * Portuguese, like the conversations.
 *
 * Usage: npm run simulate  |  npm run simulate:pousada
 */
import readline from 'node:readline';
import dotenv from 'dotenv';
import { createAiProvider } from '../src/ai/index.ts';
import { loadConfig } from '../src/config.ts';
import { loadFlow } from '../src/config/flowLoader.ts';
import type { IncomingMessage } from '../src/domain/types.ts';
import { createRouter } from '../src/flows/router.ts';
import { configureLogger } from '../src/middlewares/logger.ts';
import { errorMessage } from '../src/utils/errors.ts';
import { MemoryLeadStore } from '../src/utils/leadStore.ts';
import { InMemorySessionStore } from '../src/utils/sessionStore.ts';

dotenv.config({ quiet: true });
// Logs would interleave with the conversation, so only errors show unless LOG_LEVEL says otherwise.
const config = loadConfig({ ...process.env, LOG_LEVEL: process.env.LOG_LEVEL || 'error' });
configureLogger(config.logging);

const flowArgument = process.argv.find((argument) => argument.startsWith('--flow='));
const flowFile = flowArgument ? flowArgument.slice('--flow='.length) : config.bot.flowFile;
const handleMessage = createRouter({
    flow: loadFlow(flowFile),
    sessions: new InMemorySessionStore({ ttlMs: config.session.ttlMs }),
    // Test conversations must never reach the real leads (a file or Postgres from .env).
    leads: new MemoryLeadStore(),
    onLeadSaved: (lead) => {
        const fields = Object.keys(lead).filter(
            (key) => !['id', 'flowId', 'contactId', 'createdAt'].includes(key),
        );
        console.log(`   (lead guardado só na memória do simulador: ${fields.join(', ')})`);
    },
    ai: createAiProvider(config),
});

// A fixed fake number, so the session lasts for the whole conversation.
const FAKE_USER = '5511999999999@c.us';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'você > ',
});

function makeMessage(body: string): IncomingMessage {
    return {
        from: FAKE_USER,
        body,
        fromMe: false,
        reply: async (text) => {
            console.log(`\n🤖 bot >\n${text}\n`);
        },
    };
}

console.log('💬 Simulador do bot (sem WhatsApp). Digite "oi" para começar.');
console.log(`   Fluxo: ${flowFile}`);
console.log('   Comandos do simulador: /sair para encerrar.\n');
rl.prompt();

// Processes one message at a time, in arrival order.
const queue: string[] = [];
let processing = false;
let closing = false;

async function pump(): Promise<void> {
    if (processing) return;
    processing = true;

    while (queue.length > 0) {
        const input = (queue.shift() ?? '').trim();

        if (input === '/sair') {
            closing = true;
            queue.length = 0;
            break;
        }

        if (input !== '') {
            try {
                await handleMessage(makeMessage(input));
            } catch (error) {
                console.error(`\n⚠️  Erro no fluxo: ${errorMessage(error)}\n`);
            }
        }
    }

    processing = false;

    if (closing) {
        console.log('\n👋 Simulador encerrado.');
        process.exit(0);
    } else {
        rl.prompt();
    }
}

rl.on('line', (line) => {
    queue.push(line);
    void pump();
});

rl.on('close', () => {
    closing = true;
    void pump();
});
