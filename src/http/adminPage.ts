import crypto from 'node:crypto';

/**
 * Customer service web panel, served at `/admin` as a single page (UI in Portuguese).
 *
 * No dependencies and no build: HTML, CSS and JavaScript live here and the CSP allows
 * only this style and this script, by hash. The data comes from WhatsApp contacts,
 * so the page builds the DOM with `textContent`, never with `innerHTML`.
 */

const STYLE = `
:root {
    color-scheme: light dark;
    --bg: #f6f5f1;
    --surface: #ffffff;
    --surface-2: #f0efe9;
    --text: #1c1f1d;
    --muted: #66706a;
    --line: #e3e1d9;
    --accent: #0f6e56;
    --accent-soft: #e2f1ea;
    --warn: #9a5b00;
    --warn-soft: #fbefd9;
    --danger: #a3302b;
    --radius: 14px;
    --shadow: 0 1px 2px rgb(20 30 25 / 0.04), 0 8px 24px rgb(20 30 25 / 0.06);
    --font: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
    --mono: ui-monospace, 'SF Mono', 'Cascadia Code', Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
    :root {
        --bg: #111412;
        --surface: #181c1a;
        --surface-2: #1f2421;
        --text: #e8ebe8;
        --muted: #97a19b;
        --line: #2a302c;
        --accent: #5cc6a1;
        --accent-soft: #17332a;
        --warn: #f0b45c;
        --warn-soft: #33270f;
        --danger: #f08a84;
        --shadow: 0 1px 2px rgb(0 0 0 / 0.3), 0 8px 24px rgb(0 0 0 / 0.25);
    }
}
* { box-sizing: border-box; }
body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font: 15px/1.5 var(--font);
    -webkit-font-smoothing: antialiased;
}
.shell { max-width: 1320px; margin: 0 auto; padding: 32px 24px 64px; }
header {
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    margin-bottom: 28px;
}
.brand { display: flex; align-items: center; gap: 12px; }
.mark {
    width: 36px; height: 36px; border-radius: 10px; background: var(--accent);
    display: grid; place-items: center; color: var(--surface); font-weight: 700;
}
h1 { font-size: 20px; margin: 0; letter-spacing: -0.01em; }
.sub { color: var(--muted); font-size: 13px; margin: 0; }
.actions { display: flex; align-items: center; gap: 10px; }
.live { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); font-size: 13px; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 4px var(--accent-soft); }
button, select, input {
    font: inherit; color: inherit; border-radius: 10px; border: 1px solid var(--line);
    background: var(--surface); padding: 8px 14px;
}
button { cursor: pointer; font-weight: 600; }
button:hover { border-color: var(--muted); }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--surface); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-bottom: 24px; }
.card {
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius);
    box-shadow: var(--shadow);
}
.stat { padding: 18px 20px; }
.stat .label { color: var(--muted); font-size: 13px; }
.stat .value { font-size: 30px; font-weight: 700; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.grid { display: grid; grid-template-columns: 300px 1fr; gap: 16px; align-items: start; }
.grid > * { min-width: 0; }
section > h2 {
    font-size: 14px; margin: 0; padding: 16px 20px; border-bottom: 1px solid var(--line);
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
}
.count { color: var(--muted); font-weight: 500; }
.handoffs { list-style: none; margin: 0; padding: 8px; }
.handoff { padding: 12px; border-radius: 10px; }
.handoff + .handoff { border-top: 1px solid var(--line); border-radius: 0; }
.handoff .row { display: flex; justify-content: space-between; gap: 8px; }
.contact { font-family: var(--mono); font-size: 13.5px; }
.left { color: var(--warn); font-size: 13px; font-weight: 600; white-space: nowrap; }
.bar { height: 4px; border-radius: 4px; background: var(--surface-2); margin-top: 10px; overflow: hidden; }
.bar > span { display: block; height: 100%; background: var(--warn); border-radius: 4px; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { text-align: left; padding: 11px 14px; border-bottom: 1px solid var(--line); white-space: nowrap; }
th { color: var(--muted); font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; background: var(--surface-2); }
tr:last-child td { border-bottom: 0; }
td.when { color: var(--muted); font-variant-numeric: tabular-nums; }
.pill {
    display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600;
    background: var(--accent-soft); color: var(--accent);
}
.empty { color: var(--muted); padding: 28px 20px; text-align: center; font-size: 14px; }
.login { max-width: 420px; margin: 12vh auto 0; padding: 32px; }
.login h1 { margin-bottom: 6px; }
.login p { color: var(--muted); margin: 0 0 20px; font-size: 14px; }
.login form { display: grid; gap: 12px; }
.login input { width: 100%; font-family: var(--mono); }
.error { color: var(--danger); font-size: 13px; min-height: 1.2em; margin: 0; }
footer { color: var(--muted); font-size: 12px; margin-top: 24px; text-align: center; }
[hidden] { display: none !important; }
@media (max-width: 860px) {
    .grid { grid-template-columns: 1fr; }
    .stats { grid-template-columns: 1fr 1fr; }
    .stats .stat:last-child { grid-column: span 2; }
}
`;

