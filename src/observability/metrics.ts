import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { bearerTokenMatcher } from '../http/bearerAuth.ts';
import type { HttpRoute } from '../http/server.ts';
import { sendJson } from '../http/server.ts';
import { logError } from '../middlewares/logger.ts';
import { errorMessage } from '../utils/errors.ts';

const PREFIX = 'whatsapp_bot_';

export interface MetricsOptions {
    /** Counts the contacts with a person at scrape time. */
    countActiveHandoffs: () => Promise<number>;
    /** Default Node.js process metrics (CPU, memory, event loop). On by default. */
    processMetrics?: boolean;
    /** `METRICS_TOKEN`: when set, scrapes must send it as a bearer token. */
    token?: string | undefined;
}

/**
 * Bot metrics in Prometheus format, served at `GET /metrics`.
 *
 * Each bot has its own registry, so tests and several instances in the same
 * process never share counters. No metric carries a phone number or message
 * text in its labels.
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
            help: 'Messages received from the channel, before the rate limit (blocked ones included).',
            registers,
        });
        this.failed = new Counter({
            name: `${PREFIX}messages_failed_total`,
            help: 'Messages whose processing failed and got the error reply.',
            registers,
        });
        this.limited = new Counter({
            name: `${PREFIX}messages_rate_limited_total`,
            help: 'Messages blocked by the per-contact rate limit.',
            registers,
        });
        this.leads = new Counter({
            name: `${PREFIX}leads_saved_total`,
            help: 'Leads saved, per flow.',
            labelNames: ['flow'] as const,
            registers,
        });
        this.duration = new Histogram({
            name: `${PREFIX}message_processing_seconds`,
            help: 'Time to process a message, from the queue to the reply.',
            buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
            registers,
        });
        new Gauge({
            name: `${PREFIX}handoffs_active`,
            help: 'Contacts being handled by a person, with the bot silent.',
            registers,
            async collect() {
                try {
                    this.set(await countActiveHandoffs());
                } catch (error) {
                    // Without a fresh value, the scrape keeps the last known one.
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

    /** Starts timing the processing; call the returned function when done. */
    startProcessingTimer(): () => void {
        const stop = this.duration.startTimer();
        return () => {
            stop();
        };
    }
}
