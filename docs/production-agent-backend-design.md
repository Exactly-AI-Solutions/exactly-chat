# Production chat-agent backend — design brief

**Date:** 2026-09-03
**Status:** Draft for the team building it
**Audience:** Engineers implementing this service. No prior knowledge of our existing system is assumed.

---

## 1. What the product is

We sell a **white-label, embeddable chat assistant** to businesses ("clients").
A client drops a small chat widget onto their website; a visitor to that site can ask questions and get answers about that client's business — their products, services, pricing, coverage, policies.

Two properties define the product:

- **Multi-tenant / white-label.** One backend serves many clients. Each client's bot speaks only for that client, from that client's own knowledge, in that client's voice. No client's data or answers ever leak into another's.
- **Strictly grounded.** The bot answers **only** from an approved, per-client knowledge base. It does not use the language model's general world knowledge. If the knowledge base doesn't contain the answer, the bot declines gracefully in the client's voice rather than guessing. This is a hard product requirement: clients are putting the bot on their own front door, and a confident wrong answer is worse than a polite "I don't have that — here's how to reach us."

Under the hood this is a **RAG** (retrieval-augmented generation) system: the client's knowledge is pre-processed into small passages, converted to vector embeddings, and stored; at question time we find the passages most relevant to the question and give them to the language model as the only source it may answer from.

We already run an earlier version of this backend for **client demos** (not on any real production site). It has proven the core patterns — multi-tenant auth, grounded RAG, streaming — but it is deliberately minimal, and its retrieval is bare-bones. This brief describes the **production** backend that replaces it. Because the current bots are demos with no real traffic, we build the new backend in parallel and cut clients over one at a time.

## 2. Why we're changing the substrate

The demo backend is a single request→retrieve→generate path. That is enough for FAQ answering, but the product roadmap needs more:

- **Tools.** The bot will need to *do* things, not just answer — check live availability, produce a quote, book a meeting, look up an order.
- **Other agents.** We are building other backend agents; the chat bot will need to hand work to them and use their results.

That makes this an **agentic** system, so the new backend is built on an agent framework (**LangGraph**) with a dedicated retrieval library (**LlamaIndex**), in **Python** — currently the stronger ecosystem for agents, retrieval tuning, and evaluation. Everything else about the product — the API shape, the auth model, the data layer — stays as it is today.

## 3. Domain concepts you'll need

A short glossary so the rest of the brief reads cleanly.

- **Client / tenant.** A business that has bought the product. Everything is scoped per client.
- **Knowledge base (KB).** The curated set of facts the bot may answer from for one client, derived from that client's website and documents.
- **Chunk / node.** One small, self-contained passage of the KB — the unit that gets embedded and retrieved. Retrieval returns chunks, not documents.
- **Embedding.** A vector representation of text. Similar meanings sit near each other in vector space; retrieval is "find the chunks whose vectors are nearest the question's vector."
- **Chunk contract.** Our authoring discipline for writing good chunks (see §8). It exists because retrieval quality is mostly determined by how the KB is written, not by the model.
- **Evidence / status markers.** Each fact is tagged with how well-supported it is — e.g. corroborated on the client's site, self-asserted by the client, internally contradictory, absent from the source, or verified against an external authority. The bot is expected to *act* on these (e.g. not state a contested number as settled) but never read them aloud.
- **Grounding / graceful refusal.** Answer only from retrieved context; if it isn't there, decline in the client's voice.
- **Eval set.** A fixed benchmark of representative questions with a scoring rubric, run repeatedly to catch regressions. Ours scores each answer on grounding, business-specificity, whether it made a real judgment, whether a hand-off was actually necessary, and whether it stayed in the client's first-person voice.

### The retrieval problem to solve

The most important thing to get right — and the main reason we're rebuilding retrieval — is what we call **content-type competition**.

Visitors ask in **problem language** ("can a school district buy this without running a full bid?"). But the highest-value facts — contract numbers, product names, territories, prices — are written in **entity-heavy language**. In pure vector search these entity facts sit *far* from the way visitors phrase questions, so the search buries them under generic, advice-shaped passages that superficially "sound like" the question. The result is a bot that gives competent-sounding generic answers while omitting the specific fact that would have made the answer genuinely useful.

