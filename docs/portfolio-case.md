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
- Leads stored as local NDJSON, or in memory for tests.
- Human handoff that pauses automatic replies for a configurable period.
- Sessions in memory or Redis, an ordered queue per contact and rate limiting.
- Two channels behind one messaging port: the official WhatsApp Cloud API (HMAC-signed webhook) and WhatsApp Web.
- Health endpoints, reconnect with backoff, private logs and graceful shutdown.
- Strict TypeScript, with the flow validated and typed when it loads.
- Docker Compose with the bot, Redis and persistent volumes.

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

- [32-second video](demo-pousada.mp4)
- [Screenshot](demo-pousada.png)
- Flow file: [`examples/pousada/flow.json`](../examples/pousada/flow.json)

## Technical evidence

In version 2.0.0 (measured on 2026-12-21), the suite has 99 tests in 18 files, with 94.8% line, 92.4% statement, 83.5% branch and 94.0% function coverage. CI fails below 90/90/80/90, runs type-aware linting, typechecking, the build and a dependency audit, and boots the Docker image to probe `/health`.

Architecture decisions are recorded as [ADRs](adr/README.md):

- [TypeScript and a discriminated union for flows](adr/0001-typescript-and-discriminated-union-for-flows.md)
- [A messaging port with two providers](adr/0002-messaging-port-with-two-providers.md)

To reproduce:

```bash
npm run check
npm run test:coverage
npm run audit
```

## Trade-offs and limits

JSON makes customization accessible and testable, but it is not a visual editor. NDJSON keeps the demo simple and auditable, but it is not a production database. whatsapp-web.js gives a fast prototype through a QR code; for real operation the same bot runs on the official Cloud API by changing `MESSAGING_PROVIDER`.

This is a portfolio project and a technical foundation. It does not promise an SLA, compliance or business-critical operation.

## Next commercial step

A commercial version should add media and templates on the Cloud API, a managed database, an admin panel, authentication and roles, an active AI integration, metrics and alerts, LGPD/GDPR policies and multi-tenant isolation. The next steps are in the [improvement plan (PT-BR)](PLANO-DE-MELHORIAS.md).

## Portfolio summary

> I built a TypeScript WhatsApp customer-service bot that runs on Meta's official Cloud API or on WhatsApp Web behind a messaging port. It has JSON flows that are validated and typed at load time, lead capture, human handoff, Redis sessions, a per-contact queue, an HMAC-verified webhook, basic observability, a multi-stage Docker image and 99 automated tests. A fictional guesthouse and a terminal simulator demonstrate the whole journey without a connected phone number.
