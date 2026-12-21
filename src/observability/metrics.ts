import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { bearerTokenMatcher } from '../http/bearerAuth.ts';
import type { HttpRoute } from '../http/server.ts';
import { sendJson } from '../http/server.ts';
import { logError } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';

const PREFIX = 'whatsapp_bot_';

export interface MetricsOptions {
    /** Conta os contatos em atendimento humano no momento da coleta. */
    countActiveHandoffs: () => Promise<number>;
    /** Métricas padrão do processo Node (CPU, memória, event loop). Ligadas por padrão. */
    processMetrics?: boolean;
    /** `METRICS_TOKEN`: when set, scrapes must send it as a bearer token. */
    token?: string | undefined;
}

/**
 * Métricas do bot no formato Prometheus, servidas em `GET /metrics`.
 *
 * Cada bot tem o seu próprio registro, então testes e várias instâncias no
 * mesmo processo não compartilham contadores. Nenhuma métrica leva número de
 * telefone ou texto de mensagem nos labels.
 */
export class BotMetrics {
    readonly registry = new Registry();
    readonly route: HttpRoute;

    private readonly received: Counter;
    private readonly failed: Counter;
    private readonly limited: Counter;
    private readonly leads: Counter<'flow'>;
    private readonly duration: Histogram;

    constructor({ countActiveHandoffs, processMetrics = true, token }: MetricsOptions) {
        const registers = [this.registry];

        this.received = new Counter({
            name: `${PREFIX}messages_received_total`,
            help: 'Mensagens recebidas do canal e aceitas para processamento.',
            registers,
        });
        this.failed = new Counter({
            name: `${PREFIX}messages_failed_total`,
            help: 'Mensagens cujo processamento falhou e geraram a resposta de erro.',
            registers,
        });
        this.limited = new Counter({
            name: `${PREFIX}messages_rate_limited_total`,
            help: 'Mensagens barradas pelo rate limit por contato.',
            registers,
        });
        this.leads = new Counter({
            name: `${PREFIX}leads_saved_total`,
            help: 'Leads salvos, por fluxo.',
            labelNames: ['flow'] as const,
            registers,
        });
        this.duration = new Histogram({
            name: `${PREFIX}message_processing_seconds`,
            help: 'Tempo para processar uma mensagem, da fila até a resposta.',
            buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
            registers,
        });
        new Gauge({
            name: `${PREFIX}handoffs_active`,
            help: 'Contatos em atendimento humano, com o bot em silêncio.',
            registers,
            async collect() {
                try {
                    this.set(await countActiveHandoffs());
                } catch (error) {
                    // Sem o valor novo, a coleta segue com o último conhecido.
                    logError('metrics_handoffs_failed', { error: errorMessage(error) });
                }
            },
        });

        if (processMetrics) collectDefaultMetrics({ register: this.registry, prefix: PREFIX });

        const isAuthorized =
            token === undefined ? undefined : bearerTokenMatcher(token, 'METRICS_TOKEN');
        this.route = {
            method: 'GET',
            path: '/metrics',
            handle: async (request, response) => {
                if (isAuthorized && !isAuthorized(request)) {
                    response.setHeader('www-authenticate', 'Bearer');
                    sendJson(response, 401, { error: 'unauthorized' });
                    return;
                }
                const body = await this.registry.metrics();
                response.writeHead(200, { 'content-type': this.registry.contentType });
                response.end(body);
            },
        };
    }

    messageReceived(): void {
        this.received.inc();
    }

    messageFailed(): void {
        this.failed.inc();
    }

    messageRateLimited(): void {
        this.limited.inc();
    }

    leadSaved(flowId: string): void {
        this.leads.inc({ flow: flowId });
    }

    /** Inicia a medição do processamento; chame a função devolvida ao terminar. */
    startProcessingTimer(): () => void {
        const stop = this.duration.startTimer();
        return () => {
            stop();
        };
    }
}