The fix is not a bigger model or a cleverer prompt. It is **better retrieval** (hybrid keyword-plus-vector search and reranking) over a **better-written corpus** (the chunk contract). The new backend is designed around that.

## 4. Goals for the new backend

- Same external contract as today: `POST /chat`, publishable API key identifies the client, per-client domain whitelist, server-owned conversations, streamed responses.
- One coherent agent "brain" — retrieval, routing, tools, sub-agents — rather than logic split across a network boundary.
- Multi-tenant by construction, with retrieval isolation that cannot be bypassed.
- **No cold starts** (the specific reason we deploy to Google Cloud rather than a scale-to-zero platform).
- Retrieval strong enough to solve content-type competition: hybrid search + reranking over a chunk-contract corpus.
- Instrumented for evaluation, so the benchmark question set and quality rubric run as an automated regression suite.

## 5. Architecture

One Python **FastAPI** service, deployed on **Google Cloud Run**.

The "front door" (auth, streaming, persistence) and the "brain" (the agent) are **layers within one process**, not two separately deployed services. That keeps the common path free of an internal network hop, and a warm instance keeps the database pool, the embedding client, and any loaded indices hot. Other backend agents remain separate services that this agent calls as tools.

```
Browser widget on the client's website
   │  publishable API key + page origin, streamed response
   ▼
FastAPI service  (Cloud Run, min-instances ≥ 1 → always warm)
 ┌──────────────────────────────────────────────────────┐
 │ Transport layer (FastAPI dependencies / middleware)   │
 │  • auth: API key → client        (401 if bad)         │
 │  • CORS + per-client origin whitelist  (403 if bad)   │
 │  • resolve or mint conversation, load history         │
 │  • load this client's config (voice, rules, tools)    │
 │  • stream the answer back, persist both turns         │
 ├──────────────────────────────────────────────────────┤
 │ Agent core (LangGraph)                                 │
 │  • router node:                                        │
 │      simple grounded Q ─► RAG fast-path (retrieve→gen) │
 │      needs a tool/agent ─► tool + sub-agent orchestration
 │  • groundedness / graceful-refusal guard              │
 ├──────────────────────────────────────────────────────┤
 │ Retrieval (LlamaIndex)                                 │
 │  • vector store on Supabase Postgres (pgvector)        │
 │  • mandatory per-tenant filter (client isolation)      │
 │  • hybrid (vector + keyword) + reranker                │
 └──────────────────────────────────────────────────────┘
   │                              │
   ▼                              ▼
 Supabase                    Other backend agents / external APIs
 (clients, conversations,    (invoked as LangGraph tools / sub-graphs)
  messages, KB vectors)
```

## 6. Request flow

`POST /chat` — the only endpoint the widget calls.

1. Read the publishable API key from the `Authorization: Bearer …` header; resolve it to a client. Reject `401` if missing or unknown.
2. Check the request's `Origin` header against that client's allowed-origins list. On rejection, return `403` **and grant no CORS headers**, so the browser blocks the response — a disallowed site cannot read anything.
3. Parse the JSON body; require a non-empty `message` (else `400`).
4. If the request carries a `conversationId`, verify it exists (`404` if not); otherwise mint a new, unguessable conversation id. Conversations are **server-owned** — the client/browser never dictates history.
5. Load the conversation history from the database. Persist the incoming user message **before** generating, so the server's record is authoritative.
6. Invoke the LangGraph agent with the client config, history, and new message.
7. The agent's router decides: a simple grounded question takes the fast retrieve→generate path; a question needing a tool or another agent takes the orchestration path.
8. Stream the answer back to the widget (with the conversation id in a response header). When generation finishes, persist the assistant message — stripping any internal control tokens first (see below).

**Control tokens.** The bot can emit small machine-only tokens that trigger UI actions in the widget (for example, a "show the booking scheduler" cue). These are a render signal, not content: strip them before persisting to history and analytics, and the widget strips them before display.

## 7. The agent graph — keep v1 small

