import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultConfig } from '../config.ts';
import { logError, logInfo } from '../middlewares/logger.ts';

export interface HealthStatus {
    /** Whether the bot can serve messages: channel connected and, if used, Redis reachable. */
    ready: boolean;
    /** Messaging channel in use (e.g. `wwebjs`, `cloud`). */
    provider?: string;
    /** Whether the messaging channel itself is connected; defaults to `ready`. */
    channelReady?: boolean;
    /** Redis state, when the bot uses it. */
    redis?: 'connected' | 'disconnected';
    /** Messages waiting or being processed, across all contacts. */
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
    /** Interface to listen on; `::` for IPv6 (dual-stack where the OS allows). */
    host?: string;
    getStatus?: () => HealthStatus;
    routes?: readonly HttpRoute[];
}

/**
 * The bot's HTTP server.
 *
 * - `/health` answers whether the process is alive (liveness).
 * - `/ready` answers whether the bot can serve messages (readiness): the messaging channel is
 *   connected and, when used, Redis is reachable.
 * - Extra routes come from the caller: the provider's (such as the Cloud API webhook) and the
 *   bot's (`/metrics` and the admin API).
 */
export function startHttpServer({
    port = defaultConfig.http.port,
    host = defaultConfig.http.host,
    getStatus = () => ({ ready: false }),
    routes = [],
}: HttpServerOptions = {}): http.Server {
    const server = http.createServer((request, response) => {
        const url = requestUrl(request);
        if (!url) {
            sendJson(response, 400, { status: 'bad_request' });
            return;
        }
        const { pathname } = url;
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
                whatsapp: (status.channelReady ?? status.ready) ? 'connected' : 'disconnected',
                ...(status.redis ? { redis: status.redis } : {}),
                queueSize: status.queueSize ?? 0,
            });
        } else {
            sendJson(response, 404, { status: 'not_found' });
        }
    });

    server.on('error', (error) => logError('http_server_failed', { error: error.message }));
    server.listen(port, host, () => {
        const { port: boundPort } = server.address() as AddressInfo;
        logInfo('http_server_ready', {
            port: boundPort,
            routes: routes.map((route) => `${route.method} ${route.path}`),
        });
    });

    return server;
}

/**
 * The request target as a URL, or `undefined` when it cannot be parsed. Node accepts targets
 * such as `http://[bad` that make `new URL` throw, and a throw here would crash the process.
 */
export function requestUrl(request: http.IncomingMessage): URL | undefined {
    try {
        return new URL(request.url ?? '/', 'http://localhost');
    } catch {
        return undefined;
    }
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

/**
 * Stops accepting connections and resolves once open requests finish. Connections still busy
 * after `forceAfterMs` are cut, so a slow client cannot hold the shutdown.
 */
export function closeHttpServer(
    server: http.Server | null,
    { forceAfterMs = 5000 }: { forceAfterMs?: number } = {},
): Promise<void> {
    if (!server?.listening) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const force = setTimeout(() => {
            server.closeAllConnections();
        }, forceAfterMs);
        force.unref();
        server.close((error) => {
            clearTimeout(force);
            if (error) reject(error);
            else resolve();
        });
        server.closeIdleConnections();
    });
}
