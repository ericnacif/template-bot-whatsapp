import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultConfig } from '../config.ts';
import { logError, logInfo } from '../middlewares/logger.ts';

export interface HealthStatus {
    ready: boolean;
    /** Messaging channel in use (e.g. `wwebjs`, `cloud`). */
    provider?: string;
    queueSize?: number;
}

/** Extra route served by the same HTTP server (e.g. the Cloud API webhook). */
export interface HttpRoute {
    method: 'GET' | 'POST';
    path: string;
    handle: (request: http.IncomingMessage, response: http.ServerResponse) => Promise<void> | void;
}

export interface HttpServerOptions {
    port?: number;
    getStatus?: () => HealthStatus;
    routes?: readonly HttpRoute[];
}

/**
 * The bot's HTTP server.
 *
 * - `/health` answers whether the process is alive (liveness).
 * - `/ready` answers whether the messaging channel is connected (readiness).
 * - Extra routes come from the provider, such as the Cloud API webhook.
 */
export function startHttpServer({
    port = defaultConfig.http.port,
    getStatus = () => ({ ready: false }),
    routes = [],
}: HttpServerOptions = {}): http.Server {
    const server = http.createServer((request, response) => {
        const { pathname } = new URL(request.url ?? '/', 'http://localhost');
        const route = routes.find(
            (item) => item.path === pathname && item.method === request.method,
        );

        if (route) {
            Promise.resolve(route.handle(request, response)).catch((error: unknown) => {
                logError('http_route_failed', {
                    path: pathname,
                    error: error instanceof Error ? error.message : String(error),
                });
                if (!response.headersSent) sendJson(response, 500, { status: 'error' });
                else response.end();
            });
        } else if (pathname === '/health') {
            sendJson(response, 200, { status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
        } else if (pathname === '/ready') {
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

    server.on('error', (error) => logError('http_server_failed', { error: error.message }));
    server.listen(port, '0.0.0.0', () => {
        const { port: boundPort } = server.address() as AddressInfo;
        logInfo('http_server_ready', {
            port: boundPort,
            routes: routes.map((route) => `${route.method} ${route.path}`),
        });
    });

    return server;
}

export function sendJson(response: http.ServerResponse, statusCode: number, body: unknown): void {
    response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(body));
}

export function sendText(response: http.ServerResponse, statusCode: number, body: string): void {
    response.writeHead(statusCode, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(body);
}

/** Reads the raw request body, refusing bodies larger than `limitBytes`. */
export async function readBody(request: http.IncomingMessage, limitBytes: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
        const buffer = chunk as Buffer;
        size += buffer.length;
        if (size > limitBytes) throw new PayloadTooLargeError(limitBytes);
        chunks.push(buffer);
    }
    return Buffer.concat(chunks);
}

export class PayloadTooLargeError extends Error {
    constructor(limitBytes: number) {
        super(`The request body exceeded ${limitBytes} bytes.`);
        this.name = 'PayloadTooLargeError';
    }
}

export function closeHttpServer(server: http.Server | null): Promise<void> {
    if (!server) return Promise.resolve();
    return new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    });
}