LangGraph lets the agent be a small state graph of nodes with conditional routing. Do not over-build it on day one.

- **Router node.** A cheap classifier that sends ordinary FAQ turns straight to the fast path, so a latency-sensitive concierge bot doesn't pay full agent overhead on every message. This routing is what makes an agent framework viable for a chat product where responsiveness matters.
- **RAG fast-path.** Retrieve relevant chunks (LlamaIndex) → generate an answer with the grounded system prompt plus this client's voice/behaviour rules and example answers. This is essentially what the product does today, but expressed as a graph node so tools can be added around it.
- **Tool / sub-agent path.** The LlamaIndex retriever is itself a tool; other backend agents are called as sub-graphs; external APIs (booking, quoting, availability) are tools. The agent decides which to call and composes the result.
- **Groundedness guard.** Before returning, confirm the answer is supported by retrieved context; if not, decline in the client's voice rather than emit an unsupported claim.

Grow the system by adding tools and nodes — never by touching the transport or tenancy layers.

## 8. Retrieval design

Retrieval quality is where this product is won or lost, so treat it as a first-class subsystem, not glue.

- **Vector store on Supabase Postgres via pgvector**, accessed through LlamaIndex's Postgres vector store. No separate vector database — Supabase stays the single data layer.
- **Hybrid retrieval.** Combine vector similarity with Postgres full-text (keyword) search and fuse the rankings. This is the direct fix for content-type competition: literal tokens — contract numbers, product names, brand names — match on keywords even when their embeddings sit far from the question. Do not ship vector-only.
- **Reranking.** Retrieve a wider candidate set, then re-score it with a cross-encoder or hosted reranker and keep the top few. This is what pushes the *specific* relevant fact above the *generically* similar passage.
- **Chunk contract (how the corpus must be authored).** Each chunk is:
  - **one self-contained fact** — it may be retrieved alone, with no neighbours, so every number and pronoun must resolve inside it;
  - **opened in the visitor's problem language, then answered** — so the chunk's embedding lands near real questions, not only near other facts;
  - **seeded with the vocabulary a real asker uses** (synonyms, entity names) so it's reachable from many phrasings;
  - **kept with its scope welded to its subject** — e.g. a number always appears with what it covers, so facts can't blend at generation time.
