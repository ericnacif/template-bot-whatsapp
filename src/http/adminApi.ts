import type http from 'node:http';
import type { LeadStore, SessionStore } from '../domain/types.ts';
import { logWarn } from '../middlewares/logger.ts';
import { ADMIN_PAGE_CSP, ADMIN_PAGE_HTML } from './adminPage.ts';
import { bearerTokenMatcher } from './bearerAuth.ts';
import type { HttpRoute } from './server.ts';
import { requestUrl, sendJson } from './server.ts';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
export interface AdminApiOptions {
    /** Token required in `Authorization: Bearer <token>`. */
    token: string;
    leads: LeadStore;
    sessions: SessionStore;
    /** The flow's handoff length, so the panel can show how much of it is left. */
    handoffMinutes?: number;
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
 * The panel's read API and the page that uses it.
 *
 * - `GET /api/leads?limit=50&flow=<id>`: leads from newest to oldest.
 * - `GET /api/handoffs`: contacts with a person right now.
 * - `GET /admin`: web panel. The page is public, the data is not: it asks for the token.
 *
 * The API only reads. Conversation history is not stored (see ADR 0004).
 */
export function createAdminRoutes({
    token,
    leads,
    sessions,
    handoffMinutes = 60,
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
                const params = requestUrl(request)?.searchParams ?? new URLSearchParams();
                const rawLimit = params.get('limit');
                const limit = rawLimit === null ? DEFAULT_LIMIT : Number(rawLimit);
                if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
                    sendApiJson(response, 400, {
                        error: `limit must be an integer between 1 and ${MAX_LIMIT}.`,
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
                        // A node may set a longer handoff than the flow's; never past 100%.
                        durationMinutes: Math.max(handoffMinutes, Math.ceil((until - at) / 60_000)),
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
