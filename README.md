<p align="center">
  <img src="docs/project-banner.svg" alt="WhatsApp Bot Boilerplate — Configurable conversational automation" width="100%">
</p>

<p align="center">
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#demo">Demo</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="docs/portfolio-case.md">Case study</a>
</p>

# WhatsApp Bot Boilerplate

A TypeScript WhatsApp chatbot with a declarative conversation engine, per-contact sessions, lead capture and human handoff. It runs on the **official WhatsApp Cloud API** or on **WhatsApp Web**, behind the same messaging port, and ships as a multi-arch Docker image you can try in one command.

[![CI](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/ci.yml/badge.svg)](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fericnacif%2Ftemplate-bot-whatsapp%2Fbadges%2Fcoverage.json)](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/ci.yml)
[![Security](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/security.yml/badge.svg)](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/security.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-26%20LTS-339933?logo=node.js&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Image](https://img.shields.io/badge/ghcr.io-template--bot--whatsapp-2496ED?logo=docker&logoColor=white)](https://github.com/ericnacif/template-bot-whatsapp/pkgs/container/template-bot-whatsapp)

**Try it in one command**, with no clone, WhatsApp account or API keys:

```bash
docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp demo
```

## Demo

![Demo of the fictional guesthouse booking flow](docs/demo-pousada.gif)

The fictional Pousada Serra Verde shows a complete customer journey: browse rooms, request a booking, validate dates, save the lead and hand the chat over to a human.

Type `oi`, then `2`, and follow the prompts. Type `falar com atendente` for the handoff and `/sair` to quit. The same demo runs from source:

```bash
npm ci
npm run simulate:pousada
```

The image is multi-arch (`linux/amd64` and `linux/arm64`), published to GitHub Container Registry on every release with a signed build provenance attestation and an SBOM. Tags follow the release (`3.0.0`, `3.0`, `3`) plus `latest`. Inside the image, `demo` opens the guesthouse flow and `simulate` the default one.

## Highlights

- **Two channels, one bot.** A `MessagingProvider` port with adapters for the WhatsApp Cloud API (signed webhook, Graph API with retries, reply buttons and lists) and whatsapp-web.js (QR code + reconnect with backoff).
- **Conversations as data.** Flows are JSON with a published JSON Schema for editor autocompletion, validated at load time into a typed discriminated union. A broken flow fails on startup, not in the middle of a chat.
- **Safe by default.** Per-contact ordered queue, rate limiting, HMAC-checked webhooks, anonymized logs that never include phone numbers, nor message bodies unless you opt in. CodeQL, Gitleaks, Trivy and a clean production `npm audit` in CI.
- **Scales out.** With Redis, sessions, webhook deduplication and the rate limit are shared, so several instances can run behind a load balancer on the Cloud API.
- **Operable.** `/health`, `/ready`, Prometheus `/metrics`, a token-protected admin panel, a shutdown that finishes in-flight messages, and a multi-arch image on GHCR without npm that CI scans, boots and probes.
- **Tested.** Vitest suites over the bot pipeline, both channel adapters, the flow engine, the HTTP layer and the AI adapter, plus integration tests against real Redis and PostgreSQL in CI, with coverage thresholds that fail the build.

## Architecture

```mermaid
flowchart LR
    subgraph Channels
        Meta[WhatsApp Cloud API<br/>webhook + Graph API]
        Web[WhatsApp Web<br/>whatsapp-web.js]
    end

    Meta --> Cloud[CloudApiProvider]
    Web --> Wweb[WwebjsProvider]
    Cloud --> Port{{MessagingProvider}}
    Wweb --> Port

    subgraph Bot[createBot]
        direction LR
        Filter[filter] --> Limit[rate limit] --> Queue[per-contact queue] --> Router[router]
    end

    Port --> Filter
    Router --> Commands[keyword commands]
    Router --> Engine[flow engine]
    Engine --> Flow[(JSON flow)]
    Engine --> Sessions[(sessions<br/>memory / Redis)]
    Engine --> Leads[(leads<br/>PostgreSQL / NDJSON / memory)]
```

`src/index.ts` is the composition root and the only module that reads the environment: it builds the config with `loadConfig()`, picks the provider from `MESSAGING_PROVIDER`, opens the shared Redis connection, starts the HTTP server and handles shutdown. Everything else receives its settings as arguments and can be replaced in tests.

```text
src/
    index.ts        Composition root: environment, channel, Redis, HTTP and shutdown
    bot.ts          createBot(): filter → rate limit → per-contact queue → router
    config.ts       loadConfig(env): typed configuration
    messaging/      MessagingProvider port, Cloud API and whatsapp-web.js adapters, deduplication
    flows/          Router, flow engine and the typed flow schema
    config/         Flow loading and validation
    commands/       Keyword command registry
    domain/         Message, session, lead and store contracts
    database/       SQL migration runner
    http/           /health, /ready, bearer-token auth, the admin API and panel
    ai/             AiProvider port and the Claude adapter
    observability/  Prometheus metrics
    middlewares/    Structured logging and rate limiting
    utils/          Sessions, the Redis connection, queues, leads, validators and templates
config/flows/       Default JSON conversation
schemas/            JSON Schema for flows
examples/           Guesthouse demo (pousada) and AI FAQ (pousada-ia)
scripts/            Terminal simulator and demo asset generation
tests/              Vitest suites and fixtures
migrations/         Versioned SQL schema
docker/             demo and simulate commands of the image
docs/               Case study, ADRs, roadmap and demo media
.github/            CI, security scanning, image publishing and Dependabot
```

Design decisions are recorded as ADRs:

- [ADR 0001 — TypeScript and a discriminated union for flows](docs/adr/0001-typescript-and-discriminated-union-for-flows.md)
- [ADR 0002 — A messaging port with two providers](docs/adr/0002-messaging-port-with-two-providers.md)
- [ADR 0003 — PostgreSQL leads with jsonb and plain SQL migrations](docs/adr/0003-postgres-leads-with-jsonb-and-sql-migrations.md)
- [ADR 0004 — A read-only panel without conversation history](docs/adr/0004-read-only-panel-without-conversation-history.md)

## Quick start

Requires Node.js 26 (active LTS, see [`.nvmrc`](.nvmrc)).

```bash
git clone https://github.com/ericnacif/template-bot-whatsapp.git
cd template-bot-whatsapp
npm ci
cp .env.example .env
npm run simulate
```

On Windows PowerShell, use `Copy-Item .env.example .env`.

`npm run dev` runs the TypeScript sources directly with Node's native type stripping and restarts on save. `npm run build` compiles them to `dist/` and `npm start` runs the build.

### Configuration

| Variable                    | Default                     | Meaning                                                                  |
| --------------------------- | --------------------------- | ------------------------------------------------------------------------ |
| `BOT_FLOW_FILE`             | `config/flows/default.json` | Active JSON flow                                                         |
| `SESSION_TTL_MINUTES`       | `30`                        | Conversation session lifetime                                            |
| `SESSION_DRIVER`            | `memory`                    | `memory` or `redis` (Redis holds sessions, deduplication and rate limit) |
| `REDIS_URL`                 | `redis://127.0.0.1:6379`    | Redis URL, when `SESSION_DRIVER=redis`                                   |
| `RATE_LIMIT_WINDOW_SECONDS` | `10`                        | Rate limit window                                                        |
| `RATE_LIMIT_MAX_MESSAGES`   | `5`                         | Messages a contact may send per window                                   |
| `LOG_LEVEL`                 | `info`                      | `error`, `warn`, `info` or `debug`                                       |
| `LOG_MESSAGE_BODY`          | `false`                     | Includes received text in the logs                                       |
| `LOG_HASH_SECRET`           | empty                       | Keeps the anonymous contact hash stable across restarts                  |
| `LEAD_STORE_DRIVER`         | `file`                      | `file` (NDJSON), `memory` or `postgres`                                  |
| `LEAD_STORE_PATH`           | `data/leads.ndjson`         | Lead file of the `file` driver                                           |
| `DATABASE_URL`              | empty                       | PostgreSQL URL, when `LEAD_STORE_DRIVER=postgres`                        |
| `HTTP_PORT`                 | `3000`                      | Port for `/health`, `/ready`, `/metrics`, the webhook, API and panel     |
| `ADMIN_API_TOKEN`           | empty                       | Turns on the read API and the `/admin` panel (24+ characters)            |
| `METRICS_TOKEN`             | empty                       | Requires this bearer token on `/metrics` (24+ characters)                |
| `MESSAGING_PROVIDER`        | `wwebjs`                    | `wwebjs` (WhatsApp Web, QR code) or `cloud` (Meta's Cloud API)           |
| `RECONNECT_INITIAL_SECONDS` | `5`                         | First wait before reconnecting WhatsApp Web                              |
| `RECONNECT_MAX_SECONDS`     | `60`                        | Longest wait between attempts                                            |
| `PUPPETEER_EXECUTABLE_PATH` | empty                       | Chromium for WhatsApp Web (the image sets it)                            |
| `CLOUD_API_ACCESS_TOKEN`    | empty                       | Graph API token                                                          |
| `CLOUD_API_PHONE_NUMBER_ID` | empty                       | Phone number ID                                                          |
| `CLOUD_API_APP_SECRET`      | empty                       | App Secret, which signs webhooks                                         |
| `CLOUD_API_VERIFY_TOKEN`    | empty                       | String Meta sends when verifying the webhook                             |
| `CLOUD_API_GRAPH_VERSION`   | `v26.0`                     | Graph API version                                                        |
| `CLOUD_API_WEBHOOK_PATH`    | `/webhook`                  | Webhook path                                                             |
| `ANTHROPIC_API_KEY`         | empty                       | Turns on `ai_reply` nodes                                                |
| `AI_MODEL`                  | `claude-opus-5-5`           | Model used by `ai_reply`                                                 |
| `AI_TIMEOUT_SECONDS`        | `20`                        | Longest wait for each AI answer                                          |

`HEALTH_PORT` is still accepted as the old name of `HTTP_PORT`. Every variable is commented in [`.env.example`](.env.example).

### Run on WhatsApp Web

```bash
npm run build
npm start
```

Scan the QR code from WhatsApp's **Linked devices** menu. The session is stored locally between runs.

### Run on the WhatsApp Cloud API

Set `MESSAGING_PROVIDER=cloud` and the credentials below. Messages arrive on a signed webhook and replies go out through the Graph API, with no browser or QR code. The adapter follows Meta's documented webhook and Graph API contracts and its tests drive it end to end over HTTP (signed sample payloads in, Graph API requests checked on the way out), but it has not been run against a production number yet: do a run with Meta's test number before going live.

1. Create an app at [developers.facebook.com/apps](https://developers.facebook.com/apps) with the **Connect with customers through WhatsApp** use case.
2. In **Connect on WhatsApp › API Setup**, click **Generate access token**, note the test number's **Phone number ID** and add your own WhatsApp number as a recipient.
3. Copy the **App Secret** from **App settings › Basic**.
4. Start the bot and expose port 3000 through an HTTPS tunnel (`cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`).
5. In **Connect on WhatsApp › Configuration**, set the **Callback URL** to `https://<your-tunnel>/webhook` and the **Verify token** to `CLOUD_API_VERIFY_TOKEN`, then subscribe to the **messages** field.

```bash
MESSAGING_PROVIDER=cloud
CLOUD_API_ACCESS_TOKEN=...       # from API Setup, or a system user token
CLOUD_API_PHONE_NUMBER_ID=...
CLOUD_API_APP_SECRET=...
CLOUD_API_VERIFY_TOKEN=...       # any string, same as in the dashboard
CLOUD_API_GRAPH_VERSION=v26.0
```

The webhook answers Meta's verification challenge only with the right token, rejects requests whose `X-Hub-Signature-256` does not match (403) and caps bodies at 1 MB (413). It acknowledges before processing, answers 503 before startup and during shutdown so Meta delivers the event again, and drops redelivered events by message id (shared through Redis when `SESSION_DRIVER=redis`, so restarts and extra instances agree). Replies retry 429, 5xx, timeouts and network errors with exponential backoff, honoring Meta's `Retry-After` up to 30 seconds, and each attempt times out after 10 seconds. Secrets are read only from environment variables.

### Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

Compose runs the bot, Redis for sessions and PostgreSQL for leads, with persistent volumes. One HTTP port (3000, `HTTP_PORT`) serves `/health`, `/ready`, `/metrics`, the Cloud API webhook and, with `ADMIN_API_TOKEN`, the admin API and panel. Compose publishes it on `127.0.0.1` only; put a TLS reverse proxy in front to expose the webhook, the panel or `/metrics`.

### Health and shutdown

- `GET /health` tells whether the process is up (liveness); the image healthcheck uses it on `HTTP_PORT`.
- `GET /ready` answers `200` only when the channel is connected and, if the bot uses Redis, Redis is reachable (readiness). Point orchestrators and load balancers at it.
- WhatsApp Web reconnects with exponential backoff up to `RECONNECT_MAX_SECONDS`.
- On `SIGTERM` the bot stops taking webhooks, finishes the messages already queued (up to 8 seconds), then closes the channel, Redis and the database.

### Leads in PostgreSQL

```bash
LEAD_STORE_DRIVER=postgres
DATABASE_URL=postgres://bot:bot@127.0.0.1:5432/bot
```

Leads keep their origin in columns (`id`, `flow_id`, `contact_id`, `created_at`) and the fields each flow collects in a `jsonb` column, so a new flow needs no schema change. The schema lives in numbered SQL files under [`migrations/`](migrations); the bot applies pending ones on startup, each in a transaction, under an advisory lock. Docker Compose already runs Postgres with this driver, so `docker compose up` creates the table with no manual step. The other drivers are `file` (NDJSON, the default) and `memory`.

### Admin API and panel

![Read-only admin panel with recent leads and contacts waiting for a person](docs/admin-panel.png)

Set `ADMIN_API_TOKEN` (24+ characters, e.g. `openssl rand -hex 32`) and open `http://localhost:3000/admin`. The panel shows recent leads and the contacts currently with a human, refreshing every 15 seconds. It reads a read-only API that you can also call directly:

```bash
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" "http://localhost:3000/api/leads?limit=20&flow=pousada-serra-verde"
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" http://localhost:3000/api/handoffs
```

Without the token both routes answer `401`; without `ADMIN_API_TOKEN` they are not mounted at all. The token is compared in constant time, the page runs under a strict hash-based CSP and renders contact data with `textContent`. Conversation history is deliberately not stored ([ADR 0004](docs/adr/0004-read-only-panel-without-conversation-history.md)). Serve it over HTTPS outside localhost.

### Metrics

`GET /metrics` serves Prometheus text format from the same port. Labels never carry phone numbers or message text.

| Metric                                            | Type      | Meaning                                                  |
| ------------------------------------------------- | --------- | -------------------------------------------------------- |
| `whatsapp_bot_messages_received_total`            | counter   | Messages accepted from the channel                       |
| `whatsapp_bot_messages_failed_total`              | counter   | Messages whose processing failed and got the error reply |
| `whatsapp_bot_messages_rate_limited_total`        | counter   | Messages blocked by the per-contact rate limit           |
| `whatsapp_bot_leads_saved_total{flow}`            | counter   | Leads saved, per flow                                    |
| `whatsapp_bot_handoffs_active`                    | gauge     | Contacts with a human, while the bot stays silent        |
| `whatsapp_bot_message_processing_seconds`         | histogram | Time from the per-contact queue to the reply             |
| `whatsapp_bot_process_*`, `whatsapp_bot_nodejs_*` | various   | Node.js process metrics: CPU, memory, event loop lag, GC |

The active handoff gauge reads the session store at scrape time, so it is correct across restarts with Redis. The endpoint is public by default, as Prometheus usually scrapes over an internal network. Set `METRICS_TOKEN` (24+ characters) to require it as a bearer token:

```yaml
scrape_configs:
    - job_name: whatsapp-bot
      authorization:
          credentials: <METRICS_TOKEN>
      static_configs:
          - targets: ['bot:3000']
```

## Customize a conversation

Copy [the default JSON flow](config/flows/default.json) and point `BOT_FLOW_FILE` to it.

```json
{
    "$schema": "../../schemas/flow.schema.json",
    "id": "my-business",
    "initialStep": "menu",
    "triggerWords": ["hello", "menu"],
    "nodes": {
        "menu": {
            "type": "menu",
            "message": "How can I help?",
            "options": { "1": { "next": "name" } }
        },
        "name": {
            "type": "input",
            "message": "What is your name?",
            "field": "name",
            "validator": "non_empty",
            "next": "thanks"
        },
        "thanks": {
            "type": "message",
            "message": "Thanks, {{lead.name}}! We will reply soon."
        }
    }
}
```

Node types: `menu`, `input`, `message`, `handoff`, `save_lead` and `ai_reply`. Give every option of a menu a distinct `label` (up to 24 characters) and the Cloud API shows it as reply buttons (up to 3 options of 20 characters) or a list (up to 10); a tap sends the option key, so typing `1` keeps working, and channels without buttons get the text. If Meta rejects the interactive message, the menu goes out as text. `messages.unsupported` overrides the reply to images, audio and other media. Input validators: `non_empty`, `positive_integer`, `date_br` and `date_after:<field>`. Messages can interpolate collected fields such as `{{lead.name}}`. Unknown node types, unknown validators, missing fields and dangling `next` references are rejected when the flow loads.

The [`$schema`](schemas/flow.schema.json) line gives editors such as VS Code autocompletion, inline docs and validation while you write the flow. A test keeps the schema in step with the loader.

To add keyword commands, see [src/commands](src/commands).

### AI replies

An `ai_reply` node answers free-form questions with Claude, inside the limits you write in `instructions`. It is off until `ANTHROPIC_API_KEY` is set; without a key, or if the API fails, the contact gets `fallbackMessage` and the flow moves on to `next` (or back to the start), so a missing key never breaks a conversation.

```json
"faq": {
    "type": "ai_reply",
    "message": "Ask me anything about check-in, rooms or breakfast.",
    "instructions": "You are the front desk of Pousada Serra Verde. Check-in from 2 pm, check-out until noon. Breakfast 7:30-10:30. For prices, ask the guest to talk to a person.",
    "fallbackMessage": "The assistant is offline. Type *atendente* to reach our team."
}
```

Without `next`, the node keeps answering until the contact types a trigger word; with `next`, it answers once and moves on. Each question is a single, stateless request: only the node's instructions and the question are sent, never the phone number or the chat history. Behind the node is an `AiProvider` port, so another model is one adapter away. Try it with `npm run simulate -- --flow=examples/pousada-ia/flow.json`.

```bash
ANTHROPIC_API_KEY=...        # empty keeps AI off
AI_MODEL=claude-opus-5-5
AI_TIMEOUT_SECONDS=20
```

## Quality

The coverage badge is published by CI from `main`. In CI, with real Redis and PostgreSQL, the build fails below 94% statements, 88% branches, 92% functions or 95% lines. The Redis and PostgreSQL drivers count towards it; without `TEST_REDIS_URL` and `TEST_DATABASE_URL` their integration tests are skipped and the local floor is lower (CI refuses to run without them).

Every pull request runs:

| Job        | Steps                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quality`  | ESLint (`typescript-eslint` strict, type-aware, no `any`), Prettier, `tsc --noEmit`, build, Vitest with coverage, production `npm audit` with no advisories |
| `docker`   | Multi-stage image build, Trivy image scan, then boots the container, probes `/health`, runs the simulator and checks that Compose creates the schema        |
| `security` | CodeQL (`security-extended`) and Gitleaks on pull requests and `main`, plus a full-history scan every Monday                                                |

| Command                    | What it does                              |
| -------------------------- | ----------------------------------------- |
| `npm run build`            | Compiles TypeScript to `dist/`            |
| `npm start`                | Runs the build                            |
| `npm run dev`              | Runs the sources, restarting on save      |
| `npm run simulate`         | Chats with the default flow in a terminal |
| `npm run simulate:pousada` | Runs the guesthouse case                  |
| `npm test`                 | Runs the tests                            |
| `npm run test:coverage`    | Runs the tests and checks coverage        |
| `npm run check`            | Lint, formatting, typecheck and tests     |
| `npm run audit`            | Audits production dependencies            |
| `npm run format`           | Formats the code with Prettier            |

## Scope and limitations

- whatsapp-web.js automates WhatsApp Web unofficially and may break or be restricted. Prefer the Cloud API for anything beyond prototypes, and never use either for spam.
- Leads are personal data. Whatever the driver, they need consent, access control and retention rules; the NDJSON store is for demonstrations only.
- Redis keeps conversation state, webhook deduplication and the rate limit shared across restarts and instances, but WhatsApp Web authentication still lives on a local volume, so the `wwebjs` channel runs as a single instance.
- The Cloud API adapter is verified against Meta's documented payloads, not yet against a live production number.
- On both channels the bot reads texts (and, on the Cloud API, button and list taps) and answers media, locations and contacts with a text-only notice; it does not send media. It only replies inside the 24-hour customer service window opened by the contact, so it needs no message templates; proactive messages (reminders, campaigns) are out of scope.

Delivered phases, decisions and next steps are in the [roadmap (PT-BR)](docs/PLANO-DE-MELHORIAS.md).

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the issues labeled [`good first issue`](https://github.com/ericnacif/template-bot-whatsapp/labels/good%20first%20issue). Security reports go through [SECURITY.md](SECURITY.md).

## License and author

MIT — [LICENSE](LICENSE).

Built by [Eric Nacif](https://github.com/ericnacif), software developer based in Brazil. Read the [case study](docs/portfolio-case.md) ([PT-BR](docs/portfolio-case.pt-BR.md)).

[Portfolio](https://ericnacif.com.br) · [LinkedIn](https://www.linkedin.com/in/eric-nacif/)
