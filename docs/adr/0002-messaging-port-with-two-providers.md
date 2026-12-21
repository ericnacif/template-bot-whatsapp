# ADR 0002 — A messaging port with two providers

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

The bot started on whatsapp-web.js, which drives WhatsApp Web through a headless Chromium. It is quick to try (scan a QR code) but unofficial: it can break when WhatsApp changes, and it is not acceptable for most businesses. Meta's WhatsApp Cloud API is the supported path, but it needs a developer account, a public HTTPS webhook and access tokens.

`index.js` mixed the channel (client events, QR code, reconnect) with the bot pipeline (filters, rate limit, queue, router) and created sessions, leads and the active flow as import-time singletons. None of it was testable without a browser.

## Decision

1. Define a **`MessagingProvider` port**: `onMessage(handler)`, `start()`, `stop()`, `isReady()` and optional HTTP `routes`. The bot only sees `IncomingMessage` (`from`, `body`, `reply()`).
2. Implement two adapters:
    - `WwebjsProvider`: QR code, local session, reconnect with exponential backoff, and the WhatsApp Web specific filters (groups, status, own messages). The client is injected so reconnects are unit-tested with fake timers.
    - `CloudApiProvider`: `GET` webhook verification, `POST` events checked against `X-Hub-Signature-256` in constant time, 1 MB body limit, acknowledgement before processing, duplicate suppression by message id, and replies through the Graph API.
3. Build the pipeline in `createBot(provider, deps)`: filter, rate limit, per-contact queue, router and failure reply. Sessions, leads, flow, rate limiter and router come from factories and can each be overridden.
4. Choose the provider with `MESSAGING_PROVIDER=wwebjs|cloud` in a short `index.ts` (28 lines at the time) that only composes the pieces. Credentials come only from environment variables, and missing ones are listed in one startup error.
5. Serve provider routes from the same HTTP server as `/health` and `/ready`, which also reports the active provider.

## Consequences

- The same JSON flow runs on both channels, and switching is one environment variable.
- The pipeline is tested with an in-memory `FakeProvider`, and the Cloud API adapter is tested end to end over HTTP with Meta's documented payload and a stubbed Graph API.
- Adding a channel (Telegram, Instagram, a web chat) means writing one adapter, without touching the flow engine.
- Channel-specific rules live in adapters. The bot only drops empty and own messages.
- The Cloud API adapter handles text only. Media, templates and interactive replies are follow-up work. (Since v3.0 it reads and sends reply buttons and lists, and answers media with a text-only notice; media and templates are still out of scope.)
- The duplicate filter keeps the last 1,000 message ids in memory, so it does not cover redeliveries across restarts or multiple instances. (Since v3.0, with `SESSION_DRIVER=redis`, the ids are claimed in Redis and shared across restarts and instances.)
