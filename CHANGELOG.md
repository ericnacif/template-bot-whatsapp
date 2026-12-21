# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

Versions without a link were built in sequence and published together with the next tagged release, so they have no tag of their own.

## [3.0.0] - 2026-12-21

### Breaking

- Inside the Docker image, `npm run simulate:pousada` became `demo` and `npm run simulate` became `simulate` (the runtime image no longer ships npm), e.g. `docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp demo`.
- Modules no longer import a `config` singleton: `loadConfig(env)` builds the configuration in the composition root and `createBot`, `createProvider`, `createSessionStore` and `createLeadStore` receive it as an argument.
- `RateLimiter` is an interface with `consume(userId)`, which resolves to `allowed`, `limited` or `still_limited`; the in-memory class is now `InMemoryRateLimiter`.
- `RedisSessionStore` takes `{ connection }` (a shared client) or `{ url }`, plus `ttlMs`.
- `MIN_TOKEN_LENGTH` moved from `http/adminApi.ts` to `http/bearerAuth.ts`.
- Messages the bot cannot read, which used to be ignored, now get a reply (see below).

### Added

- Graph API replies retry 429, 5xx, timeouts and network errors with exponential backoff and jitter, honor `Retry-After` up to 30 seconds (and give up past that), and time out after 10 seconds per attempt.
- With `SESSION_DRIVER=redis`, Cloud API webhook deduplication lives in Redis (`SET NX EX`), so restarts and parallel instances do not answer the same message twice. Sessions, deduplication and the rate limit share one Redis client.
- With `SESSION_DRIVER=redis`, the per-contact rate limit is a sliding window in a Redis sorted set, shared by every instance and timed by Redis's own clock. A contact over the limit gets one notice per burst.
- Cloud API menus as reply buttons (up to 3 options) or lists (up to 10) when every option has a `label`; taps on buttons, list rows and template quick replies arrive as the option key (closes #31). If Meta rejects the interactive message, the menu is sent as text.
- Images, audio, locations and other messages the bot cannot read get a text-only notice (`messages.unsupported` in the flow) instead of silence, on both channels, and the conversation stays where it was.
- `METRICS_TOKEN` (optional, 24+ characters) makes `/metrics` require a bearer token.
- JSON Schema for flows (`schemas/flow.schema.json`), referenced by every bundled flow through `$schema`, for autocompletion and validation in the editor. A test keeps it in step with the loader.
- `/ready` also reports Redis, and is not ready while Redis is unreachable.

### Fixed

- With Redis unreachable, commands fail at once instead of waiting forever, so deduplication and rate limiting let messages through as intended and shutdown no longer hangs.
- Webhooks answer 503 before startup and during shutdown, so Meta delivers the event again instead of it being acknowledged and dropped.
- Shutdown closes the HTTP server, finishes the queued messages (up to 8 seconds), then closes the channel and the stores.
- Typing a property name such as `constructor` at a menu is an invalid option, not an error.
- The loader rejects repeated or padded option labels and blank menu messages, which Meta would refuse.
- `HTTP_PORT` ignores a leftover `HEALTH_PORT` and rejects ports above 65535. The image healthcheck follows `HTTP_PORT`.

### Security

- `npm audit --omit=dev` is clean: Puppeteer is overridden to 26 under whatsapp-web.js (dropping `extract-zip`, `proxy-agent` and `basic-ftp`), and `unzipper` and `glob` to fixed versions. CI now fails on any production advisory. A small shim restores the `browser.isConnected()` that whatsapp-web.js still calls.
- New `security` workflow: CodeQL (`security-extended`) and Gitleaks on pull requests and `main`, plus a full-history scan every Monday or on demand. CI and the release workflow scan the image with Trivy, and a release pushes nothing that fails. Third-party actions are pinned to commits and Dependabot also updates base images.
- The runtime image no longer ships npm or corepack, which the bot never uses and whose bundled `tar` carried high CVEs.
- `ADMIN_API_TOKEN` and `METRICS_TOKEN` are compared byte for byte in constant time, with no hash in between.
- Docker Compose publishes the bot's port on `127.0.0.1` only.

### Changed

- Code comments, error messages, metric descriptions, configuration files and this changelog are in English. Conversation texts (flows, bot messages, the admin panel) stay in Brazilian Portuguese.
- The coverage badge is published by CI from `main` instead of being typed into the README. Coverage now counts the database drivers, with thresholds close to the measured values.
- The improvement plan became a public roadmap (`docs/PLANO-DE-MELHORIAS.md`).

## [2.5.0] - 2026-12-21

### Added

- Token-protected read API (`ADMIN_API_TOKEN`): `GET /api/leads` (limit and flow filter) and `GET /api/handoffs`. The token is compared in constant time; without it the routes do not exist.
- Web panel at `/admin`, with no dependencies or build step: recent leads and contacts with a person, refreshed every 15 s, under a strict hash-based CSP, in light and dark themes.
- ADR 0004: a read-only panel without conversation history.
- Integration test of the API reading leads from PostgreSQL.

## 2.4.0 - 2026-12-21

### Added

- `ai_reply` node: answers free-form questions with Claude, within the node's `instructions`. Without `ANTHROPIC_API_KEY`, or when the API fails, it sends `fallbackMessage` and moves to `next` without breaking the conversation.
- `AiProvider` port and `ClaudeAiProvider` adapter (`@anthropic-ai/sdk`), with low effort, a configurable timeout and a server-side fallback when the model refuses.
- `ANTHROPIC_API_KEY`, `AI_MODEL` and `AI_TIMEOUT_SECONDS`, and the `examples/pousada-ia/flow.json` example.

## 2.3.0 - 2026-12-21

### Added

- `LEAD_STORE_DRIVER=postgres` (`DATABASE_URL`): fixed columns for where the lead came from and `jsonb` for each flow's fields.
- Versioned SQL migrations in `migrations/`, applied on startup, each in a transaction and under an advisory lock.
- `LeadStore.list({ limit, flowId })` in every driver, and `init`/`close` hooks called when the bot starts and stops.
- Postgres in Docker Compose, with the table created without a manual step; CI checks this and runs the integration tests against a Postgres service.
- ADR 0003: PostgreSQL leads with jsonb and SQL migrations.

## 2.2.0 - 2026-12-21

### Added

- `GET /metrics` in Prometheus format: messages received, failed and rate limited, leads saved per flow, active human handoffs, a processing time histogram and Node.js process metrics.
- `SessionStore.activeHandoffs(now)` lists contacts with a person. In Redis, a sorted set keeps them so they can be listed and counted without scanning keys.
- Integration test of the Redis driver, with a Redis service in CI.

## 2.1.0 - 2026-12-21

### Added

- Docker image published to GitHub Container Registry on every release (`ghcr.io/ericnacif/template-bot-whatsapp`), for `linux/amd64` and `linux/arm64`, with build provenance attestation and SBOM.
- One-command demo: `docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp npm run simulate:pousada`.
- The CI `docker` job also runs the simulator inside the image.

### Changed

- The `Dockerfile` build stage runs on the builder's platform, so the arm64 image never compiles TypeScript under emulation.
- In the image, `npm run simulate` and `npm run simulate:pousada` run the compiled simulator in `dist/`.

## 2.0.0 - 2026-12-21

Major version: the project moved to TypeScript (ES modules), `npm start` now runs the build in `dist/` and some variables changed.

### Added

- Adapter for the official **WhatsApp Cloud API**: webhook with `GET` verification, `X-Hub-Signature-256` checked in constant time, a 1 MB limit, dropping of redelivered events and replies through the Graph API (v26.0).
- `MessagingProvider` port and `MESSAGING_PROVIDER=wwebjs|cloud` to pick the channel.
- `createBot(provider, deps)`: filter, rate limit, per-contact queue, router and error reply, with dependencies built by factories.
- Full flow validation on load: node types, validators, input `field` and `next`, references and the type of every field.
- ADRs in `docs/adr/`, `CONTRIBUTING.md`, issue and PR templates, and the portfolio case study in English.
- Typecheck and build job in CI, and a `/health` test on the Docker image.

### Changed

- All code and tests in **strict TypeScript**, with type-aware `typescript-eslint` and `any` forbidden. The flow is a union discriminated by `type`.
- Node.js 26 LTS (supported until April 2029) in CI, `.nvmrc`, Docker and `engines`.
- Multi-stage `Dockerfile`: the runtime image carries only `dist/`, the flows and production dependencies.
- `npm run dev` and the simulator run TypeScript directly on Node; `npm run build` compiles to `dist/` and `npm start` runs the build.
- `HTTP_PORT` replaces `HEALTH_PORT` (the old name is still accepted). One server serves `/health`, `/ready` and the webhook; `/ready` reports the provider.
- The group and status filter moved into the WhatsApp Web adapter.
- Dependencies: redis 6, dotenv 18, ESLint 10, Vitest 5, commitlint 21.
- CI coverage thresholds raised to 90/80/90/90 (statements, branches, functions, lines).

### Removed

- The commented-out `src/flows/iaFlow.js`, the `config.ai` keys and the AI variables. AI came back as a flow step in 2.4.0.
- `HEALTH_ENABLED`: the HTTP server always starts, because the webhook depends on it.
- Conversation texts duplicated in `messages.ts`.

## [1.2.0] - 2026-09-15

### Added

- Declarative conversation engine configured by JSON.
- Fictional guesthouse case with a GIF, PNG and video demo.
- Lead capture in memory or in an NDJSON file.
- Bot pause for handing the chat over to a person.
- `/health` and `/ready` endpoints and reconnection with progressive backoff.
- Docker Compose with Redis and persistent volumes.
- Coverage report with minimum thresholds in CI.

### Changed

- The default flow uses the same configurable engine as the case.
- The simulator accepts a flow file.
- The documentation separates the portfolio version from the commercial roadmap.

## 1.1.0 - 2026-09-15

### Added

- Per-user queue to keep messages in order.
- Anonymized identifiers in logs.
- Strict validation of environment variables.
- Tests for the queue, filters, privacy and configuration.
- Dependabot and a Docker check in CI.
- License and security policy files.

### Changed

- Docker runs as an unprivileged user and without development dependencies.
- Direct dependencies updated to the latest compatible versions.
- Documentation repositioned as a boilerplate, with explicit limitations.

### Removed

- WhatsApp Web cache committed by mistake.

## [1.0.0] - 2026-03-23

First public template: a WhatsApp Web bot in JavaScript with a menu router, a keyword command and AI integration examples.

[3.0.0]: https://github.com/ericnacif/template-bot-whatsapp/compare/v2.5.0...v3.0.0
[2.5.0]: https://github.com/ericnacif/template-bot-whatsapp/compare/v1.2.0...v2.5.0
[1.2.0]: https://github.com/ericnacif/template-bot-whatsapp/compare/v1.0.0...v1.2.0
[1.0.0]: https://github.com/ericnacif/template-bot-whatsapp/releases/tag/v1.0.0