- **Structured evidence.** The status/as-of markers described in §3 are stored as **chunk metadata**, so they can drive reranking and generation rules (e.g. prefer an externally-verified current fact over the client's own stale page; never present a contradicted value as settled). In the demo these markers survived only as prose the model might or might not honour; here they are real fields.
- **Ingestion.** An offline pipeline turns each client's authored KB into embedded chunks with metadata and writes them to the vector store. The embedding model **must be identical** at ingest time and query time, or retrieval silently degrades.

## 9. Multi-tenancy and isolation

This is the requirement most likely to be under-built while attention is on agents and tools. Treat it as load-bearing.

- **Per-client configuration** — display name, voice/behaviour rules, example answers, enabled tools, allowed origins — is stored per client and read live at request time.
- **Retrieval isolation is enforced in exactly one place.** Every query to the vector store goes through a single retrieval wrapper that *always* applies a `client_id` filter. No other code path may query the store. The service connects with a privileged database role that bypasses row-level security, so tenant isolation is an **application-layer invariant**, not something the database enforces for you — that one enforced filter is the control, and the first thing the eval suite should actively try to defeat (ask client A's bot something only answerable from client B's KB, and confirm it can't).
- Start with a single vector table plus the enforced filter (simpler, scales across many clients). Move to a table/collection per client only if you later need physical rather than logical isolation.

## 10. Data layer (Supabase / Postgres)

Supabase remains the single data layer; it provides Postgres, pgvector, and auth-grade access control.

- `clients` — one row per client: the publishable API key, the allowed-origins list, and a config blob (voice rules, example answers, enabled tools). Read live so config changes need no redeploy.
- `conversations`, `messages` — server-authoritative chat history keyed by the unguessable conversation id.
- **Vector store** — a LlamaIndex-managed table carrying the chunk text, its embedding, and metadata (including `client_id`, status, as-of, source). Index it for both vector similarity and keyword (full-text) search to support hybrid retrieval.
- **Connection pooling (a real gotcha).** A long-lived Python service must use Supabase's connection pooler deliberately — transaction-mode pooling for short queries, a sized pool for retrieval sessions. Do not let the service open unbounded direct database connections.

## 11. Security model

- **Publishable API key per client**, sent as a Bearer token. It identifies the client and is safe to ship in browser code because it is useless without a whitelisted origin.
- **Per-client origin whitelist.** Requests are only honoured from origins the client has registered; a rejected origin receives no CORS grant, so a malicious page cannot read responses even if it has the key.
- **Server-authoritative conversations.** History lives on the server, keyed by an unguessable id; clients cannot forge or replay another conversation.
- **Secrets** (model-provider keys, database service key, tracing keys) live in **Google Secret Manager**, injected at deploy — never in the repo or client code.

## 12. Deployment — Google Cloud, no cold starts

The move off our current host is specifically to eliminate cold starts, which hurt first-response latency on a chat product.

- **Cloud Run** with **`--min-instances ≥ 1`** — always at least one warm instance, so no request pays a cold start. The warm instance also keeps the DB pool, embedding client, and any loaded indices hot.
- **`--no-cpu-throttling`** (CPU always allocated to the warm instance) for responsiveness and light background work.
- **Streaming** — Cloud Run supports chunked/SSE streaming responses; request timeouts are long enough (up to ~60 min) for extended agent turns.
- **Concurrency** — allow multiple concurrent requests per instance (the agent is I/O-bound waiting on model and DB calls) with an async FastAPI app; this keeps cost sane above the min-instance floor.
- **Region** — co-locate Cloud Run with the Supabase region to minimise database round-trips.

## 13. Observability and evaluation

- **Tracing.** Instrument every turn (LangGraph and the model calls) into a tracing/analytics tool such as Langfuse: one conversation is one session; the client is the analytical unit. This gives per-client cost, latency, and quality visibility.
- **Automated eval.** Turn the benchmark question set and the answer-quality rubric into a regression suite (e.g. Ragas / LlamaIndex evaluators / DeepEval). Measure retrieval hit-rate and ranking on the hard entity facts, plus groundedness and answer quality, and run it on every meaningful change. This is the tuning leverage that justifies the Python stack, and it is how we'll prove the retrieval rebuild actually worked.

## 14. Rollout

1. Stand up the FastAPI + LangGraph service with only the RAG fast-path — feature parity with a demo bot, on the new substrate.
2. Ingest one client's KB through the chunk-contract pipeline into the vector store; validate against the eval set.
3. Add hybrid search + reranking; re-run the eval to quantify the retrieval lift.
4. Point that client's production widget at the new backend; leave other clients on the existing demos until each is validated the same way.
5. Add tools and sub-agents incrementally as product needs land.

## 15. Open decisions for the implementing team

- Re-ingest each KB into a fresh vector schema (recommended, for clean hybrid + metadata) versus adapting any existing embeddings.
- Which generation model to standardise on (the framework is model-agnostic).
- How much of the router/graph to build in v1 versus starting as a single RAG node and splitting later.
- Streaming granularity during tool use: stream only the final answer, or surface intermediate "working…" states to the widget.

## Appendix — glossary

- **RAG** — retrieval-augmented generation: retrieve relevant text, then have the model answer from it.
- **Chunk / node** — one retrievable passage of a knowledge base.
- **Embedding** — a vector encoding of text used for similarity search.
- **Hybrid search** — combining vector similarity with keyword search and fusing the results.
- **Reranker** — a second-stage model that re-scores retrieved candidates for relevance.
- **Tenant** — one client; multi-tenant means many clients isolated on one backend.
- **Grounding** — restricting answers to retrieved source text only.
- **Content-type competition** — the failure mode where generic, question-shaped passages out-rank the specific entity facts that would make the answer useful.
- **LangGraph** — a framework for building agents as state graphs of nodes with routing.
- **LlamaIndex** — a retrieval/indexing library used here as the agent's retrieval tool.
- **pgvector** — the Postgres extension that stores and searches embedding vectors.
