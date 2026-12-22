# ADR 0001 — TypeScript and a discriminated union for flows

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Conversations are JSON files written by people who do not read the engine code. In the JavaScript version, the loader only checked a few fields. A typo in a validator name, or an `input` node without `field`, passed the load and broke in the middle of a real conversation.

The engine itself branched on `node.type` with `if` chains and read optional fields freely, so nothing stopped a `menu` branch from reading `field` or a new node type from being silently ignored.

## Decision

1. Migrate the whole codebase, tests included, to TypeScript with `strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly` and `verbatimModuleSyntax`, linted by `typescript-eslint` `strictTypeChecked` with explicit `any` forbidden.
2. Model a flow node as a **discriminated union on `type`**: `MenuNode | InputNode | MessageNode | HandoffNode | SaveLeadNode`, each with only its own fields. (v2.4 added `AiReplyNode` for `ai_reply`, through the same union and the same exhaustive `switch`.)
3. Treat the JSON file as `unknown` and convert it with `validateFlow(raw: unknown): Flow`. The validator checks every field, every `next` reference and every validator name, and returns the typed flow.
4. In the engine, `switch` on `node.type` with an `assertNever` default, so adding a node type without handling it is a compile error.
5. Write imports with `.ts` extensions and ship ES modules. Node 26 runs the sources directly (native type stripping) for `dev` and the simulator; `tsc` rewrites the extensions for the `dist/` build.

Schema libraries such as Zod were considered. They would remove the hand-written validator, but add a runtime dependency and a second way of declaring types for a schema with five node types. The hand-written validator stays small and gives error messages aimed at the flow author. (Since v3.0 the flow is also described by a JSON Schema for editors; the loader remains the source of truth.)

## Consequences

- A broken flow fails at startup with a message that names the node and the problem.
- The compiler guarantees each node type is handled and only its own fields are read.
- `npm run dev` needs no `ts-node` or `tsx`, and the production image contains only compiled JavaScript.
- `erasableSyntaxOnly` rules out `enum`, `namespace` and constructor parameter properties. The codebase uses `as const` objects and explicit fields instead.
- TypeScript is pinned to 6.0 until `typescript-eslint` supports TypeScript 7.
- The validator must be updated together with the types when a node type is added. Tests for each rejection keep the two in sync.