const SCRIPT = `
(function () {
    'use strict';
    var TOKEN_KEY = 'bot-admin-token';
    var REFRESH_MS = 15000;
    var FIXED = ['id', 'flowId', 'contactId', 'createdAt'];
    var timer = null;

    function $(id) { return document.getElementById(id); }

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // 5511999998888@c.us -> +55 11 99999-8888. A @lid is a private id WhatsApp uses when it
    // hides the number: it is not a phone, so it is shown as such.
    function formatContact(contactId) {
        var id = String(contactId);
        if (/@lid$/.test(id)) return 'Contato sem número visível (…' + id.split('@')[0].slice(-4) + ')';
        var digits = String(contactId).split('@')[0].replace(/\\D/g, '');
        var match = /^55(\\d{2})(\\d{4,5})(\\d{4})$/.exec(digits);
        return match ? '+55 ' + match[1] + ' ' + match[2] + '-' + match[3] : '+' + digits;
    }

    function formatWhen(iso) {
        return new Date(iso).toLocaleString('pt-BR', {
            day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
        });
    }

    function label(key) {
        var names = { name: 'Nome', checkin: 'Entrada', checkout: 'Saída', guests: 'Hóspedes' };
        return names[key] || key.charAt(0).toUpperCase() + key.slice(1);
    }

    function api(path) {
        return fetch(path, {
            headers: { authorization: 'Bearer ' + sessionStorage.getItem(TOKEN_KEY) }
        }).then(function (response) {
            if (response.status === 401) throw new Error('unauthorized');
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
        });
    }

    function renderHandoffs(data) {
        var list = $('handoff-list');
        var now = Date.parse(data.generatedAt);
        list.replaceChildren();
        $('handoff-count').textContent = String(data.handoffs.length);
        $('stat-handoffs').textContent = String(data.handoffs.length);
        $('handoff-empty').hidden = data.handoffs.length > 0;
        data.handoffs.forEach(function (item) {
            var minutes = Math.max(1, Math.round((Date.parse(item.until) - now) / 60000));
            var li = el('li', 'handoff');
            var row = el('div', 'row');
            row.append(el('span', 'contact', formatContact(item.contactId)));
            row.append(el('span', 'left', minutes + ' min'));
            var bar = el('div', 'bar');
            var fill = el('span');
            fill.style.width = Math.min(100, (minutes / (item.durationMinutes || 60)) * 100) + '%';
            bar.append(fill);
            li.append(row, bar);
            list.append(li);
        });
    }

    function renderLeads(data) {
        var leads = data.leads;
        var extra = [];
        leads.forEach(function (lead) {
            Object.keys(lead).forEach(function (key) {
                if (FIXED.indexOf(key) === -1 && extra.indexOf(key) === -1) extra.push(key);
            });
        });
        var head = $('lead-head');
        var body = $('lead-body');
        head.replaceChildren();
        body.replaceChildren();
        ['Recebido', 'Contato', 'Fluxo'].concat(extra.map(label)).forEach(function (title) {
            head.append(el('th', '', title));
        });
        leads.forEach(function (lead) {
            var tr = el('tr');
            tr.append(el('td', 'when', formatWhen(lead.createdAt)));
            tr.append(el('td', 'contact', formatContact(lead.contactId)));
            var flow = el('td');
            flow.append(el('span', 'pill', lead.flowId));
            tr.append(flow);
            extra.forEach(function (key) {
                tr.append(el('td', '', lead[key] === undefined ? '—' : String(lead[key])));
            });
            body.append(tr);
        });
        $('lead-count').textContent = String(leads.length);
        $('stat-leads').textContent = String(leads.length);
        $('lead-empty').hidden = leads.length > 0;
        $('lead-table').hidden = leads.length === 0;
    }

    function refresh() {
        return Promise.all([api('/api/handoffs'), api('/api/leads?limit=100')])
            .then(function (results) {
                renderHandoffs(results[0]);
                renderLeads(results[1]);
                $('stat-updated').textContent = new Date().toLocaleTimeString('pt-BR', {
                    hour: '2-digit', minute: '2-digit', second: '2-digit'
                });
                showDashboard();
            })
            .catch(function (error) {
                if (error.message === 'unauthorized') {
                    sessionStorage.removeItem(TOKEN_KEY);
                    showLogin('Token inválido. Confira o ADMIN_API_TOKEN.');
                } else if ($('dashboard').hidden) {
                    // Nothing on screen yet: say so on the login card instead of a blank page.
                    showLogin('Não consegui carregar os dados (' + error.message + '). Tente de novo em instantes.');
                } else {
                    $('stat-updated').textContent = 'falhou';
                }
            });
    }

    function showDashboard() {
        $('login').hidden = true;
        $('dashboard').hidden = false;
        if (!timer) timer = setInterval(refresh, REFRESH_MS);
    }

    function showLogin(message) {
        if (timer) clearInterval(timer);
        timer = null;
        $('dashboard').hidden = true;
        $('login').hidden = false;
        $('login-error').textContent = message || '';
        $('token').focus();
    }

    $('login-form').addEventListener('submit', function (event) {
        event.preventDefault();
        var value = $('token').value.trim();
        if (!value) return;
        sessionStorage.setItem(TOKEN_KEY, value);
        $('token').value = '';
        refresh();
    });
    $('logout').addEventListener('click', function () {
        sessionStorage.removeItem(TOKEN_KEY);
        showLogin();
    });
    $('reload').addEventListener('click', refresh);

    if (sessionStorage.getItem(TOKEN_KEY)) refresh();
    else showLogin();
})();
`;

