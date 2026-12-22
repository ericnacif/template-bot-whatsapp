# Case study — customer service for a guesthouse

English · [Português (Brasil)](portfolio-case.pt-BR.md)

## Overview

This case shows how the boilerplate can serve a small guesthouse without scattering business rules across the code. The business is fictional and prices are illustrative.

A visitor browses rooms, sends a booking request and can ask for a human. The bot validates the data, stores the lead and pauses itself during the handoff.

## Problem

Small businesses answer the same questions over and over and lose requests that arrive after hours. A portfolio solution has to show the full conversation, keep the customer's intent and stay easy to adapt.

## What was built

- Declarative JSON flows: texts and paths change without touching the engine.
- Collection and validation of name, check-in, check-out and number of guests, including "check-out after check-in".
- Leads in PostgreSQL with versioned migrations, or in NDJSON and memory for demos and tests.
- Human handoff that pauses automatic replies for a configurable period.
- Sessions in memory or Redis, an ordered queue per contact and rate limiting.
- Two channels behind one messaging port: the official WhatsApp Cloud API (HMAC-signed webhook) and WhatsApp Web.
- Health endpoints, reconnect with backoff, private logs and a shutdown that finishes in-flight messages.
- Cloud API menus as reply buttons and lists, Graph API retries, and deduplication and rate limiting shared through Redis.
- Strict TypeScript, with the flow validated and typed when it loads.
- Docker Compose with the bot, Redis, PostgreSQL and persistent volumes.

```mermaid
flowchart TD
    A[Guesthouse menu] --> B[Request a booking]
    B --> C[Validate data]
    C --> D[Save lead]
    A --> E[Human handoff]
    E --> F[Pause automation]
```

## How to demo it

No phone number is needed to present the flow:

```bash
npm ci
npm run simulate:pousada
```

Type, in order: `oi`, `2`, a name, a check-in date, a check-out date and the number of guests. Type `falar com atendente` to show the handoff and `/sair` to quit. The demo conversation is in Portuguese, like the guesthouse's customers.

- [33-second video](demo-pousada.mp4)
- [Screenshot](demo-pousada.png)
- Flow file: [`examples/pousada/flow.json`](../examples/pousada/flow.json)

## Technical evidence

After the third review round (measured on 2026-12-22), the suite has 343 tests in 32 files, including integration tests against real Redis and PostgreSQL and the admin panel's script running in a DOM, with 97.9% line, 96.3% statement, 91.4% branch and 95.6% function coverage. CI fails below 95/90/94/97 (statements, branches, functions, lines), refuses to run without the test databases, runs type-aware linting, typechecking, the build and a production dependency audit, scans the code with CodeQL, the history with Gitleaks and the image with Trivy, and boots the Docker image to probe `/health`, start Chromium and run the demo, and brings up Compose with `.env.example` until the QR code appears.

Architecture decisions are recorded as [ADRs](adr/README.md):

- [TypeScript and a discriminated union for flows](adr/0001-typescript-and-discriminated-union-for-flows.md)
- [A messaging port with two providers](adr/0002-messaging-port-with-two-providers.md)
- [PostgreSQL leads with jsonb and plain SQL migrations](adr/0003-postgres-leads-with-jsonb-and-sql-migrations.md)
- [A read-only panel without conversation history](adr/0004-read-only-panel-without-conversation-history.md)

To reproduce:

```bash
npm run check
npm run test:coverage
npm run audit
```

## Trade-offs and limits

JSON makes customization accessible and testable, but it is not a visual editor. Leads go to PostgreSQL in Docker Compose (NDJSON stays for the zero-setup demo), with the collected fields in `jsonb` so new flows need no migration. whatsapp-web.js gives a fast prototype through a QR code; for real operation the same bot runs on the official Cloud API by changing `MESSAGING_PROVIDER`.

This is a portfolio project and a technical foundation. It does not promise an SLA, compliance or business-critical operation.

## Next commercial step

Version 3.0 already ships a published multi-arch image, Prometheus metrics, PostgreSQL leads, an optional AI reply step, a read-only, token-protected panel, interactive menus and state shared through Redis. A commercial version should still add a run against a production number, media and templates on the Cloud API, per-user accounts and roles with an audit log, alerts on top of the metrics, LGPD/GDPR policies (consent, retention, deletion) and multi-tenant isolation. Delivered phases and next steps are in the [roadmap (PT-BR)](PLANO-DE-MELHORIAS.md).

## Portfolio summary

> I built a TypeScript WhatsApp customer-service bot that runs on Meta's official Cloud API or on WhatsApp Web behind a messaging port. It has JSON flows that are validated and typed at load time, lead capture, human handoff, Redis sessions, a per-contact queue, an HMAC-verified webhook, basic observability, a multi-stage Docker image and more than 260 automated tests. A fictional guesthouse and a terminal simulator demonstrate the whole journey without a connected phone number.
