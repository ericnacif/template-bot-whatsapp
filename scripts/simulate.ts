/**
 * Simulador de conversa no terminal.
 *
 * Testa os fluxos do bot sem WhatsApp, sem QR Code e sem número. Usa o mesmo
 * router de produção, trocando apenas a mensagem real por uma que imprime a resposta.
 *
 * Uso: npm run simulate  |  npm run simulate:pousada
 */
import readline from 'node:readline';
import type { IncomingMessage } from '../src/domain/types.ts';

// O nível de log é lido no import da configuração; ajusta antes de carregar o bot.
process.env.LOG_LEVEL ||= 'error';

const { createAiProvider } = await import('../src/ai/index.ts');
const { config } = await import('../src/config.ts');
const { loadFlow } = await import('../src/config/flowLoader.ts');
const { createRouter } = await import('../src/flows/router.ts');
const { errorMessage } = await import('../src/utils/errors.ts');
const { createLeadStore } = await import('../src/utils/leadStore.ts');
const { InMemorySessionStore } = await import('../src/utils/sessionStore.ts');

const flowArgument = process.argv.find((argument) => argument.startsWith('--flow='));
const flowFile = flowArgument ? flowArgument.slice('--flow='.length) : config.bot.flowFile;
const handleMessage = createRouter({
    flow: loadFlow(flowFile),
    sessions: new InMemorySessionStore(),
    leads: createLeadStore(config),
    ai: createAiProvider(config),
});

// Número fake fixo para a sessão persistir durante a conversa.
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

// Processa uma mensagem de cada vez, na ordem em que chegaram.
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
