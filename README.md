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

The fictional Pousada Serra Verde shows a complete customer journey: browse rooms, request a booking, validate dates, save the lead and hand the chat over to a person. The conversation is in Portuguese, like the bot's default texts.

Type `oi`, then `2`, and follow the prompts. Type `falar com atendente` for the handoff and `/sair` to quit. The same demo runs from source:

```bash
npm ci
npm run simulate:pousada
```

- [Watch the 33-second video](docs/demo-pousada.mp4)
- [Read the full case study](docs/portfolio-case.md)

The GIF, video and still are drawn from the simulator's real output by [`scripts/generate-demo-assets.py`](scripts/generate-demo-assets.py), so they always match the flow.

## Highlights

- **Two channels, one bot.** A `MessagingProvider` port with adapters for the WhatsApp Cloud API (signed webhook, Graph API with retries, reply buttons and lists) and whatsapp-web.js (QR code and reconnection with backoff).
- **Conversations as data.** Flows are JSON with a published JSON Schema for editor autocompletion, validated at load time into a typed discriminated union. A broken flow fails on startup, not in the middle of a chat.
- **Safe by default.** Per-contact ordered queue, rate limiting, HMAC-checked webhooks and anonymized logs that never include phone numbers, nor message bodies unless you opt in. CodeQL, Gitleaks, Trivy and a clean production `npm audit` in CI.
- **Scales out.** With Redis, sessions, webhook deduplication and the rate limit are shared, and a per-contact lock keeps two instances from handling the same contact at once. Several instances can run behind a load balancer on the Cloud API.
- **Operable.** `/health`, `/ready`, Prometheus `/metrics`, a token-protected panel, a shutdown that finishes in-flight messages, and a multi-arch image without npm that CI scans, boots and probes.
- **Tested.** Vitest suites over the bot pipeline, both channel adapters, the flow engine, the HTTP layer, the panel page and the AI adapter, plus integration tests against real Redis and PostgreSQL in CI, with coverage thresholds that fail the build.

The project is at version 4.0.0. It is a portfolio project and a technical base for prototypes and controlled automations. The `cloud` channel uses Meta's official API; the `wwebjs` channel uses `whatsapp-web.js`, an unofficial library, suitable only for tests and prototypes. AI is optional and stays off without `ANTHROPIC_API_KEY`.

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
    index.ts        Composition root: environment, channel, Redis and HTTP
    bot.ts          createBot(): filter → rate limit → per-contact queue → router
    lifecycle.ts    Shutdown sequence, with a deadline
    config.ts       loadConfig(env): typed configuration
    messaging/      MessagingProvider port, Cloud API and whatsapp-web.js adapters, deduplication
    flows/          Router, flow engine and the typed flow schema
    config/         Flow loading and validation
    commands/       Keyword command registry
    domain/         Message, session, lead and store contracts
    database/       SQL migration runner
    http/           /health, /ready, bearer-token auth, the admin API and panel
    ai/             AiProvider port and the Claude adapter
    knowledge/      Retriever port, Markdown splitting, BM25 search and its evaluation
    observability/  Prometheus metrics
    middlewares/    Structured logging and rate limiting
    utils/          Sessions, the Redis connection, queues, contact lock, leads, validators and templates
