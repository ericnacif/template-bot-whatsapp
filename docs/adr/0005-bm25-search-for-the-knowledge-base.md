# ADR 0005 — BM25 search for the knowledge base

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

The `ai_reply` node kept every fact inside `instructions`. That works for a handful of facts, but a real business has pages of rules, and a long prompt costs more on every question and is hard for a non-developer to edit. The usual answer is retrieval-augmented generation (RAG): keep the facts in documents and send the model only the passages that matter for the question.

The search can use embeddings, which compare meaning, or keywords. The Claude API has no embeddings endpoint, so embeddings would add a second vendor with its own key, or a local model that makes the image much larger, plus a place to store the vectors. The bot also promises to run with one command and no keys.

## Decision

1. Documents are **Markdown**, split by heading. A heading is where the author changed subject; sections over 1200 characters are split between paragraphs.
2. The search is **BM25 in memory**, written in the project, with light handling of Portuguese (accents, plurals, hyphens and stopwords). The 3 best passages go to the model.
3. The flow engine depends on a **`Retriever` port** with an asynchronous `search`, so an embeddings adapter fits without changing the engine.
4. The search has an **evaluation**: questions with a known passage, in two groups. Texts may be improved by looking at the misses in `cases`; `heldOut` is never used for that, so it shows what to expect from new questions. The tests fail below a floor on both.

## Consequences

- No extra key, service or cost, and the same question always finds the same passages, so the evaluation runs in CI.
- BM25 does not know synonyms. Adding customers' words to the texts raised `cases` from 83.3% to 95.8% in the top 3, but `heldOut` stayed at 78.6%: that fixes known questions, not new ones.
- When the right passage is missing, the model is told to use only what it received and suggest a person, so the expected failure is an unneeded handoff rather than an invented fact. `npm run eval -- --answers` checks this against the real model.
- Move to embeddings, or to both searches combined, when `heldOut` built from real questions stays too low, or when the documents are too many to index on startup.
- Each question is searched on its own, since the bot keeps no history (ADR 0004): a follow-up such as "and for two people?" may find nothing.
