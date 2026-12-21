# ADR 0004 — A read-only panel without conversation history

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Item 11 of the improvement plan adds a REST API and a small web panel, so the team behind the bot can see captured leads and which contacts are waiting for a person. The obvious next feature for such a panel is the chat history: what each contact wrote and what the bot answered.

The bot does not store messages today. Logs carry an anonymized contact hash and, by default, never the message body. Leads keep only the fields a flow explicitly asks for.

## Decision

1. The API is **read-only** and exposes two resources: `GET /api/leads` (from the configured `LeadStore`, PostgreSQL in Docker Compose) and `GET /api/handoffs` (from `SessionStore.activeHandoffs`). There is no endpoint that changes data.
2. **Conversation history is not stored**, so the panel cannot show it.
3. Access needs a bearer token (`ADMIN_API_TOKEN`, at least 24 characters) compared in constant time. Without a token the API and the panel are not mounted at all.
4. The panel is one static page served at `/admin`, with no build step and no dependencies. A strict Content Security Policy allows only its own hashed style and script and requests to the same origin. Lead fields come from WhatsApp users, so the page builds the DOM with `textContent`, never `innerHTML`.

## Why not store the history

- **LGPD.** Every message is personal data, often sensitive (health, money, family). Storing it needs a legal basis and consent, a retention period, deletion on request and access control per person — far more scope than a portfolio project should take on, and easy to get wrong.
- **Data minimization.** The business value is in the lead (who, what, when), which flows already collect with the contact's explicit answers. The rest of the chat is mostly menu navigation.
- **Risk.** A database of chats is a much more valuable target than a list of leads. Not having it is the strongest protection.

## Consequences

- The panel answers "who should we call back?" and "who is waiting for a person right now?", not "what did they say?". Agents read the chat in WhatsApp itself, where it already lives.
- One static token is enough for a single team; it is not per-user access control. A real deployment with several operators needs proper accounts and an audit log, and should keep the API behind HTTPS.
- If history is ever needed, it is a new decision with its own ADR: consent in the flow, encrypted storage, a retention job and per-user access.
