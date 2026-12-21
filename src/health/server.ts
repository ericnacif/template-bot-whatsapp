import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { config } from '../config.ts';
import { logError, logInfo } from '../middlewares/logger.ts';

export interface HealthStatus {
    ready: boolean;
    /** Canal de mensagens em uso (ex.: `wwebjs`, `cloud`). */
    provider?: string;
    queueSize?: number;
}

export interface HealthServerOptions {
    port?: number;
    getStatus?: () => HealthStatus;
}

/**
 * `/health` responde se o processo está vivo (liveness).
 * `/ready` responde se o canal de mensagens está conectado (readiness).
 */
export function startHealthServer({
    port = config.health.port,
    getStatus = () => ({ ready: false }),
}: HealthServerOptions = {}): http.Server {
    const server = http.createServer((request, response) => {
        if (request.url === '/health') {
            sendJson(response, 200, { status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
        } else if (request.url === '/ready') {
            const status = getStatus();
            sendJson(response, status.ready ? 200 : 503, {
                status: status.ready ? 'ready' : 'not_ready',
                provider: status.provider,
                whatsapp: status.ready ? 'connected' : 'disconnected',
                queueSize: status.queueSize ?? 0,
            });
        } else {
            sendJson(response, 404, { status: 'not_found' });
        }
    });

    server.on('error', (error) => logError('health_server_failed', { error: error.message }));
    server.listen(port, '0.0.0.0', () => {
        const { port: boundPort } = server.address() as AddressInfo;
        logInfo('health_server_ready', { port: boundPort });
    });

    return server;
}

export function sendJson(response: http.ServerResponse, statusCode: number, body: unknown): void {
    response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(body));
}

export function closeHealthServer(server: http.Server | null): Promise<void> {
    if (!server) return Promise.resolve();
    return new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    });
}
