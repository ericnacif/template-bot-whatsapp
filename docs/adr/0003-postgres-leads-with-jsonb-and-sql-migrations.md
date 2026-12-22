# ADR 0003 — PostgreSQL leads with jsonb and plain SQL migrations

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Leads were written to an NDJSON file or kept in memory. That is enough for a demo, but a business needs leads to survive container rebuilds, to be queried by date and flow, and to be read by other tools, such as the read API planned for v2.5.0 in the roadmap.

Each flow collects different fields: the guesthouse asks for check-in, check-out and guests, the default flow asks for nothing. A rigid column per field would need a schema change for every new flow.

## Decision

1. Add a `postgres` driver behind the existing `LeadStore` interface, selected with `LEAD_STORE_DRIVER=postgres` and `DATABASE_URL`. The interface gains `list({ limit, flowId })`, implemented by every driver, and optional `init()` and `close()` hooks that the bot calls on start and stop.
2. Store the origin of a lead in fixed columns (`id`, `flow_id`, `contact_id`, `created_at`) and the fields collected by the flow in a `data jsonb` column. Indexes cover listing by date, with or without a flow filter.
3. Version the schema as numbered SQL files in `migrations/`, applied in order by a small runner (`src/database/migrate.ts`) when the bot starts. Each file runs in its own transaction and is recorded in `schema_migrations`; a Postgres advisory lock keeps two instances from migrating at the same time.
4. Use `pg` directly, with parameterized queries, instead of an ORM or a migration framework.

## Consequences

- `docker compose up` starts Postgres and the bot creates the table on its first start, with no manual step. CI checks this, and runs the driver's integration tests against a Postgres service container.
- New flows need no migration. A query on a collected field uses `data->>'field'`, and a field that becomes important can be promoted to a column in a new migration.
- The runner only moves forward: there are no down migrations. A mistake is fixed with a new file, which matches how the schema is changed in production.
- Fewer dependencies and no generated code, at the cost of writing SQL by hand. At this size (one table, a handful of queries) that is cheaper than an ORM.
- Leads hold personal data. The database needs the same consent, access control and retention rules as the file store, and the read API must authenticate.