function hash(source: string): string {
    return `'sha256-${crypto.createHash('sha256').update(source).digest('base64')}'`;
}

/** Only this style and this script run; the page only talks to its own origin. */
export const ADMIN_PAGE_CSP = [
    "default-src 'none'",
    `style-src ${hash(STYLE)}`,
    `script-src ${hash(SCRIPT)}`,
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
].join('; ');

export const ADMIN_PAGE_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Painel de atendimento</title>
<style>${STYLE}</style>
</head>
<body>
<main class="shell">
    <div id="login" class="card login" hidden>
        <div class="brand"><div class="mark" aria-hidden="true">W</div><h1>Painel de atendimento</h1></div>
        <p>Entre com o token definido em <code>ADMIN_API_TOKEN</code>. Ele fica só nesta aba.</p>
        <form id="login-form">
            <label for="token" class="sub">Token de acesso</label>
            <input id="token" type="password" autocomplete="off" spellcheck="false" required>
            <p id="login-error" class="error" role="alert"></p>
            <button class="primary" type="submit">Entrar</button>
        </form>
    </div>

    <div id="dashboard" hidden>
        <header>
            <div class="brand">
                <div class="mark" aria-hidden="true">W</div>
                <div><h1>Painel de atendimento</h1><p class="sub">Leads capturados e conversas com atendente</p></div>
            </div>
            <div class="actions">
                <span class="live"><span class="dot" aria-hidden="true"></span>Atualiza a cada 15 s</span>
                <button id="reload" type="button">Atualizar</button>
                <button id="logout" type="button">Sair</button>
            </div>
        </header>

        <div class="stats">
            <div class="card stat"><div class="label">Leads recentes</div><div class="value" id="stat-leads">0</div></div>
            <div class="card stat"><div class="label">Com atendente agora</div><div class="value" id="stat-handoffs">0</div></div>
            <div class="card stat"><div class="label">Última atualização</div><div class="value" id="stat-updated">—</div></div>
        </div>

        <div class="grid">
            <section class="card" aria-labelledby="handoff-title">
                <h2 id="handoff-title">Atendimento humano <span class="count" id="handoff-count">0</span></h2>
                <ul class="handoffs" id="handoff-list"></ul>
                <p class="empty" id="handoff-empty">Nenhum contato esperando um atendente.</p>
            </section>

            <section class="card" aria-labelledby="lead-title">
                <h2 id="lead-title">Leads <span class="count" id="lead-count">0</span></h2>
                <div class="table-wrap">
                    <table id="lead-table" hidden>
                        <thead><tr id="lead-head"></tr></thead>
                        <tbody id="lead-body"></tbody>
                    </table>
                </div>
                <p class="empty" id="lead-empty">Nenhum lead ainda.</p>
            </section>
        </div>

        <footer>Somente leitura. O histórico das conversas não é armazenado.</footer>
    </div>
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
