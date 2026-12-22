// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"enableJavaScriptEvaluation":true}}
/// <reference lib="dom" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_PAGE_HTML } from '../src/http/adminPage.ts';

/** The page's own script, run against its own markup, like a browser would. */
const script = /<script>([\s\S]*)<\/script>/.exec(ADMIN_PAGE_HTML)?.[1] ?? '';
const body =
    /<body>([\s\S]*)<\/body>/
        .exec(ADMIN_PAGE_HTML)?.[1]
        ?.replace(/<script>[\s\S]*<\/script>/, '') ?? '';

const NOW = '2026-12-21T15:00:00.000Z';

/** Loads the markup and runs the script as an inline <script>, the way the browser does. */
function loadPage(): void {
    document.body.innerHTML = body;
    const element = document.createElement('script');
    element.textContent = script;
    document.body.append(element);
}

function json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

async function openPanel(responses: Record<string, Response>) {
    const fetchMock = vi.fn(async (path: string, _init?: RequestInit) => {
        const key = Object.keys(responses).find((prefix) => path.startsWith(prefix));
        const response = key === undefined ? undefined : responses[key];
        return response ? response.clone() : json({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    loadPage();
    await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalled();
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return fetchMock;
}

const text = (id: string) => document.getElementById(id)?.textContent ?? '';

describe('admin panel page', () => {
    beforeEach(() => {
        sessionStorage.clear();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('asks for the token when there is none', () => {
        loadPage();
        expect(document.getElementById('login')?.hidden).toBe(false);
        expect(document.getElementById('dashboard')?.hidden).toBe(true);
    });

    it('renders handoffs and leads with the token, formatting phones and private ids', async () => {
        sessionStorage.setItem('bot-admin-token', 't');
        const fetchMock = await openPanel({
            '/api/handoffs': json({
                generatedAt: NOW,
                handoffs: [
                    {
                        contactId: '5511999998888@c.us',
                        until: '2026-12-21T15:30:00.000Z',
                        durationMinutes: 60,
                    },
                    {
                        contactId: '123456789012345@lid',
                        until: '2026-12-21T16:00:00.000Z',
                        durationMinutes: 120,
                    },
                ],
            }),
            '/api/leads': json({
                leads: [
                    {
                        id: '1',
                        flowId: 'pousada-serra-verde',
                        contactId: '5511999998888@c.us',
                        createdAt: NOW,
                        name: 'Ana',
                    },
                ],
            }),
        });

        await vi.waitFor(() => {
            expect(document.getElementById('dashboard')?.hidden).toBe(false);
        });
        expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
            headers: { authorization: 'Bearer t' },
        });
        expect(text('handoff-list')).toContain('+55 11 99999-8888');
        expect(text('handoff-list')).toContain('30 min');
        expect(text('handoff-list')).toContain('Contato sem número visível (…2345)');
        const bars = [...document.querySelectorAll<HTMLElement>('.bar > span')].map(
            (bar) => bar.style.width,
        );
        expect(bars).toEqual(['50%', '50%']);
        expect(text('lead-head')).toContain('Nome');
        expect(text('lead-body')).toContain('Ana');
        expect(text('lead-count')).toBe('1');
    });

    it('goes back to the login and forgets the token when the API refuses it', async () => {
        sessionStorage.setItem('bot-admin-token', 'errado');
        await openPanel({ '/api/': json({ error: 'unauthorized' }, 401) });

        await vi.waitFor(() => {
            expect(document.getElementById('login')?.hidden).toBe(false);
        });
        expect(text('login-error')).toContain('Token inválido');
        expect(sessionStorage.getItem('bot-admin-token')).toBeNull();
    });

    it('explains a server error on the login card instead of showing a blank page', async () => {
        sessionStorage.setItem('bot-admin-token', 'certo');
        await openPanel({ '/api/': json({ status: 'error' }, 500) });

        await vi.waitFor(() => {
            expect(document.getElementById('login')?.hidden).toBe(false);
        });
        expect(text('login-error')).toContain('Não consegui carregar os dados (HTTP 500)');
        expect(sessionStorage.getItem('bot-admin-token')).toBe('certo');
    });
});
