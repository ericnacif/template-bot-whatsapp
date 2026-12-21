import type http from 'node:http';
import type { LeadStore, SessionStore } from '../domain/types.ts';
import { logWarn } from '../middlewares/logger.ts';
import { ADMIN_PAGE_CSP, ADMIN_PAGE_HTML } from './adminPage.ts';
import { bearerTokenMatcher } from './bearerAuth.ts';
import type { HttpRoute } from './server.ts';
import { sendJson } from './server.ts';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
export interface AdminApiOptions {
    /** Token exigido em `Authorization: Bearer <token>`. */
    token: string;
    leads: LeadStore;
    sessions: SessionStore;
    now?: () => number;
}

const SECURITY_HEADERS = {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
} as const;

function sendApiJson(response: http.ServerResponse, status: number, body: unknown): void {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    sendJson(response, status, body);
}

/**
 * API de leitura do painel e a página que a consome.
 *
 * - `GET /api/leads?limit=50&flow=<id>`: leads do mais recente ao mais antigo.
 * - `GET /api/handoffs`: contatos em atendimento humano agora.
 * - `GET /admin`: painel web. A página é pública, os dados não: ela pede o token.
 *
 * A API só lê. O histórico das conversas não é guardado (ver ADR 0004).
 */
export function createAdminRoutes({
    token,
    leads,
    sessions,
    now = () => Date.now(),
}: AdminApiOptions): HttpRoute[] {
    const isAuthorized = bearerTokenMatcher(token, 'ADMIN_API_TOKEN');

    function guard(
        handle: (request: http.IncomingMessage, response: http.ServerResponse) => Promise<void>,
    ): HttpRoute['handle'] {
        return async (request, response) => {
            if (!isAuthorized(request)) {
                logWarn('admin_unauthorized', { path: request.url?.split('?')[0] });
                response.setHeader('www-authenticate', 'Bearer');
                sendApiJson(response, 401, { error: 'unauthorized' });
                return;
            }
            await handle(request, response);
        };
    }

    return [
        {
            method: 'GET',
            path: '/api/leads',
            handle: guard(async (request, response) => {
                const params = new URL(request.url ?? '/', 'http://localhost').searchParams;
                const rawLimit = params.get('limit');
                const limit = rawLimit === null ? DEFAULT_LIMIT : Number(rawLimit);
                if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
                    sendApiJson(response, 400, {
                        error: `limit deve ser um inteiro entre 1 e ${MAX_LIMIT}.`,
                    });
                    return;
                }
                const flowId = params.get('flow') ?? undefined;
                sendApiJson(response, 200, { leads: await leads.list({ limit, flowId }) });
            }),
        },
        {
            method: 'GET',
            path: '/api/handoffs',
            handle: guard(async (_request, response) => {
                const at = now();
                const handoffs = await sessions.activeHandoffs(at);
                sendApiJson(response, 200, {
                    generatedAt: new Date(at).toISOString(),
                    handoffs: handoffs.map(({ contactId, until }) => ({
                        contactId,
                        until: new Date(until).toISOString(),
                    })),
                });
            }),
        },
        {
            method: 'GET',
            path: '/admin',
            handle: (_request, response) => {
                response.writeHead(200, {
                    ...SECURITY_HEADERS,
                    'content-type': 'text/html; charset=utf-8',
                    'content-security-policy': ADMIN_PAGE_CSP,
                });
                response.end(ADMIN_PAGE_HTML);
            },
        },
    ];
}