config/flows/       Default JSON conversation
schemas/            JSON Schema for flows
examples/           Guesthouse demo (pousada) and AI FAQ with a knowledge base (pousada-ia)
scripts/            Terminal simulator, search evaluation and demo asset generation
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
| `REDIS_KEY_PREFIX`          | empty                       | Prefix for every key, so several bots can share one Redis                |
| `RATE_LIMIT_WINDOW_SECONDS` | `10`                        | Rate limit window                                                        |
| `RATE_LIMIT_MAX_MESSAGES`   | `5`                         | Messages a contact may send per window                                   |
| `LOG_LEVEL`                 | `info`                      | `error`, `warn`, `info` or `debug`                                       |
| `LOG_MESSAGE_BODY`          | `false`                     | Includes received text in the logs                                       |
| `LOG_HASH_SECRET`           | empty (random)              | Keeps the anonymous contact hash stable across restarts and instances    |
| `LEAD_STORE_DRIVER`         | `file`                      | `file` (NDJSON), `memory` or `postgres`                                  |
| `LEAD_STORE_PATH`           | `data/leads.ndjson`         | Lead file of the `file` driver                                           |
| `DATABASE_URL`              | empty                       | PostgreSQL URL, when `LEAD_STORE_DRIVER=postgres`                        |
| `POSTGRES_PASSWORD`         | `bot`                       | Password of the Compose Postgres (change it anywhere but your laptop)    |
| `HTTP_PORT`                 | `3000`                      | Port for `/health`, `/ready`, `/metrics`, the webhook, API and panel     |
| `HTTP_HOST`                 | `0.0.0.0`                   | Interface of the HTTP server (`::` for IPv6)                             |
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
| `CLOUD_API_WEBHOOK_PATH`    | `/webhook`                  | Webhook path, starting with `/` and not one of the bot's own routes      |
| `ANTHROPIC_API_KEY`         | empty                       | Turns on `ai_reply` nodes                                                |
| `AI_MODEL`                  | `claude-opus-5-5`           | Model used by `ai_reply`                                                 |
| `AI_TIMEOUT_SECONDS`        | `20`                        | Longest wait for each AI answer, retry included                          |

Without `LOG_HASH_SECRET`, each process picks a random secret, so a contact's hash changes on every restart. `HEALTH_PORT` is still accepted as the old name of `HTTP_PORT`. Every variable is commented in [`.env.example`](.env.example).

### Run on WhatsApp Web

```bash
npm run build
npm start
```

On your phone, open WhatsApp › **Linked devices** › **Link a device** and scan the QR code shown in the terminal. The session is saved locally, so you only scan once.

### Run on the WhatsApp Cloud API

With `MESSAGING_PROVIDER=cloud`, the bot receives messages on a webhook and replies through the Graph API, with no browser or QR code. The same JSON flow works on both channels. The adapter follows Meta's documented contracts and the tests drive it end to end over HTTP (signed sample payloads in, checked Graph API requests out), but it has not yet run against a production number: try it with Meta's test number before going live.

