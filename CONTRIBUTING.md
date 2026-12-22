# Contributing

Thanks for taking the time to contribute. This guide covers how to set up the project, the conventions it follows and what a pull request needs before review.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Issues and pull requests can be written in English or Portuguese. The code, comments, commit messages and technical docs are in English; the conversation texts (flows, bot messages, the admin panel) are in Brazilian Portuguese, because the bot serves Brazilian businesses.

## Set up

Requirements: Node.js 26 (see [`.nvmrc`](.nvmrc)) and npm. Docker is optional.

```bash
git clone https://github.com/ericnacif/template-bot-whatsapp.git
cd template-bot-whatsapp
npm ci
cp .env.example .env
npm run simulate        # talk to the bot in the terminal
npm run dev             # run against WhatsApp Web, with auto-reload
```

## Before opening a pull request

```bash
npm run check           # lint, format check, typecheck and tests
npm run test:coverage   # with TEST_REDIS_URL and TEST_DATABASE_URL set, applies the CI thresholds
npm run build
```

The integration suites only read `TEST_REDIS_URL` and `TEST_DATABASE_URL`, never the bot's own variables, and the database name must contain `test`. Each Postgres suite works in a schema of its own, dropped at the end. The Redis suites use databases 10 to 15 with a key prefix of their own and only delete their own keys, so the bot's data in database 0 is never touched. To start disposable databases from the same images as Compose, run `docker compose -f docker-compose.yml -f .github/compose.ci.yml up -d --wait redis postgres`. For example:

```bash
TEST_REDIS_URL=redis://127.0.0.1:6379 \
TEST_DATABASE_URL=postgres://bot:bot@127.0.0.1:5432/bot_test \
npm run test:coverage
```

In CI the run fails if either variable is missing, so the integration tests can never be skipped silently.

CI runs the same steps, plus a production dependency audit, CodeQL and Gitleaks, and a Docker build that Trivy scans and CI boots to probe `/health`, start Chromium, run the demo and bring up Compose with `.env.example` until the QR code appears.

## Conventions

- **TypeScript strict.** No explicit `any`; prefer `unknown` plus narrowing. Imports use the `.ts` extension. `enum`, `namespace` and constructor parameter properties are not allowed (`erasableSyntaxOnly`).
- **Tests next to behavior.** Every change in `src/` comes with a test in `tests/`. Use `FakeProvider` (`tests/fakeProvider.ts`) to drive the bot and `makeMessage` (`tests/helpers.ts`) for incoming messages. Tests never call real external APIs.
- **Privacy.** Never log phone numbers or message bodies. Use `anonymizeUserId` for correlation.
- **Configuration.** New settings are read in `loadConfig` (`src/config.ts`), which only the composition root calls; modules receive settings as arguments. They are documented in `.env.example` and in the configuration tables of both READMEs. Secrets come only from environment variables.
- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`). A Husky hook runs commitlint locally.
- **Architecture decisions** that change how the code is organized get a short ADR in [`docs/adr/`](docs/adr/README.md).

## Common changes

- **A new keyword command:** add a handler in `src/commands/` and register it in `src/commands/index.ts`.
- **A new flow node type:** add it to the union in `src/flows/types.ts`, validate it in `src/config/flowLoader.ts` and handle it in `src/flows/configurableFlow.ts`. The compiler points to every place that needs a case.
- **A new channel:** implement `MessagingProvider` (`src/messaging/provider.ts`) and register it in `src/messaging/index.ts`. See [ADR 0002](docs/adr/0002-messaging-port-with-two-providers.md).

## Reporting bugs and security issues

Open a bug report with the steps to reproduce. For vulnerabilities, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