1. At [developers.facebook.com/apps](https://developers.facebook.com/apps), click **Create App** and pick the **Connect with customers through WhatsApp** use case.
2. In **Connect on WhatsApp › API Setup**, click **Generate access token**. Note the token and the test number's **Phone number ID**, and add your own WhatsApp number as a recipient.
3. In **App settings › Basic**, copy the **App Secret**. It signs every webhook event.
4. Start the bot with the variables below and expose port 3000 through an HTTPS tunnel (`cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`).
5. In **Connect on WhatsApp › Configuration**, set the **Callback URL** (`https://<your-tunnel>/webhook`) and a **Verify token** equal to `CLOUD_API_VERIFY_TOKEN`. Click **Verify and save** and subscribe to the **messages** field.
6. Send "oi" from your WhatsApp to the test number.

```bash
MESSAGING_PROVIDER=cloud
CLOUD_API_ACCESS_TOKEN=...        # token from API Setup (or a system user)
CLOUD_API_PHONE_NUMBER_ID=...     # Phone number ID of the test number
CLOUD_API_APP_SECRET=...          # App settings › Basic › App Secret
CLOUD_API_VERIFY_TOKEN=...        # any string, the same one entered in the dashboard
CLOUD_API_GRAPH_VERSION=v26.0
```

The token generated in API Setup expires after about 24 hours. For continuous use, create a **system user** token in **Business Settings › System users**.

Webhook security and delivery:

- `GET /webhook` only answers the challenge when `hub.mode` is `subscribe` and `hub.verify_token` matches.
- `POST /webhook` checks `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the App Secret) in constant time and answers 403 on mismatch. A request without a well-formed signature is refused before its body is read. Bodies over 3 MB (Meta's maximum) get 413, and past 24 MB of bodies being read at once new ones get 503, which Meta retries.
- The bot answers 200 before processing, so Meta does not resend the event. Before startup and during shutdown it answers 503, and Meta delivers the event again later.
- Only messages sent to the configured `CLOUD_API_PHONE_NUMBER_ID` are handled; events for other numbers of the same app are ignored.
- Redelivered events are dropped by message id for 24 hours. With `SESSION_DRIVER=redis`, that record lives in Redis and holds across restarts and instances.
- Graph API replies are retried on 429, 5xx, Meta's rate-limit codes (4, 80007, 130429 and 131056, which come with HTTP 400), timeouts and network errors, with exponential backoff and honoring Meta's `Retry-After` (up to 30 seconds). Each reply gets up to 3 attempts, and each attempt times out after 10 seconds. A menu goes out again as plain text only when Meta refuses its format (codes 100, 131008 and 131009). The codes follow Meta's [error reference](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes) and were not tested against a live number.
- Texts over 4096 characters (Meta's limit) go out as several messages, split at line breaks or words.
- Messages Meta could not deliver (status `failed`) are logged with Meta's error code, without phone number or text.

### Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

Compose runs the bot, Redis (sessions) and PostgreSQL (leads), with persistent volumes and images pinned by digest. Port 3000 is published on `127.0.0.1` only; put a TLS reverse proxy in front to expose the webhook, the panel or `/metrics`. The bot runs with no Linux capabilities, `no-new-privileges` and limits on memory (1 GB) and processes. Set `POSTGRES_PASSWORD` in `.env` before running on a server; without it the password is `bot`. On the first WhatsApp Web run, scan the QR code shown in the terminal.

On every release, the [`release.yml`](.github/workflows/release.yml) workflow runs the full CI, builds the image for `linux/amd64` and `linux/arm64`, scans both with Trivy, runs the demo on both and only then publishes to GitHub Container Registry, with a build provenance attestation and an SBOM. Tags follow the release (`4.0.0`, `4.0`, `4`) plus `sha-<commit>`, and `latest` only moves on a stable release. Inside the image, `demo` opens the guesthouse flow and `simulate` the default one; `tini` runs as PID 1 and reaps Chromium's processes.

## Customize a conversation

Copy the [default flow](config/flows/default.json), change messages and transitions, and point `BOT_FLOW_FILE` to the new file.

```json
{
    "$schema": "../../schemas/flow.schema.json",
    "id": "my-business",
    "initialStep": "menu",
    "triggerWords": ["hi", "menu"],
    "nodes": {
        "menu": {
            "type": "menu",
            "message": "How can I help?",
            "options": { "1": { "next": "name", "label": "Leave my contact" } }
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

The engine keeps one session per contact and walks the flow's nodes:

```mermaid
flowchart TD
    A[Message received] --> B{Command?}
    B -->|Yes| C[Run the command]
    B -->|No| D[Load session and node]
    D --> E{Node type}
    E -->|menu| F[Pick the next node]
    E -->|input| G[Validate and store the field]
    E -->|message| M[Send the text and move on]
    E -->|handoff| H[Pause automation]
    E -->|save_lead| I[Save the lead]
    E -->|ai_reply| J[Answer with AI]
```

Node types: `menu`, `input`, `message`, `handoff`, `save_lead` and `ai_reply`. `message` and `save_lead` nodes with a `next` send their text and show the next node right away. When every option of a menu has a `label` (up to 24 characters, no repeats), the Cloud API shows the menu as reply buttons (up to 3 options of 20 characters) or a list (up to 10). A tap sends the option's key, so typing `1` keeps working, and channels without buttons get the text. If Meta refuses the interactive message for its format, the menu goes out as text. Buttons follow the options in ascending order, with `0` (usually "back") last. Answers, trigger words and keywords are compared ignoring case, extra spaces and Unicode form, so `Sim` picks the option `sim`. To change the answer to images, audio and other media, set `messages.unsupported`. Input validators:

| Validator            | Accepts                                                 |
| -------------------- | ------------------------------------------------------- |
| `non_empty`          | Any text (the default)                                  |
| `positive_integer`   | A whole number from 1 to 9999                           |
| `max:<n>`            | A whole number from 1 to `n`, such as `max:20`          |
| `date_br`            | A real date in DD/MM/YYYY format                        |
| `future_date_br`     | A date from today on, by the calendar in Brasília       |
| `email`              | An address with one `@` and a dotted domain             |
| `phone_br`           | A Brazilian number with 10 or 11 digits, `+55` optional |
| `date_after:<field>` | A date after the one stored in another lead field       |

Messages can use the collected fields, such as `{{lead.name}}`. The loader refuses: unknown types and validators, unknown keys (a `nxt` instead of `next`), missing required fields, a `next` pointing to a node that does not exist, the id `idle` (and `human_handoff` outside a `handoff` node), lead fields the bot sets itself (`id`, `flowId`, `contactId`, `createdAt`), field names other than letters without accents, digits and `_` (a placeholder could not read them), blank texts (Meta refuses empty messages), two menu options that differ only in case or spaces, `date_after:<field>` without another input that stores a date in that field, a loop of `message` and `save_lead` nodes, `handoff.keywords` without `handoff.node` and a `handoff.node` that is not a `handoff` node. At runtime, a chain of more than 10 nodes without waiting for the contact (possible through an `ai_reply` with the AI off) is stopped.

The [`$schema`](schemas/flow.schema.json) line gives VS Code and other editors autocompletion, field docs and validation as you type. A test keeps the schema aligned with the loader on every rule JSON Schema can express; references between nodes and fields are checked by the loader only.

### Add a keyword command

Create `src/commands/myCommand.ts`:

```ts
import type { Command } from './index.ts';

export const myCommand: Command = (message) => message.reply('Reply from my command!');
```

And register it in `src/commands/index.ts`:

```ts
import { myCommand } from './myCommand.ts';

export const commands: Readonly<Record<string, Command>> = {
    ping: pingCommand,
    'my-keyword': myCommand,
};
```

The router resolves the command on its own, with no change to `router.ts`. During a human handoff, commands do not answer: the bot stays silent until the handoff ends.

### AI replies

The `ai_reply` node answers free-form questions with Claude, within the limits written in `instructions`. It stays off until `ANTHROPIC_API_KEY` is set. Without the key, or if the API fails, the contact gets the `fallbackMessage` and the flow moves to `next`; without a `next`, the conversation ends and starts again when the contact sends a trigger word. A missing key never breaks the conversation.

```json
"faq": {
    "type": "ai_reply",
    "message": "Ask away! I can answer about schedules, rooms and breakfast.",
    "instructions": "You are the front desk of Pousada Serra Verde. Check-in from 2 pm, check-out by noon. Breakfast from 7:30 to 10:30. For prices, ask the guest to talk to a person.",
    "fallbackMessage": "The assistant is unavailable. Type *atendente* to talk to the team."
}
```

Without `next`, the node keeps answering until the contact types a trigger word; with `next`, it answers once and moves on. Each question is an independent call: only the node's instructions, the passages found for the question and the question itself are sent, never the phone number or the history. Answers are short (up to 800 tokens) and, when the model does not know, it suggests the flow's own handoff keyword, or none if the flow has no handoff. Behind the node sits an `AiProvider` port, so switching models means writing another adapter. Try it with `npm run simulate -- --flow=examples/pousada-ia/flow.json`.

#### Answers from a knowledge base (RAG)

`knowledge` points to a Markdown file or folder, relative to the flow file, so the facts live in documents anyone can edit instead of inside the prompt:

```json
"instructions": "You are the front desk of Pousada Serra Verde. For prices, ask the guest to talk to a person.",
"knowledge": "knowledge"
```

On startup the bot splits each document into sections by heading and indexes them in memory. For each question it sends the model the 3 best sections; when none matches, it tells the model so, and the model suggests a person. A missing or empty folder stops the bot on startup. The search is BM25 over Portuguese text (accents, plurals and hyphens are ignored), with no API key or extra service, behind a `Retriever` port. It does not know synonyms: write the documents with the words customers use.

`npm run eval` measures whether the right section reaches the model, with the questions in [`evals.json`](examples/pousada-ia/evals.json):

| Questions                                     | Right section first | In the 3 sent |
| --------------------------------------------- | ------------------- | ------------- |
| 24 used to improve the texts (`cases`)        | 87.5%               | 95.8%         |
| 14 never used to improve anything (`heldOut`) | 78.6%               | 78.6%         |

The second line is the one to expect from real questions; its misses are synonyms ("garagem" for "estacionamento"). `npm run eval -- --answers` also asks the model and checks each answer for the expected facts; it needs `ANTHROPIC_API_KEY` and is billed. [ADR 0005](docs/adr/0005-bm25-search-for-the-knowledge-base.md) explains the choice and when to move to embeddings.

## Human handoff and leads

The `handoff` node pauses automatic replies for the configured time, including the rate-limit notice and a repeated handoff keyword, which neither answers nor extends the deadline; any trigger word (`triggerWords`) turns the bot back on earlier. The contact's session lasts at least until the handoff ends, even if `SESSION_TTL_MINUTES` is shorter. The `save_lead` node stores the collected fields in the chosen driver.

### Leads in PostgreSQL

```bash
LEAD_STORE_DRIVER=postgres
DATABASE_URL=postgres://bot:bot@127.0.0.1:5432/bot
```

Where a lead came from lives in columns (`id`, `flow_id`, `contact_id`, `created_at`) and the fields the flow collected in a `jsonb` column, so a new flow needs no schema change. The schema lives in numbered SQL files in [`migrations/`](migrations): the bot applies the pending ones on startup, each in a transaction and under an advisory lock. Docker Compose already runs Postgres with this driver, so `docker compose up` creates the table with no manual step. Connection, query and idle connections have timeouts (5 s, 10 s and 30 s), so a database that is down never holds a contact's queue. The other drivers are `file` (NDJSON, the default, written with 0600 permissions; broken lines are skipped and counted in the log) and `memory`. The simulator never writes to the real store: its leads stay in memory.

### Admin API and panel

![Admin panel with recent leads and contacts in human handoff](docs/admin-panel.png)

Set `ADMIN_API_TOKEN` (24 characters or more, for example `openssl rand -hex 32`) and open `http://localhost:3000/admin`. The panel shows recent leads and the contacts in human handoff, refreshing every 15 seconds. It reads from a read-only API that you can also call directly:

```bash
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" "http://localhost:3000/api/leads?limit=20&flow=pousada-serra-verde"
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" http://localhost:3000/api/handoffs
```

Without the token the routes answer `401`; without `ADMIN_API_TOKEN` they do not exist. Contacts WhatsApp identifies by `@lid` (with no visible number) are shown as such, not as a fake phone number. The token is compared in constant time, the page runs under a hash-based CSP and builds the data with `textContent`. Conversation history is not stored, by design ([ADR 0004](docs/adr/0004-read-only-panel-without-conversation-history.md)). Outside localhost, serve it over HTTPS.

## Operations

### Health and shutdown

- `GET /health` tells whether the process is up (liveness). The image healthcheck uses it on `HTTP_PORT`.
- `GET /ready` answers `200` only when the channel is connected and, if the bot uses Redis, Redis answers (readiness). Orchestrators and load balancers should send traffic based on it.
- On WhatsApp Web, after a disconnect, the client closes the old browser and connects again with increasing waits, up to the configured limit.
- If the HTTP port cannot be opened (for example, it is in use), the process exits with code 1 so the orchestrator restarts it.
- On shutdown (`SIGTERM`), the bot stops taking webhooks (on WhatsApp Web, new messages), finishes the messages it already accepted, including acknowledged webhooks not yet queued (up to 8 seconds), and only then closes the channel, Redis and the database. Slow HTTP connections are cut after 5 seconds and the whole shutdown has a 15-second deadline; if a step fails or the deadline passes, the exit code is 1.

### Metrics

`GET /metrics` answers in Prometheus format on the same port. No label carries a phone number or message text.

| Metric                                            | Type      | What it measures                                         |
| ------------------------------------------------- | --------- | -------------------------------------------------------- |
| `whatsapp_bot_messages_received_total`            | counter   | Messages received from the channel, blocked ones too     |
| `whatsapp_bot_messages_failed_total`              | counter   | Messages that failed and got the error reply             |
| `whatsapp_bot_messages_rate_limited_total`        | counter   | Messages blocked by the rate limit                       |
| `whatsapp_bot_leads_saved_total{flow}`            | counter   | Leads saved, per flow                                    |
| `whatsapp_bot_handoffs_active`                    | gauge     | Contacts in human handoff, with the bot silent           |
| `whatsapp_bot_message_processing_seconds`         | histogram | Processing time, from the per-contact queue to the reply |
| `whatsapp_bot_process_*`, `whatsapp_bot_nodejs_*` | various   | Node process metrics: CPU, memory, event loop and GC     |

The handoff gauge reads the session store at scrape time, so it stays right after a restart with Redis. By default the endpoint is public, since Prometheus usually scrapes on an internal network. To require a token, set `METRICS_TOKEN` (24+ characters):

```yaml
scrape_configs:
    - job_name: whatsapp-bot
      authorization:
          credentials: <METRICS_TOKEN>
      static_configs:
          - targets: ['bot:3000']
```

## Quality

The coverage badge is published by CI from `main`. In CI, with real Redis and PostgreSQL, the build fails below 95% statements, 90% branches, 94% functions or 97% lines. The Redis and PostgreSQL drivers count towards it; without `TEST_REDIS_URL` and `TEST_DATABASE_URL` their integration tests are skipped and the local floor is lower (CI refuses to run without them).

Every pull request runs:

| Job        | Steps                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quality`  | ESLint (`typescript-eslint` strict, type-aware, no `any`), Prettier, `tsc --noEmit`, build, Vitest with coverage, production `npm audit` with no advisories |
| `docker`   | Multi-stage image build, Trivy image scan, then boots the container, probes `/health`, runs the simulator and checks that Compose creates the schema        |
| `security` | CodeQL and Gitleaks on pull requests and `main`; every Monday, a production `npm audit` and a Trivy scan of the published image                             |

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

- whatsapp-web.js automates WhatsApp Web unofficially and may break or be restricted. Prefer the Cloud API for anything beyond prototypes, and never use either for spam or against the [WhatsApp Terms of Service](https://www.whatsapp.com/legal/terms-of-service).
- Leads are personal data. Whatever the driver, they need consent, access control and retention rules; the NDJSON store is for demonstrations only.
- Redis keeps conversation state, webhook deduplication, the rate limit and a per-contact lock shared across restarts and instances, but WhatsApp Web authentication still lives on a local volume, so the `wwebjs` channel runs as a single instance.
- The Cloud API adapter is verified against Meta's documented payloads, not yet against a live production number.
- Message bodies are not logged by default. Turn on `LOG_MESSAGE_BODY` only with a defined purpose and retention policy.
- On both channels the bot reads texts (and, on the Cloud API, button and list taps) and answers media, locations and contacts with a text-only notice; it does not send media. It only replies inside the 24-hour customer service window opened by the contact, so it needs no message templates; proactive messages (reminders, campaigns) are out of scope.

Delivered phases, decisions and next steps are in the [roadmap (PT-BR)](docs/PLANO-DE-MELHORIAS.md).

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), the [code of conduct](CODE_OF_CONDUCT.md) and the issues labeled [`good first issue`](https://github.com/ericnacif/template-bot-whatsapp/labels/good%20first%20issue). Security reports go through [SECURITY.md](SECURITY.md).

## License and author

MIT — [LICENSE](LICENSE).

Built by [Eric Nacif](https://github.com/ericnacif), software developer based in Brazil. Read the [case study](docs/portfolio-case.md) ([PT-BR](docs/portfolio-case.pt-BR.md)).

[Portfolio](https://ericnacif.com.br) · [LinkedIn](https://www.linkedin.com/in/eric-nacif/)
